import { User } from '../models/User.js';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import { Wallet } from '../models/Wallet.js';
import mongoose from 'mongoose';
import { confirmedSettlementStatus } from '../utils/extraHoursSettlement.js';
import {
  createStripeCheckoutSession,
  expireStripeCheckoutSession,
  getStripeCheckoutSession
} from '../services/stripeCheckoutService.js';

const advisingRoles = ['advising-student', 'advising_student'];
const settlementStatuses = ['Deferred to Next Installment', 'Paid'];
const tail = value => String(value).slice(-12);

function isDuplicateKey(err) {
  return err?.code === 11000;
}

async function saveSettlementAttempt(context, record, status, note) {
  const attemptId = String(record._id) + (record.gatewayCheckoutSessionId || '');
  await ExtraHoursRequest.updateOne({
    _id: context.requestId, student: context.student._id,
    settlementHistory: { $not: { $elemMatch: { attemptId, status } } }
  }, { $push: { settlementHistory: {
    courseIndex: context.courseIndex, courseCode: context.course.code,
    attemptId, status, at: new Date(), note, settlementOption: 'pay-now'
  } } });
}

function validCourseAmount(course) {
  const amountPiasters = Math.round(Number(course.amount) * 100);
  const hours = Number(course.hours);
  const pricePerHourPiasters = Math.round(Number(course.ratePerHour) * 100);
  if (!Number.isSafeInteger(amountPiasters) || amountPiasters <= 0 ||
      !Number.isSafeInteger(hours) || hours <= 0 ||
      !Number.isSafeInteger(pricePerHourPiasters) || pricePerHourPiasters <= 0) {
    return null;
  }
  return { amountPiasters, hours, pricePerHourPiasters };
}

function financialCourseLine(course, { hours = Number(course.hours), pricePerHourPiasters = Math.round(Number(course.ratePerHour) * 100) } = {}) {
  return {
    courseCode: course.code,
    hours,
    hourType: course.kind === 'repeated' ? 'repeated' : 'new',
    pricePerHourPiasters
  };
}

async function loadOwnedApprovedCourse(req, res) {
  if (!mongoose.isValidObjectId(req.params.requestId)) {
    res.status(400).json({ message: 'Invalid extra-hours request ID' });
    return null;
  }
  const courseIndex = Number(req.params.courseIndex);
  if (!Number.isSafeInteger(courseIndex) || courseIndex < 0) {
    res.status(400).json({ message: 'Invalid course selection' });
    return null;
  }
  const student = await User.findById(req.user.id).select('role studentId name fullName');
  if (!student) {
    res.status(404).json({ message: 'Student account not found' });
    return null;
  }
  if (!advisingRoles.includes(student.role)) {
    res.status(403).json({ message: 'Only Advising Students can settle extra-hours charges' });
    return null;
  }
  const request = await ExtraHoursRequest.findOne({
    _id: req.params.requestId,
    student: student._id,
    decision: 'approved'
  }).lean();
  if (!request) {
    res.status(404).json({ message: 'Approved extra-hours request not found' });
    return null;
  }
  const course = request.cost?.items?.[courseIndex];
  if (!course) {
    res.status(404).json({ message: 'Course not found in this approved request' });
    return null;
  }
  const amount = validCourseAmount(course);
  if (!amount) {
    res.status(409).json({ message: 'This course has an invalid approved charge amount' });
    return null;
  }
  const studentId = request.studentInfo?.studentId || student.studentId;
  if (!studentId) {
    res.status(409).json({ message: 'Student ID is missing from this approved request' });
    return null;
  }
  return {
    student,
    request,
    course,
    courseIndex,
    requestId: String(request._id),
    studentId,
    amount,
    recordKey: { requestId: String(request._id), courseIndex }
  };
}

function makeFinanceClaim(context, paymentMethod, fields = {}) {
  const now = new Date();
  return {
    student: context.student._id,
    studentId: context.studentId,
    studentName: context.request.studentInfo?.name || context.student.fullName || context.student.name || null,
    requestId: context.requestId,
    courseIndex: context.courseIndex,
    amountPiasters: context.amount.amountPiasters,
    settlementOption: 'pay-now',
    paymentMethod,
    date: now,
    status: 'Awaiting Payment Choice',
    courses: [financialCourseLine(context.course, context.amount)],
    statusHistory: [{
      status: 'Awaiting Payment Choice',
      at: context.request.decidedAt || context.request.createdAt || now,
      note: context.request.decisionNote || 'Approved'
    }],
    ...fields
  };
}

async function createOrReadFinanceClaim(context, paymentMethod, fields = {}) {
  try {
    const record = await ExtraHoursFinancialRecord.create(makeFinanceClaim(context, paymentMethod, fields));
    return { record, created: true };
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const record = await ExtraHoursFinancialRecord.findOne(context.recordKey).lean();
    return { record, created: false };
  }
}

async function finalizeStripePayment(context, record, session) {
  const intent = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id;
  if (
    session.status !== 'complete' ||
    session.payment_status !== 'paid' ||
    session.currency !== 'egp' ||
    Number(session.amount_total) !== context.amount.amountPiasters ||
    session.metadata?.requestId !== context.requestId ||
    session.metadata?.courseIndex !== String(context.courseIndex) ||
    session.metadata?.studentId !== context.studentId ||
    !intent
  ) {
    return { error: 'Stripe has not confirmed payment for this exact course and amount.' };
  }
  const now = new Date();
  const updated = await ExtraHoursFinancialRecord.findOneAndUpdate(
    {
      _id: record._id,
      status: 'Awaiting Payment Choice',
      paymentMethod: 'gateway',
      gatewayCheckoutSessionId: session.id
    },
    {
      $set: {
        status: 'Paid',
        settlementOption: 'pay-now',
        transactionReference: intent,
        date: now
      },
      $push: {
        statusHistory: { status: 'Paid', at: now, note: 'Stripe test-mode payment confirmed' }
      }
    },
    { new: true }
  ).lean();
  if (updated) {
    await notifyAdvisingStudent(context.student._id, {
      type: NT.PAYMENT,
      title: 'Extra-hours payment received',
      message: `Your payment of EGP ${(context.amount.amountPiasters / 100).toFixed(2)} for ${context.course.code} was confirmed.`
    });
    return { record: updated, alreadyPaid: false };
  }
  const latest = await ExtraHoursFinancialRecord.findOne(context.recordKey).lean();
  if (latest?.status === 'Paid' && latest.transactionReference === intent) {
    return { record: latest, alreadyPaid: true };
  }
  return { error: 'This course payment changed while Stripe confirmation was being processed. Refresh and check its status.' };
}

export async function getMyApprovedExtraHoursRequests(req, res, next) {
  try {
    const student = await User.findById(req.user.id).select('role studentId name fullName');
    if (!student) return res.status(404).json({ message: 'Student account not found' });
    if (!advisingRoles.includes(student.role)) {
      return res.status(403).json({ message: 'Only Advising Students can view approved extra-hours requests' });
    }

    const requests = await ExtraHoursRequest.find({
      student: student._id,
      decision: 'approved'
    }).sort({ decidedAt: -1, submittedAt: -1, _id: -1 }).lean();
    const records = requests.length
      ? await ExtraHoursFinancialRecord.find({
        student: student._id,
        requestId: { $in: requests.map(request => String(request._id)) },
        status: { $in: settlementStatuses }
      }).lean()
      : [];
    const recordsByRequest = new Map();
    for (const record of records) {
      const requestRecords = recordsByRequest.get(record.requestId) || [];
      requestRecords.push(record);
      recordsByRequest.set(record.requestId, requestRecords);
    }

    res.json({
      requests: requests.map(request => {
        const cost = request.cost || {};
        const items = (cost.items || []).map(item => ({
          code: item.code,
          name: item.name || '',
          kind: item.kind || '',
          hours: Number(item.hours) || 0,
          pricePerHour: Number(item.ratePerHour) || 0,
          subtotal: Number(item.amount) || 0,
          settlement: {
            option: null,
            status: 'awaiting-choice'
          }
        }));
        const requestRecords = recordsByRequest.get(String(request._id)) || [];
        for (const record of requestRecords) {
          const status = confirmedSettlementStatus(record);
          if (!status) continue;
          if (Number.isSafeInteger(record.courseIndex) && items[record.courseIndex]) {
            items[record.courseIndex].settlement = {
              option: record.settlementOption,
              status,
              ...(record.semesterPaymentId ? { semesterPaymentId: String(record.semesterPaymentId) } : {})
            };
            continue;
          }
          for (const recordCourse of record.courses || []) {
            const matchingIndex = items.findIndex(item => item.code === recordCourse.courseCode);
            if (matchingIndex >= 0) {
              items[matchingIndex].settlement = {
                option: record.settlementOption,
                status,
                ...(record.semesterPaymentId ? { semesterPaymentId: String(record.semesterPaymentId) } : {})
              };
            }
          }
        }
        const allCoursesSettled = items.length > 0 &&
          items.every(item => ['paid', 'deferred'].includes(item.settlement.status));
        const settlement = {
          option: allCoursesSettled && items.some(item => item.settlement.option === 'next-installment')
            ? 'next-installment'
            : allCoursesSettled ? 'pay-now' : null,
          status: !allCoursesSettled
            ? 'awaiting-choice'
            : items.every(item => item.settlement.status === 'paid') ? 'paid' : 'deferred'
        };

        return {
          id: String(request._id),
          term: request.term || null,
          submittedAt: request.submittedAt || request.createdAt || null,
          approvedAt: request.decidedAt || null,
          response: request.decisionNote || '',
          currency: cost.currency || 'EGP',
          courses: items,
          totalCost: Number(cost.total) || items.reduce((total, item) => total + item.subtotal, 0),
          settlement
        };
      })
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyExtraHoursCourseReceipt(req, res, next) {
  res.set('Cache-Control', 'no-store');
  try {
    const context = await loadOwnedApprovedCourse(req, res);
    if (!context) return;
    const records = await ExtraHoursFinancialRecord.find({
      student: context.student._id,
      requestId: { $in: [context.requestId] },
      status: { $in: settlementStatuses }
    }).lean();
    // Older records cover a whole request; keep their complete course list and total.
    const record = records.find(item => item.courseIndex === context.courseIndex) ||
      records.find(item => item.courseIndex == null &&
        item.courses?.some(course => course.courseCode === context.course.code));
    const status = record && confirmedSettlementStatus(record);
    if (!status) {
      return res.status(404).json({ message: 'No confirmed payment or deferral document is available for this course.' });
    }
    if (!Number.isSafeInteger(record.amountPiasters) || record.amountPiasters <= 0 ||
        !record.date || !Number.isFinite(new Date(record.date).getTime())) {
      return res.status(409).json({ message: 'The financial record is incomplete. Contact the Coordinator.' });
    }
    if (status === 'paid' && (!record.paymentMethod || !record.transactionReference)) {
      return res.status(409).json({ message: 'The payment method or transaction reference is missing. Contact the Coordinator.' });
    }
    return res.json({
      document: {
        type: status === 'paid' ? 'paid-receipt' : 'deferred-confirmation',
        title: status === 'paid' ? 'Payment receipt' : 'Deferred-payment confirmation',
        status: status === 'paid' ? 'Paid' : 'Not Paid – Deferred',
        studentName: record.studentName || context.student.name || context.student.fullName || '',
        studentId: record.studentId || context.studentId,
        requestId: context.requestId,
        courses: record.courses?.length
          ? record.courses.map(course => course.courseCode)
          : [context.course.code],
        term: context.request.term || null,
        currency: 'EGP',
        amount: record.amountPiasters / 100,
        date: record.date,
        installment: record.settlementOption === 'next-installment' ? 'Next installment' : null,
        paymentMethod: status === 'paid' ? record.paymentMethod : null,
        transactionReference: status === 'paid' ? record.transactionReference : null,
        deferredChargeReference: status === 'deferred' ? record.deferredChargeReference : null,
        notice: status === 'deferred'
          ? 'This document confirms that the charge has been added to the next installment. It does not constitute proof of payment.'
          : null
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function deferApprovedExtraHoursCourse(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(400).json({ message: 'Invalid extra-hours request ID' });
    }
    const courseIndex = Number(req.params.courseIndex);
    if (!Number.isSafeInteger(courseIndex) || courseIndex < 0) {
      return res.status(400).json({ message: 'Invalid course selection' });
    }

    const student = await User.findById(req.user.id).select('role studentId name fullName');
    if (!student) return res.status(404).json({ message: 'Student account not found' });
    if (!advisingRoles.includes(student.role)) {
      return res.status(403).json({ message: 'Only Advising Students can defer extra-hours charges' });
    }

    const request = await ExtraHoursRequest.findOne({
      _id: req.params.requestId,
      student: student._id,
      decision: 'approved'
    }).lean();
    if (!request) {
      return res.status(404).json({ message: 'Approved extra-hours request not found' });
    }

    const course = request.cost?.items?.[courseIndex];
    if (!course) return res.status(404).json({ message: 'Course not found in this approved request' });
    const existing = await ExtraHoursFinancialRecord.findOne({
      requestId: String(request._id),
      courseIndex
    }).lean();
    if (existing) {
      if (existing.settlementOption === 'next-installment' &&
          confirmedSettlementStatus(existing) === 'deferred') {
        return res.json({ settlement: { option: 'next-installment', status: 'deferred' }, alreadyConfirmed: true });
      }
      return res.status(409).json({ message: 'A settlement record already exists for this course' });
    }

    const amountPiasters = Math.round(Number(course.amount) * 100);
    const hours = Number(course.hours);
    const pricePerHourPiasters = Math.round(Number(course.ratePerHour) * 100);
    if (!Number.isSafeInteger(amountPiasters) || amountPiasters <= 0 ||
        !Number.isSafeInteger(hours) || hours <= 0 ||
        !Number.isSafeInteger(pricePerHourPiasters) || pricePerHourPiasters <= 0) {
      return res.status(409).json({ message: 'This course has an invalid approved charge amount' });
    }

    const studentId = request.studentInfo?.studentId || student.studentId;
    if (!studentId) {
      return res.status(409).json({ message: 'Student ID is missing from this approved request' });
    }
    const now = new Date();
    const requestId = String(request._id);
    const deferredChargeReference = `DEF-${tail(requestId)}-${courseIndex}`;
    const record = {
      student: student._id,
      studentId,
      studentName: request.studentInfo?.name || student.fullName || student.name || null,
      requestId,
      courseIndex,
      amountPiasters,
      settlementOption: 'next-installment',
      paymentMethod: null,
      transactionReference: null,
      deferredChargeReference,
      date: now,
      status: 'Deferred to Next Installment',
      requestCancelledAt: null,
      deferredChargePaidAt: null,
      courses: [{
        courseCode: course.code,
        hours,
        hourType: course.kind === 'repeated' ? 'repeated' : 'new',
        pricePerHourPiasters
      }],
      statusHistory: [
        { status: 'Awaiting Payment Choice', at: request.decidedAt || request.createdAt, note: request.decisionNote || 'Approved' },
        { status: 'Deferred to Next Installment', at: now, note: 'Student confirmed next-installment payment' }
      ]
    };

    try {
      await ExtraHoursFinancialRecord.create(record);
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      const concurrent = await ExtraHoursFinancialRecord.findOne({ requestId, courseIndex }).lean();
      if (concurrent?.settlementOption === 'next-installment' &&
          confirmedSettlementStatus(concurrent) === 'deferred') {
        return res.json({ settlement: { option: 'next-installment', status: 'deferred' }, alreadyConfirmed: true });
      }
      return res.status(409).json({ message: 'This course settlement was recorded concurrently. Refresh and try again.' });
    }

    await notifyAdvisingStudent(student._id, {
      type: NT.DEFERRED_CHARGE,
      title: 'Charge deferred to next installment',
      message: `EGP ${(amountPiasters / 100).toFixed(2)} for ${course.code} was added to your next installment.`
    });
    return res.status(201).json({
      settlement: { option: 'next-installment', status: 'deferred' },
      alreadyConfirmed: false
    });
  } catch (err) {
    next(err);
  }
}

export async function payApprovedExtraHoursCourseFromWallet(req, res, next) {
  try {
    const context = await loadOwnedApprovedCourse(req, res);
    if (!context) return;

    let { record } = await createOrReadFinanceClaim(context, 'wallet');
    if (!record) return res.status(409).json({ message: 'A payment is already being processed for this course.' });
    const settled = confirmedSettlementStatus(record);
    if (settled === 'paid') {
      return res.json({ settlement: { option: 'pay-now', status: 'paid' }, alreadyPaid: true });
    }
    if (settled === 'deferred') {
      return res.status(409).json({ message: 'This course was already added to the next installment.' });
    }
    if (record.status !== 'Awaiting Payment Choice') {
      return res.status(409).json({ message: 'This course already has a final payment status.' });
    }
    if (record.paymentMethod && record.paymentMethod !== 'wallet') {
      return res.status(409).json({ message: 'A gateway checkout is already in progress for this course.' });
    }

    const requestReference = `EH-WALLET-${tail(context.requestId)}-${context.courseIndex}`;
    let resultingBalancePiasters = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wallet = await Wallet.findOne({ student: context.student._id });
      if (!wallet) break;
      const priorPayment = (wallet.transactions || []).find(
        transaction => transaction.type === 'payment' && transaction.relatedPayment === requestReference
      );
      if (priorPayment) {
        resultingBalancePiasters = priorPayment.resultingBalancePiasters;
        break;
      }
      if (wallet.balancePiasters < context.amount.amountPiasters) break;

      const nextBalance = wallet.balancePiasters - context.amount.amountPiasters;
      const updatedWallet = await Wallet.findOneAndUpdate(
        {
          _id: wallet._id,
          balancePiasters: wallet.balancePiasters,
          transactions: { $not: { $elemMatch: { relatedPayment: requestReference } } }
        },
        {
          $set: { balancePiasters: nextBalance },
          $push: {
            transactions: {
              type: 'payment',
              amountPiasters: context.amount.amountPiasters,
              date: new Date(),
              relatedRequest: context.requestId,
              relatedPayment: requestReference,
              resultingBalancePiasters: nextBalance
            }
          }
        },
        { new: true }
      );
      if (updatedWallet) {
        resultingBalancePiasters = updatedWallet.balancePiasters;
        break;
      }
    }

    if (resultingBalancePiasters === null) {
      await saveSettlementAttempt(context, record, 'Failed', 'Wallet payment was not completed. No wallet debit was recorded for this attempt.');
      if (record.paymentMethod === 'wallet' && !record.transactionReference) {
        await ExtraHoursFinancialRecord.deleteOne({
          _id: record._id,
          status: 'Awaiting Payment Choice',
          paymentMethod: 'wallet',
          transactionReference: null
        });
      }
      const wallet = await Wallet.findOne({ student: context.student._id }).select('balancePiasters').lean();
      const available = Number(wallet?.balancePiasters) || 0;
      if (available < context.amount.amountPiasters) {
        return res.status(409).json({
          message: `Insufficient wallet balance. This course costs EGP ${(context.amount.amountPiasters / 100).toFixed(2)} and your wallet has EGP ${(available / 100).toFixed(2)}.`
        });
      }
      return res.status(409).json({ message: 'The wallet changed during payment. Please try again.' });
    }

    const now = new Date();
    const paidRecord = await ExtraHoursFinancialRecord.findOneAndUpdate(
      { _id: record._id, status: 'Awaiting Payment Choice', paymentMethod: 'wallet' },
      {
        $set: {
          status: 'Paid',
          settlementOption: 'pay-now',
          transactionReference: requestReference,
          date: now
        },
        $push: { statusHistory: { status: 'Paid', at: now, note: 'Paid from student wallet' } }
      },
      { new: true }
    ).lean();
    if (!paidRecord) {
      const latest = await ExtraHoursFinancialRecord.findOne(context.recordKey).lean();
      if (latest?.status === 'Paid' && latest.transactionReference === requestReference) {
        return res.json({
          settlement: { option: 'pay-now', status: 'paid' },
          balance: resultingBalancePiasters / 100,
          alreadyPaid: true
        });
      }
      return res.status(409).json({ message: 'Wallet was charged, but the payment record needs reconciliation. Contact the Coordinator before retrying.' });
    }

    await notifyAdvisingStudent(context.student._id, {
      type: NT.PAYMENT,
      title: 'Extra-hours payment received',
      message: `EGP ${(context.amount.amountPiasters / 100).toFixed(2)} was paid from your wallet for ${context.course.code}.`
    });
    return res.status(200).json({
      settlement: { option: 'pay-now', status: 'paid' },
      balance: resultingBalancePiasters / 100,
      alreadyPaid: false
    });
  } catch (err) {
    next(err);
  }
}

export async function startStripeExtraHoursCheckout(req, res, next) {
  try {
    const context = await loadOwnedApprovedCourse(req, res);
    if (!context) return;
    let existing = await ExtraHoursFinancialRecord.findOne(context.recordKey).lean();
    if (existing) {
      const settled = confirmedSettlementStatus(existing);
      if (settled === 'paid') {
        return res.status(409).json({ message: 'This course has already been paid.' });
      }
      if (settled === 'deferred') {
        return res.status(409).json({ message: 'This course was already added to the next installment.' });
      }
      if (existing.paymentMethod === 'wallet') {
        return res.status(409).json({ message: 'A wallet payment is already in progress for this course.' });
      }
      if (existing.gatewayCheckoutSessionId) {
        const previousSession = await getStripeCheckoutSession(existing.gatewayCheckoutSessionId);
        if (previousSession.status === 'open' && previousSession.url) {
          return res.json({ checkoutUrl: previousSession.url });
        }
        if (previousSession.payment_status === 'paid') {
          const finalized = await finalizeStripePayment(context, existing, previousSession);
          if (finalized.error) return res.status(409).json({ message: finalized.error });
          return res.status(409).json({ message: 'Payment succeeded. Refresh the page to see the updated status.' });
        }
      }
    }

    const session = await createStripeCheckoutSession({
      requestId: context.requestId,
      courseIndex: context.courseIndex,
      studentId: context.studentId,
      course: context.course,
      amountPiasters: context.amount.amountPiasters
    });
    if (!session.id || !session.url) {
      return res.status(502).json({ message: 'Stripe did not return a usable checkout session.' });
    }

    if (existing) {
      const refreshed = await ExtraHoursFinancialRecord.findOneAndUpdate(
        {
          _id: existing._id,
          status: 'Awaiting Payment Choice',
          $or: [{ paymentMethod: null }, { paymentMethod: 'gateway' }]
        },
        {
          $set: {
            settlementOption: 'pay-now',
            paymentMethod: 'gateway',
            gatewayCheckoutSessionId: session.id
          }
        },
        { new: true }
      ).lean();
      if (!refreshed) {
        await expireStripeCheckoutSession(session.id);
        return res.status(409).json({ message: 'Another payment method was selected for this course. Refresh and try again.' });
      }
    } else {
      try {
        await ExtraHoursFinancialRecord.create(
          makeFinanceClaim(context, 'gateway', { gatewayCheckoutSessionId: session.id })
        );
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
        await expireStripeCheckoutSession(session.id);
        const concurrent = await ExtraHoursFinancialRecord.findOne(context.recordKey).lean();
        if (concurrent?.paymentMethod === 'gateway' && concurrent.gatewayCheckoutSessionId) {
          const concurrentSession = await getStripeCheckoutSession(concurrent.gatewayCheckoutSessionId);
          if (concurrentSession.status === 'open' && concurrentSession.url) {
            return res.json({ checkoutUrl: concurrentSession.url });
          }
        }
        return res.status(409).json({ message: 'Another payment method was selected for this course. Refresh and try again.' });
      }
    }

    return res.json({ checkoutUrl: session.url });
  } catch (err) {
    next(err);
  }
}

export async function confirmStripeExtraHoursPayment(req, res, next) {
  try {
    const context = await loadOwnedApprovedCourse(req, res);
    if (!context) return;
    const sessionId = String(req.body?.sessionId || '');
    if (!sessionId.startsWith('cs_test_')) {
      return res.status(400).json({ message: 'Invalid Stripe test checkout session.' });
    }
    const record = await ExtraHoursFinancialRecord.findOne({
      ...context.recordKey,
      student: context.student._id,
      paymentMethod: 'gateway',
      gatewayCheckoutSessionId: sessionId
    }).lean();
    if (!record) return res.status(404).json({ message: 'Stripe checkout session not found for this course.' });
    if (record.semesterPaymentId) return res.status(409).json({ message: 'Confirm this payment from its semester checkout return link.' });

    const session = await getStripeCheckoutSession(sessionId);
    const finalized = await finalizeStripePayment(context, record, session);
    if (finalized.error) return res.status(409).json({ message: finalized.error });
    return res.json({
      settlement: { option: 'pay-now', status: 'paid' },
      alreadyPaid: finalized.alreadyPaid
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelStripeExtraHoursCheckout(req, res, next) {
  try {
    const context = await loadOwnedApprovedCourse(req, res);
    if (!context) return;
    const record = await ExtraHoursFinancialRecord.findOne({
      ...context.recordKey,
      student: context.student._id,
      paymentMethod: 'gateway',
      status: 'Awaiting Payment Choice'
    }).lean();
    if (!record) return res.json({ cancelled: true });
    if (record.semesterPaymentId) return res.status(409).json({ message: 'Cancel this payment from its semester checkout return link.' });
    if (!record.gatewayCheckoutSessionId) {
      await saveSettlementAttempt(context, record, 'Cancelled', 'Stripe checkout was cancelled without a completed payment.');
      await ExtraHoursFinancialRecord.deleteOne({ _id: record._id, status: 'Awaiting Payment Choice' });
      return res.json({ cancelled: true });
    }
    const session = await getStripeCheckoutSession(record.gatewayCheckoutSessionId);
    if (session.payment_status === 'paid') {
      const finalized = await finalizeStripePayment(context, record, session);
      if (finalized.error) return res.status(409).json({ message: finalized.error });
      return res.json({ cancelled: false, paid: true });
    }
    if (session.status === 'open') await expireStripeCheckoutSession(session.id);
    await saveSettlementAttempt(context, record, 'Cancelled', 'Stripe checkout was cancelled without a completed payment.');
    await ExtraHoursFinancialRecord.deleteOne({
      _id: record._id,
      status: 'Awaiting Payment Choice',
      gatewayCheckoutSessionId: session.id
    });
    return res.json({ cancelled: true });
  } catch (err) {
    next(err);
  }
}

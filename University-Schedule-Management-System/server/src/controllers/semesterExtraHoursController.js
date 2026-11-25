import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { User } from '../models/User.js';
import { Wallet } from '../models/Wallet.js';
import Request from '../models/ExtraHoursRequest.js';
import Finance from '../models/Extrahoursfinancialrecord.js';
import Payment from '../models/ExtraHoursSemesterPayment.js';
import { confirmedSettlementStatus, settledCourseIndexes } from '../utils/extraHoursSettlement.js';
import { createSemesterStripeCheckoutSession, getStripeCheckoutSession, expireStripeCheckoutSession, inPageCheckoutKey, StripeCheckoutError } from '../services/stripeCheckoutService.js';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';

class PaymentError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new PaymentError(status, message); };
const same = (a, b) => String(a) === String(b);
const amount = value => Math.round(Number(value) * 100);
const ledgerReference = payment => `EH-SEMESTER-${payment._id}`;
const scopeKey = (student, term) => `${student}:${term.academicYear}:${term.season}`;

async function ownedStudent(req) {
  if (!mongoose.isValidObjectId(req.user?.id)) fail(401, 'Please sign in again.');
  const student = await User.findById(req.user.id).select('role studentId name fullName isActive').lean();
  if (!student) fail(404, 'Student account not found.');
  if (student.isActive === false) fail(403, 'This account is inactive.');
  if (!['advising-student', 'advising_student'].includes(student.role)) fail(403, 'Only Advising Students can settle extra-hours charges.');
  return student;
}

async function semesterContext(req) {
  if (!mongoose.isValidObjectId(req.params.requestId)) fail(400, 'Invalid extra-hours request ID.');
  const student = await ownedStudent(req);
  const request = await Request.findOne({ _id: req.params.requestId, student: student._id, decision: 'approved' }).lean();
  if (!request) fail(404, 'Approved extra-hours request not found.');
  const term = request.term;
  if (!term?.academicYear || !term?.season) fail(409, 'The approved request needs a semester before it can be paid. Contact the Coordinator.');
  const requests = await Request.find({ student: student._id, decision: 'approved', 'term.academicYear': term.academicYear, 'term.season': term.season }).sort({ _id: 1 }).lean();
  const records = await Finance.find({ student: student._id, requestId: { $in: requests.map(row => String(row._id)) } }).lean();
  const allocations = [];
  for (const row of requests) {
    if (row.cost?.currency && row.cost.currency !== 'EGP') fail(409, 'Only EGP charges can be paid here.');
    const items = row.cost?.items || [];
    if (!items.length) fail(409, 'An approved request has no course charges. Contact the Coordinator.');
    const settled = settledCourseIndexes(row, records.filter(record => same(record.requestId, row._id)));
    let total = 0;
    items.forEach((item, courseIndex) => {
      const hours = Number(item.hours), rate = amount(item.ratePerHour), subtotal = amount(item.amount);
      if (!item.code || !Number.isSafeInteger(hours) || hours <= 0 || !Number.isSafeInteger(subtotal) || subtotal <= 0 ||
          !['new', 'repeated'].includes(item.kind) || rate !== (item.kind === 'repeated' ? 100000 : 80000) || subtotal !== hours * rate) {
        fail(409, 'An approved course charge is invalid. Contact the Coordinator.');
      }
      total += subtotal;
      if (!settled.has(courseIndex)) allocations.push({ requestId: String(row._id), courseIndex, code: item.code, hours,
        kind: item.kind, pricePerHourPiasters: rate, amountPiasters: subtotal });
    });
    if (!Number.isSafeInteger(total) || amount(row.cost.total) !== total) fail(409, 'The approved total does not match its course charges. Contact the Coordinator.');
  }
  return { student, request, term, records, allocations, activeKey: scopeKey(student._id, term) };
}

async function openPayment(context) {
  let payment = await Payment.findOne({ activeKey: context.activeKey }).lean();
  if (payment?.status === 'pending') return payment;
  if (!context.allocations.length) return null;
  if (payment) await Payment.updateOne({ _id: payment._id, status: payment.status }, { $unset: { activeKey: 1 } });
  const studentId = context.student.studentId || context.request.studentInfo?.studentId;
  if (!studentId) fail(409, 'The student ID is missing. Contact the Coordinator.');
  const total = context.allocations.reduce((sum, item) => sum + item.amountPiasters, 0);
  if (!Number.isSafeInteger(total) || total <= 0) fail(409, 'The semester total is invalid.');
  try {
    const saved = await Payment.create({ student: context.student._id, studentId,
      studentName: context.student.fullName || context.student.name || context.request.studentInfo?.name,
      requestId: String(context.request._id), term: context.term, activeKey: context.activeKey,
      allocations: context.allocations, amountPiasters: total, status: 'pending' });
    return saved.toObject();
  } catch (error) {
    if (error.code !== 11000) throw error;
    payment = await Payment.findOne({ activeKey: context.activeKey }).lean();
    if (!payment) fail(409, 'The semester payment changed. Refresh and try again.');
    return payment;
  }
}

async function acquire(payment) {
  const now = new Date();
  const locked = await Payment.findOneAndUpdate({ _id: payment._id, status: 'pending',
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
  { $set: { leaseUntil: new Date(now.getTime() + 120000), leaseToken: randomUUID() } }, { new: true }).lean();
  if (!locked) fail(409, 'This semester payment is already being processed. Refresh its status before retrying.');
  return locked;
}

// Preserve pre-existing unpaid records if a semester checkout is cancelled or replaced.
async function releaseReservations(paymentId) {
  await Finance.updateMany({ semesterPaymentId: paymentId, status: 'Awaiting Payment Choice', legacyAdopted: true },
    { $set: { semesterPaymentId: null, legacyAdopted: false, paymentMethod: null, settlementOption: null, gatewayCheckoutSessionId: null } });
  await Finance.deleteMany({ semesterPaymentId: paymentId, status: 'Awaiting Payment Choice', legacyAdopted: { $ne: true } });
}

async function adoptUnpaidLegacyRecord(record, item, payment) {
  const line = record.courses?.[0];
  if (record.status !== 'Awaiting Payment Choice' || record.semesterPaymentId || record.paymentMethod || record.settlementOption ||
      record.transactionReference || record.deferredChargeReference || record.gatewayCheckoutSessionId || record.paymentGroupReference ||
      record.reversal || record.requestCancelledAt || record.deferredChargePaidAt || record.amountPiasters !== item.amountPiasters ||
      (record.courseIndex != null && record.courseIndex !== item.courseIndex) || record.courses?.length !== 1 ||
      !line || line.courseCode !== item.code || line.hours !== item.hours || line.hourType !== item.kind ||
      line.pricePerHourPiasters !== item.pricePerHourPiasters ||
      (record.statusHistory || []).some(entry => ['Paid', 'Deferred to Next Installment', 'Refunded', 'Cancelled'].includes(entry.status))) return false;
  const wallet = await Wallet.findOne({ student: payment.student }).lean();
  const oldRef = `EH-WALLET-${String(item.requestId).slice(-12)}-${item.courseIndex}`;
  if ((wallet?.transactions || []).some(entry => entry.type === 'payment' &&
      (entry.relatedPayment === oldRef || (entry.relatedRequest === item.requestId && !entry.relatedPayment)))) return false;
  try {
    const claimed = await Finance.findOneAndUpdate({ _id: record._id, student: payment.student, requestId: item.requestId,
      courseIndex: record.courseIndex ?? null, semesterPaymentId: null, status: 'Awaiting Payment Choice',
      paymentMethod: null, settlementOption: null, transactionReference: null, deferredChargeReference: null,
      gatewayCheckoutSessionId: null, paymentGroupReference: null, requestCancelledAt: null, deferredChargePaidAt: null,
      reversal: null, amountPiasters: item.amountPiasters, 'courses.0.courseCode': item.code,
      'courses.0.hours': item.hours, 'courses.0.hourType': item.kind, 'courses.0.pricePerHourPiasters': item.pricePerHourPiasters,
      'courses.1': { $exists: false }, statusHistory: { $not: { $elemMatch: { status: { $in: ['Paid', 'Deferred to Next Installment', 'Refunded', 'Cancelled'] } } } } },
      { $set: { courseIndex: item.courseIndex, semesterPaymentId: payment._id, legacyAdopted: true, settlementOption: 'pay-now' } },
      { new: true }).lean();
    return Boolean(claimed);
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
}

async function reserveCourses(payment, context) {
  // Keep per-course allocation records for existing schedule, refund and history readers;
  // the student pays their combined amount in one wallet debit or card checkout.
  for (const item of payment.allocations) {
    const live = context.allocations.find(row => same(row.requestId, item.requestId) && row.courseIndex === item.courseIndex);
    const ownPaid = context.records.some(record => same(record.semesterPaymentId, payment._id) &&
      same(record.requestId, item.requestId) && record.courseIndex === item.courseIndex && record.status === 'Paid');
    if ((!live && !ownPaid) || live && live.amountPiasters !== item.amountPiasters) fail(409, 'The semester charges changed. Contact the Coordinator before retrying this payment.');
    const conflicting = context.records.filter(record => same(record.requestId, item.requestId) && !same(record.semesterPaymentId, payment._id) &&
      (record.courseIndex === item.courseIndex || record.courseIndex == null && record.courses?.some(course => course.courseCode === item.code)));
    if (conflicting.length) {
      if (conflicting.length === 1 && await adoptUnpaidLegacyRecord(conflicting[0], item, payment)) continue;
      fail(409, 'An earlier charge or payment attempt needs reconciliation. Contact the Coordinator before retrying.');
    }
    try {
      await Finance.create({ student: payment.student, studentId: payment.studentId, studentName: payment.studentName,
        requestId: item.requestId, courseIndex: item.courseIndex, semesterPaymentId: payment._id,
        amountPiasters: item.amountPiasters, status: 'Awaiting Payment Choice', settlementOption: 'pay-now', date: new Date(),
        courses: [{ courseCode: item.code, hours: item.hours, hourType: item.kind, pricePerHourPiasters: item.pricePerHourPiasters }],
        statusHistory: [{ status: 'Awaiting Payment Choice', at: new Date(), note: 'Included in semester payment' }] });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const existing = await Finance.findOne({ requestId: item.requestId, courseIndex: item.courseIndex }).lean();
      if (!existing || !same(existing.student, payment.student) || existing.amountPiasters !== item.amountPiasters ||
          !same(existing.semesterPaymentId, payment._id) || !['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment'].includes(existing.status)) {
        fail(409, 'A semester course payment changed. Refresh and check its status.');
      }
    }
  }
}

async function walletPayment(payment) {
  const wallet = await Wallet.findOne({ student: payment.student }).lean();
  const transaction = wallet?.transactions?.find(row => row.type === 'payment' && row.relatedPayment === ledgerReference(payment));
  if (transaction && transaction.amountPiasters !== payment.amountPiasters) fail(409, 'The wallet payment needs reconciliation. Contact the Coordinator.');
  return { wallet, transaction };
}

async function rememberAttempt(payment, status, note, kind) {
  for (const item of payment.allocations) await Request.updateOne({ _id: item.requestId, student: payment.student,
    settlementHistory: { $not: { $elemMatch: { attemptId: `${payment._id}:${kind}`, courseIndex: item.courseIndex, status } } } },
  { $push: { settlementHistory: { courseIndex: item.courseIndex, courseCode: item.code, attemptId: `${payment._id}:${kind}`,
    status, at: new Date(), note, settlementOption: 'pay-now' } } });
}

async function finish(payment, method, reference, deferred = false) {
  const now = new Date();
  await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: {
    settlementOption: deferred ? 'next-installment' : 'pay-now', paymentMethod: method,
    ...(deferred ? { deferredChargeReference: reference } : { transactionReference: reference })
  } });
  for (const item of payment.allocations) {
    // Allocation references are unique; the group reference is the single actual payment.
    const allocationReference = `${reference}:${item.requestId}:${item.courseIndex}`;
    await Finance.updateOne({ student: payment.student, semesterPaymentId: payment._id, requestId: item.requestId, courseIndex: item.courseIndex, status: 'Awaiting Payment Choice' },
      { $set: { status: deferred ? 'Deferred to Next Installment' : 'Paid', settlementOption: deferred ? 'next-installment' : 'pay-now',
        paymentMethod: method, paymentGroupReference: reference, date: now,
        ...(deferred ? { deferredChargeReference: allocationReference } : { transactionReference: allocationReference }) },
      $push: { statusHistory: { status: deferred ? 'Deferred to Next Installment' : 'Paid', at: now,
        note: deferred ? 'Semester total added to next installment' : 'Included in confirmed semester payment' } } });
  }
  const records = await Finance.find({ student: payment.student, semesterPaymentId: payment._id }).lean();
  if (!payment.allocations.every(item => records.some(record => same(record.requestId, item.requestId) && record.courseIndex === item.courseIndex &&
    record.amountPiasters === item.amountPiasters && confirmedSettlementStatus(record) === (deferred ? 'deferred' : 'paid')))) {
    fail(409, 'The semester payment needs reconciliation. Refresh its status before attempting another payment.');
  }
  const updated = await Payment.findOneAndUpdate({ _id: payment._id, status: 'pending' }, { $set: {
    status: deferred ? 'deferred' : 'paid', paymentMethod: method, settledAt: now,
    ...(deferred ? { deferredChargeReference: reference } : { transactionReference: reference })
  } }, { new: true }).lean();
  if (updated) await notifyAdvisingStudent(payment.student, {
    type: deferred ? NT.DEFERRED_CHARGE : NT.PAYMENT,
    title: deferred ? 'Semester charge deferred' : 'Semester payment received',
    message: `EGP ${(payment.amountPiasters / 100).toFixed(2)} for extra hours in ${payment.term.season} ${payment.term.academicYear} ${deferred ? 'was added to your next installment' : 'was paid'}.`
  });
  return { semesterPaymentId: String(payment._id), settlement: { option: deferred ? 'next-installment' : 'pay-now', status: deferred ? 'deferred' : 'paid' }, paid: !deferred };
}

async function finalizeCard(payment, session) {
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  if (session.id !== payment.gatewayCheckoutSessionId || session.status !== 'complete' || session.payment_status !== 'paid' ||
      session.currency !== 'egp' || Number(session.amount_total) !== payment.amountPiasters ||
      session.metadata?.semesterPaymentId !== String(payment._id) || session.metadata?.studentId !== payment.studentId || !intent) {
    fail(409, 'The card provider has not confirmed payment for this exact semester total.');
  }
  return finish(payment, 'gateway', intent);
}

const handle = action => async (req, res, next) => {
  let locked;
  try { await action(req, res, payment => { locked = payment; }); }
  catch (error) {
    if (error instanceof PaymentError) res.status(error.status).json({ message: error.message });
    else if (error instanceof StripeCheckoutError) {
      if (error.status === 503 && locked) await Payment.updateOne({ _id: locked._id, leaseToken: locked.leaseToken,
        status: 'pending', gatewayCheckoutSessionId: null }, { $set: { paymentMethod: null, settlementOption: null } });
      res.status(error.status).json({ message: error.status === 503
        ? 'Card payment is temporarily unavailable. Choose another payment method or try again later.'
        : 'The card provider could not complete this request. Check the payment status before retrying.' });
    }
    else next(error);
  }
  finally { if (locked) await Payment.updateOne({ _id: locked._id, leaseToken: locked.leaseToken }, { $set: { leaseUntil: null } }).catch(() => {}); }
};

async function chooseMethod(payment, method) {
  // The chosen method stays claimed even if a worker loses its lease. Another
  // method cannot collect money while an earlier wallet/card outcome is unknown.
  const chosen = await Payment.findOneAndUpdate({ _id: payment._id, status: 'pending', leaseToken: payment.leaseToken,
    settlementOption: { $ne: 'next-installment' }, $or: [{ paymentMethod: null }, { paymentMethod: method }] },
  { $set: { paymentMethod: method, settlementOption: 'pay-now' } }, { new: true }).lean();
  if (!chosen) fail(409, 'Another payment method is still being checked. Retry that method or cancel its checkout first.');
}

async function prepare(req, setLocked) {
  const context = await semesterContext(req);
  const expected = req.body?.expectedAmountPiasters;
  const due = context.allocations.reduce((sum, item) => sum + item.amountPiasters, 0);
  if (!Number.isSafeInteger(expected) || expected <= 0) fail(400, 'Confirm the semester amount before paying.');
  if (due > 0 && expected !== due) {
    const active = await Payment.findOne({ activeKey: context.activeKey, status: 'pending' }).lean();
    const recovering = active && (active.deferredChargeReference || active.transactionReference || (await walletPayment(active)).transaction);
    if (!recovering) fail(409, 'The semester balance changed. Refresh the page and confirm the updated total.');
  }
  let payment = await openPayment(context);
  if (!payment) return { alreadySettled: true };
  payment = await acquire(payment);
  setLocked(payment);
  // Resume an interrupted settlement before accepting a different payment choice.
  // Some allocation records may already be paid; the original debit must not repeat.
  if ((await walletPayment(payment)).transaction) return { completed: await finish(payment, 'wallet', ledgerReference(payment)) };
  if (payment.settlementOption === 'next-installment') return { completed: await finish(payment, null, payment.deferredChargeReference, true) };
  if (payment.paymentMethod === 'gateway' && payment.transactionReference) return { completed: await finish(payment, 'gateway', payment.transactionReference) };
  const extra = context.allocations.some(item => !payment.allocations.some(row => row.requestId === item.requestId && row.courseIndex === item.courseIndex));
  if (extra) {
    if (payment.gatewayCheckoutSessionId || (await walletPayment(payment)).transaction) fail(409, 'The semester balance changed during checkout. Complete or cancel the existing checkout before retrying.');
    await releaseReservations(payment._id);
    await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: 'cancelled', leaseUntil: null }, $unset: { activeKey: 1 } });
    return prepare(req, setLocked);
  }
  await reserveCourses(payment, context);
  return { payment };
}

export const paySemesterFromWallet = handle(async (req, res, setLocked) => {
  const { payment, alreadySettled, completed } = await prepare(req, setLocked);
  if (completed) return res.json(completed);
  if (alreadySettled) return res.json({ alreadySettled: true, message: 'This semester is already settled.' });
  const prior = await walletPayment(payment);
  if (!prior.transaction && payment.gatewayCheckoutSessionId) fail(409, 'A card checkout is already open for this semester. Complete or cancel it before paying from your wallet.');
  await chooseMethod(payment, 'wallet');
  let paid = Boolean(prior.transaction);
  for (let attempt = 0; !paid && attempt < 5; attempt++) {
    const { wallet, transaction } = await walletPayment(payment);
    if (transaction) { paid = true; break; }
    if (!wallet || wallet.balancePiasters < payment.amountPiasters) {
      await Payment.updateOne({ _id: payment._id, leaseToken: payment.leaseToken, status: 'pending', paymentMethod: 'wallet' },
        { $set: { paymentMethod: null, settlementOption: null } });
      await rememberAttempt(payment, 'Failed', 'Semester wallet payment declined because the balance was insufficient. No debit was made.', 'wallet');
      fail(409, `Insufficient wallet balance. The semester balance is EGP ${(payment.amountPiasters / 100).toFixed(2)} and your wallet has EGP ${((wallet?.balancePiasters || 0) / 100).toFixed(2)}.`);
    }
    const balance = wallet.balancePiasters - payment.amountPiasters;
    const updated = await Wallet.findOneAndUpdate({ _id: wallet._id, balancePiasters: wallet.balancePiasters,
      transactions: { $not: { $elemMatch: { relatedPayment: ledgerReference(payment) } } } },
    { $set: { balancePiasters: balance }, $push: { transactions: { type: 'payment', amountPiasters: payment.amountPiasters,
      relatedRequest: payment.requestId, relatedPayment: ledgerReference(payment), date: new Date(), resultingBalancePiasters: balance } } }, { new: true });
    paid = Boolean(updated);
  }
  if (!paid) {
    await Payment.updateOne({ _id: payment._id, leaseToken: payment.leaseToken, status: 'pending', paymentMethod: 'wallet' },
      { $set: { paymentMethod: null, settlementOption: null } });
    await rememberAttempt(payment, 'Failed', 'The wallet changed during the semester payment. No debit was made.', 'wallet');
    fail(409, 'Your wallet changed during payment. Please retry.');
  }
  res.json({ ...await finish(payment, 'wallet', ledgerReference(payment)), message: 'The semester balance was paid from your wallet.' });
});

export const deferSemester = handle(async (req, res, setLocked) => {
  const { payment, alreadySettled, completed } = await prepare(req, setLocked);
  if (completed) return res.json(completed);
  if (alreadySettled) return res.json({ alreadySettled: true, message: 'This semester is already settled.' });
  if ((await walletPayment(payment)).transaction) return res.json(await finish(payment, 'wallet', ledgerReference(payment)));
  if (payment.gatewayCheckoutSessionId) fail(409, 'Cancel the open card checkout before adding the semester balance to your next installment.');
  const chosen = await Payment.findOneAndUpdate({ _id: payment._id, status: 'pending', leaseToken: payment.leaseToken,
    paymentMethod: null, settlementOption: { $ne: 'pay-now' } }, { $set: { settlementOption: 'next-installment' } }, { new: true }).lean();
  if (!chosen) fail(409, 'A payment is still being checked. Complete or cancel it before choosing an installment.');
  res.status(201).json({ ...await finish(payment, null, `DEF-SEMESTER-${payment._id}`, true), message: 'The semester balance was added to your next installment.' });
});

// Where the student enters the card: our own page when it can show the card fields, otherwise the provider's page.
function cardCheckout(payment, session, key) {
  const opened = { semesterPaymentId: String(payment._id) };
  if (session.url) return { ...opened, checkoutUrl: session.url };
  return session.client_secret && key ? { ...opened, sessionId: session.id, clientSecret: session.client_secret, publishableKey: key } : null;
}

export const startSemesterCardCheckout = handle(async (req, res, setLocked) => {
  const { payment, alreadySettled, completed } = await prepare(req, setLocked);
  if (completed) return res.json(completed);
  if (alreadySettled) return res.json({ alreadySettled: true, message: 'This semester is already settled.' });
  if ((await walletPayment(payment)).transaction) return res.json(await finish(payment, 'wallet', ledgerReference(payment)));
  await chooseMethod(payment, 'gateway');
  const key = req.body?.inPage === true ? inPageCheckoutKey() : null;
  if (payment.gatewayCheckoutSessionId) {
    const session = await getStripeCheckoutSession(payment.gatewayCheckoutSessionId);
    if (session.id !== payment.gatewayCheckoutSessionId) fail(502, 'The card checkout could not be verified. Please retry.');
    if (session.payment_status === 'paid') return res.json(await finalizeCard(payment, session));
    const opened = session.status === 'open' && cardCheckout(payment, session, key);
    if (opened) return res.json(opened);
    if (session.status === 'expired') {
      await rememberAttempt(payment, 'Cancelled', 'Semester card checkout expired without a payment.', 'card');
      await releaseReservations(payment._id);
      await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: 'cancelled' }, $unset: { activeKey: 1 } });
      fail(409, 'The expired card checkout was cleared. Select Pay By Card again to start a new checkout.');
    }
    fail(409, 'This card checkout has expired. Cancel it and retry payment.');
  }
  const session = await createSemesterStripeCheckoutSession(payment, { inPage: Boolean(key) });
  const opened = session.id && cardCheckout(payment, session, key);
  if (!opened) fail(502, 'The card provider did not return a checkout link.');
  await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { paymentMethod: 'gateway', gatewayCheckoutSessionId: session.id } });
  await Finance.updateMany({ semesterPaymentId: payment._id, status: 'Awaiting Payment Choice' }, { $set: { paymentMethod: 'gateway', gatewayCheckoutSessionId: session.id } });
  res.json(opened);
});

async function ownedPayment(req) {
  if (!mongoose.isValidObjectId(req.params.paymentId)) fail(400, 'Invalid semester payment ID.');
  const student = await ownedStudent(req);
  const payment = await Payment.findOne({ _id: req.params.paymentId, student: student._id }).lean();
  if (!payment) fail(404, 'Semester payment not found.');
  return payment;
}

export const confirmSemesterCardPayment = handle(async (req, res, setLocked) => {
  let payment = await ownedPayment(req);
  const sessionId = String(req.body?.sessionId || '');
  if (!sessionId.startsWith('cs_test_') || sessionId !== payment.gatewayCheckoutSessionId) fail(400, 'Invalid card checkout session for this semester.');
  if (payment.status === 'paid') return res.json({ paid: true, alreadyPaid: true });
  payment = await acquire(payment); setLocked(payment);
  res.json(await finalizeCard(payment, await getStripeCheckoutSession(sessionId)));
});

export const cancelSemesterCardCheckout = handle(async (req, res, setLocked) => {
  let payment = await ownedPayment(req);
  if (payment.status === 'paid') return res.json({ paid: true, cancelled: false });
  if (payment.status === 'cancelled') return res.json({ cancelled: true });
  if (payment.paymentMethod !== 'gateway' || !payment.gatewayCheckoutSessionId) fail(409, 'There is no card checkout to cancel.');
  payment = await acquire(payment); setLocked(payment);
  const session = await getStripeCheckoutSession(payment.gatewayCheckoutSessionId);
  if (session.id !== payment.gatewayCheckoutSessionId) fail(502, 'The card checkout could not be verified. Please retry.');
  if (session.payment_status === 'paid') return res.json({ ...await finalizeCard(payment, session), cancelled: false });
  if (!['open', 'expired'].includes(session.status)) fail(409, 'The card payment is awaiting confirmation. It cannot be cancelled yet.');
  if (session.status === 'open') await expireStripeCheckoutSession(session.id);
  // Keep cancelled attempts in history without leaving a charge that blocks a retry.
  await rememberAttempt(payment, 'Cancelled', 'Semester card checkout cancelled without a payment.', 'card');
  await releaseReservations(payment._id);
  await Payment.updateOne({ _id: payment._id, status: 'pending' }, { $set: { status: 'cancelled' }, $unset: { activeKey: 1 } });
  res.json({ cancelled: true, message: 'Card checkout cancelled. No payment was taken.' });
});

export const getSemesterReceipt = handle(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const payment = await ownedPayment(req);
  if (!['paid', 'deferred'].includes(payment.status)) fail(404, 'No confirmed semester payment document is available.');
  const records = await Finance.find({ student: payment.student, semesterPaymentId: payment._id }).lean();
  if (records.some(record => ['Refunded', 'Cancelled'].includes(record.status))) fail(409, 'This semester payment has a reversal. View the updated documents in your payment history.');
  const deferred = payment.status === 'deferred';
  if (!payment.allocations.every(item => records.some(record => record.requestId === item.requestId && record.courseIndex === item.courseIndex &&
      record.amountPiasters === item.amountPiasters && confirmedSettlementStatus(record) === (deferred ? 'deferred' : 'paid')))) {
    fail(409, 'The semester settlement changed. Check your payment history for the current records.');
  }
  res.json({ document: { type: deferred ? 'deferred-confirmation' : 'paid-receipt', title: deferred ? 'Semester deferred-payment confirmation' : 'Semester payment receipt',
    status: deferred ? 'Not Paid – Deferred' : 'Paid', studentName: payment.studentName, studentId: payment.studentId,
    requestId: payment.requestId, semesterPaymentId: String(payment._id), term: payment.term,
    courses: payment.allocations.map(item => item.code), currency: 'EGP', amount: payment.amountPiasters / 100,
    date: payment.settledAt, paymentMethod: deferred ? null : payment.paymentMethod,
    transactionReference: payment.transactionReference || null, deferredChargeReference: payment.deferredChargeReference || null,
    installment: deferred ? 'Next installment' : null,
    notice: deferred ? 'This confirms the semester charge was added to the next installment. It is not proof of payment.' : null } });
});

export function requireSemesterPayment(req, res) {
  res.status(409).json({ message: 'Extra-hours payments now cover the entire semester. Refresh the Extra hours page to pay its total.' });
}

import { ExtraHoursFinancialRecord } from '../models/ExtraHoursFinancialRecord.js';
import { Wallet } from '../models/Wallet.js';
import { User } from '../models/User.js';
import mongoose from 'mongoose';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import { phaseOf, releaseEntrySeats, removeRegistration } from './advisingScheduleService.js';
import { notifyAdvisingStudent } from './notificationService.js';
import { reversalEligibility, REVERSAL_STATUS } from '../utils/reversalRules.js';

export class ReversalError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const egp = (piasters) => `EGP ${(piasters / 100).toFixed(2)}`;

// Call this from the feature that cancels an approved extra-hours request.
// It makes that request's financial records eligible for a refund / charge cancellation.
export async function markRequestCancelled(requestId, at = new Date(), studentId = null) {
  return ExtraHoursFinancialRecord.updateMany(
    { requestId, requestCancelledAt: null, ...(studentId ? { student: studentId } : {}) },
    { $set: { requestCancelledAt: at } }
  );
}

// Reconcile cancellations made by another request workflow without trusting a mismatched student.
export async function reconcileRequestCancellation(record) {
  if (record.requestCancelledAt || !mongoose.isValidObjectId(record.requestId)) return record;
  const request = await ExtraHoursRequest.findOne({ _id: record.requestId, student: record.student }).lean();
  if (!request || !['cancelled', 'canceled', 'withdrawn'].includes(String(request.decision || '').toLowerCase())) return record;
  const at = request.cancelledAt || request.decidedAt || request.updatedAt || new Date();
  await markRequestCancelled(record.requestId, at, record.student);
  return { ...record, requestCancelledAt: at };
}

// Credits the student's wallet once. Safe to call again: the wallet ledger is checked first,
// and the write only succeeds if the balance has not changed in the meantime.
export async function creditRefund({ studentId, amountPiasters, requestId, paymentRef }) {
  const makeTransaction = (resulting) => ({
    type: 'refund', amountPiasters, date: new Date(),
    relatedRequest: requestId, relatedPayment: paymentRef, resultingBalancePiasters: resulting
  });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const wallet = await Wallet.findOne({ student: studentId });
    if (!wallet) {
      try {
        await Wallet.create({ student: studentId, balancePiasters: amountPiasters, transactions: [makeTransaction(amountPiasters)] });
        return { credited: true };
      } catch (err) {
        if (err.code === 11000) continue; // someone created the wallet at the same moment
        throw err;
      }
    }
    if (wallet.transactions.some((t) => t.type === 'refund' && t.relatedPayment === paymentRef)) {
      return { credited: false, alreadyCredited: true };
    }
    const newBalance = wallet.balancePiasters + amountPiasters;
    const updated = await Wallet.findOneAndUpdate(
      {
        _id: wallet._id,
        balancePiasters: wallet.balancePiasters,
        transactions: { $not: { $elemMatch: { type: 'refund', relatedPayment: paymentRef } } }
      },
      { $set: { balancePiasters: newBalance }, $push: { transactions: makeTransaction(newBalance) } },
      { new: true }
    );
    if (updated) return { credited: true };
  }
  throw new Error('The wallet is busy, please try again');
}

// Removes the extra hours' schedule additions that were never applied for good.
// Convention: schedule entries added for an extra-hours request carry `extraHoursRequestId`.
export async function revokeExtraHours(record) {
  const drafts = await ScheduleDraft.find({ student: record.student, 'entries.extraHoursRequestId': record.requestId });
  let draftEntriesRemoved = 0;
  for (const draft of drafts) {
    if (phaseOf(draft.status) === 'processed') continue;
    const codes = new Set((record.courses || []).map(c => String(c.courseCode).replace(/\s+/g, '').toUpperCase()));
    const entries = draft.entries.filter(e => e.extraHoursRequestId === record.requestId &&
      codes.has(String(e.courseCode).replace(/\s+/g, '').toUpperCase()) &&
      (!draft.processedAt || (e.addedAt && new Date(e.addedAt) > new Date(draft.processedAt))));
    for (const entry of entries) {
      draft.entries = draft.entries.filter(candidate => String(candidate.course) !== String(entry.course));
      await draft.save();
      await releaseEntrySeats(entry);
      if (!await ScheduleDraft.exists({ student: record.student, 'entries.course': entry.course })) {
        await removeRegistration(record.student, entry.course);
      }
      draftEntriesRemoved += 1;
    }
  }
  const user = await User.findById(record.student).select('schedule').lean();
  const courseCodes = new Set((record.courses || []).map((course) => course.courseCode));
  const entries = (user?.schedule || []).filter((entry) =>
    entry &&
    entry.extraHoursRequestId === record.requestId &&
    courseCodes.has(entry.courseCode)
  );
  if (entries.length) {
    await User.updateOne(
      { _id: record.student },
      { $pull: { schedule: { extraHoursRequestId: record.requestId, courseCode: { $in: [...courseCodes] } } } }
    );
  }
  return { revokedCourses: (record.courses || []).map((c) => c.courseCode), scheduleEntriesRemoved: entries.length + draftEntriesRemoved };
}

export async function reverseCharge({ recordId, reason, staff }) {
  let record = await ExtraHoursFinancialRecord.findById(recordId).lean();
  if (!record) throw new ReversalError(404, 'Financial record not found');
  record = await reconcileRequestCancellation(record);

  const resuming = Boolean(record.reversal) && record.reversal.completed === false;
  const originalStatus = record.status;
  let action;

  if (resuming) {
    action = record.reversal.type; // finish a reversal that stopped half-way
  } else {
    const check = reversalEligibility(record);
    if (!check.eligible) throw new ReversalError(409, check.reason);
    action = check.action;
    const filter = { _id: record._id, status: record.status, reversal: null, requestCancelledAt: { $ne: null } };
    if (action === 'cancel') filter.deferredChargePaidAt = null;
    // The status change is the lock: only one request can win it, so a charge is never reversed twice.
    const claimed = await ExtraHoursFinancialRecord.findOneAndUpdate(
      filter,
      {
        $set: {
          status: REVERSAL_STATUS[action],
          reversal: {
            type: action, reason, performedBy: staff.id, performedByName: staff.name,
            performedByEmail: staff.email, performedByRole: staff.role, performedAt: new Date(),
            amountPiasters: record.amountPiasters, walletTransactionRef: null,
            revokedCourses: [], scheduleEntriesRemoved: 0, completed: false
          }
        }
      },
      { new: true }
    ).lean();
    if (!claimed) throw new ReversalError(409, 'This charge was already reversed or changed by someone else. Refresh and try again.');
    record = claimed;
  }

  if (action === 'refund') {
    try {
      await creditRefund({
        studentId: record.student, amountPiasters: record.amountPiasters,
        requestId: record.requestId, paymentRef: record.transactionReference
      });
    } catch (err) {
      if (!resuming) {
        await ExtraHoursFinancialRecord.findOneAndUpdate(
          { _id: record._id, 'reversal.completed': false },
          { $set: { status: originalStatus, reversal: null } }
        ).lean();
      }
      throw new ReversalError(500, 'The wallet could not be credited, so nothing was changed. Please try again.');
    }
  }

  let revoked;
  try {
    revoked = await revokeExtraHours(record);
  } catch (err) {
    throw new ReversalError(500, 'The money step is done, but the extra hours could not be revoked yet. Press the button again to finish.');
  }

  const newStatus = REVERSAL_STATUS[action];
  const who = record.reversal.performedByName || staff.name || 'staff';
  const finished = await ExtraHoursFinancialRecord.findOneAndUpdate(
    { _id: record._id, 'reversal.completed': false },
    {
      $set: {
        'reversal.completed': true,
        'reversal.walletTransactionRef': action === 'refund' ? record.transactionReference : null,
        'reversal.revokedCourses': revoked.revokedCourses,
        'reversal.scheduleEntriesRemoved': revoked.scheduleEntriesRemoved
      },
      $push: { statusHistory: { status: newStatus, at: new Date(), note: `${action === 'refund' ? 'Refunded to wallet' : 'Deferred charge cancelled'} by ${who}: ${record.reversal.reason}` } }
    },
    { new: true }
  ).lean();

  const result = finished || (await ExtraHoursFinancialRecord.findById(record._id).lean());
  if (finished) {
    try {
      await notifyAdvisingStudent(record.student, action === 'refund'
        ? { type: 'refund', title: 'Extra-hours payment refunded', message: `${egp(record.amountPiasters)} was refunded to your wallet for extra-hours request ${record.requestId}. The related extra hours were removed.` }
        : { type: 'deferred-charge', title: 'Deferred charge cancelled', message: `The ${egp(record.amountPiasters)} deferred charge for extra-hours request ${record.requestId} was cancelled in the extra-hours records.` });
    } catch (err) {
      console.error('Reversal notification failed:', err.message); // never undo a finished reversal for this
    }
  }
  return result;
}

import Joi from 'joi';
import mongoose from 'mongoose';
import { reverseCharge, ReversalError } from '../services/reversalService.js';
import { toFinanceDto } from '../utils/financeFilters.js';
import { User } from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import ExtraHoursSemesterPayment from '../models/ExtraHoursSemesterPayment.js';
import { allExtraHoursCoursesSettled } from '../utils/extraHoursSettlement.js';
import { markRequestCancelled } from '../services/reversalService.js';
import { notifyCoordinators, COORDINATOR_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';

const bodySchema = Joi.object({ reason: Joi.string().trim().min(5).max(500).required() });

// Req 102: POST /api/extra-hours-finance/:id/reversal   body: { "reason": "..." }
export async function reverseRecord(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid record id' });
    const { value, error } = bodySchema.validate(req.body || {});
    if (error) return res.status(400).json({ message: 'A reason of 5 to 500 characters is required' });

    const record = await reverseCharge({ recordId: req.params.id, reason: value.reason, staff: req.staff });
    const dto = toFinanceDto(record, { detailed: true });

    // Notify every active coordinator of a deferred-charge cancellation, including the coordinator who performed it.
    const kind = dto.reversal?.type === 'refund' ? 'refund' : 'deferred-charge cancellation';
    const amount = Number.isFinite(record?.amountPiasters) ? ` of EGP ${(record.amountPiasters / 100).toFixed(2)}` : '';
    const actorId = req.staff?._id || req.staff?.id || req.user?._id || req.user?.id;
    let student = null;
    try { student = await User.findById(record?.student).select('name fullName studentId').lean(); } catch { /* name only */ }
    const studentLabel = student
      ? `${student.fullName || student.name}${student.studentId ? ` (ID: ${student.studentId})` : ''}`
      : `request ${record?.requestId}`;
    await notifyCoordinators(
      {
        type: NT.FINANCIAL_REVERSAL,
        title: dto.reversal?.type === 'refund' ? 'Financial reversal processed' : 'Deferred charge cancelled',
        message: `${req.staff?.name || 'Staff'} processed an extra-hours ${kind}${amount} for student ${studentLabel}.`
      },
      { excludeIds: dto.reversal?.type === 'refund' && actorId ? [String(actorId)] : [] }
    );

    res.json({
      message: dto.reversal?.type === 'refund'
        ? 'The amount was refunded to the student\'s wallet and the extra hours were revoked.'
        : 'The deferred charge was cancelled in the extra-hours records and the extra hours were revoked.',
      record: dto
    });
  } catch (err) {
    if (err instanceof ReversalError) return res.status(err.status).json({ message: err.message });
    next(err);
  }
}
// A settled request can be cancelled before its individual charges are reversed.
export async function cancelSettledRequest(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid request id' });
    const { value, error } = bodySchema.validate(req.body || {});
    if (error) return res.status(400).json({ message: 'A reason of 5 to 500 characters is required' });
    const request = await ExtraHoursRequest.findById(req.params.id).lean();
    if (!request) return res.status(404).json({ message: 'Extra-hours request not found' });
    if (request.decision === 'cancelled') {
      await markRequestCancelled(String(request._id), request.cancelledAt || request.updatedAt || new Date(), request.student);
      return res.json({ message: 'The request is already cancelled.', requestId: String(request._id) });
    }
    if (request.decision !== 'approved') return res.status(409).json({ message: 'Only approved requests can be cancelled.' });
    const records = await ExtraHoursFinancialRecord.find({ requestId: String(request._id), student: request.student }).lean();
    if (!allExtraHoursCoursesSettled(request, records)) return res.status(409).json({ message: 'All course charges must be settled before this request can be cancelled. Resolve any pending checkout first.' });
    if (await ExtraHoursSemesterPayment.exists({ student: request.student, status: 'pending', 'allocations.requestId': String(request._id) }))
      return res.status(409).json({ message: 'A semester payment is still in progress. Complete or cancel it first.' });
    const now = new Date();
    const saved = await ExtraHoursRequest.findOneAndUpdate({ _id: request._id, decision: 'approved' },
      { $set: { decision: 'cancelled', cancelledAt: now, cancelledBy: req.staff.id, cancellationReason: value.reason } }, { new: true }).lean();
    if (!saved) return res.status(409).json({ message: 'The request changed. Refresh and try again.' });
    await markRequestCancelled(String(request._id), now, request.student);
    return res.json({ message: 'Request cancelled. Reverse each eligible charge from its financial record.', requestId: String(request._id) });
  } catch (err) { next(err); }
}

import Joi from 'joi';
import mongoose from 'mongoose';
import { reverseCharge, ReversalError } from '../services/reversalService.js';
import { toFinanceDto } from '../utils/financeFilters.js';
import { User } from '../models/User.js';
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

    // Notify coordinators (except the one who just did it) that a financial reversal happened.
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
        title: 'Financial reversal processed',
        message: `${req.staff?.name || 'Staff'} processed an extra-hours ${kind}${amount} for student ${studentLabel}.`
      },
      { excludeIds: actorId ? [String(actorId)] : [] }
    );

    res.json({
      message: dto.reversal?.type === 'refund'
        ? 'The amount was refunded to the student\'s wallet and the extra hours were revoked.'
        : 'The deferred charge was removed from the next installment and the extra hours were revoked.',
      record: dto
    });
  } catch (err) {
    if (err instanceof ReversalError) return res.status(err.status).json({ message: err.message });
    next(err);
  }
}
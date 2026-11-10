import Joi from 'joi';
import mongoose from 'mongoose';
import { reverseCharge, ReversalError } from '../services/reversalService.js';
import { toFinanceDto } from '../utils/financeFilters.js';

const bodySchema = Joi.object({ reason: Joi.string().trim().min(5).max(500).required() });

// Req 102: POST /api/extra-hours-finance/:id/reversal   body: { "reason": "..." }
export async function reverseRecord(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid record id' });
    const { value, error } = bodySchema.validate(req.body || {});
    if (error) return res.status(400).json({ message: 'A reason of 5 to 500 characters is required' });

    const record = await reverseCharge({ recordId: req.params.id, reason: value.reason, staff: req.staff });
    const dto = toFinanceDto(record, { detailed: true });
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

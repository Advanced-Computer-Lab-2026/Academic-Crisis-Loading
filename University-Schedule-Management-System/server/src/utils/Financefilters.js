import Joi from 'joi';
import { FINANCE_STATUSES, SETTLEMENT_OPTIONS } from '../models/ExtraHoursFinancialRecord.js';
import { reversalEligibility } from './reversalRules.js';
import { cairoDayStart, nextCalendarDay } from './cairoDay.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Parses YYYY-MM-DD as a UTC day; returns null if it is not a real calendar date.
export function parseDay(text) {
  if (!DAY.test(text)) return null;
  const d = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text ? null : d;
}

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const day = Joi.string().trim().allow('').custom((v, helpers) => (v === '' || parseDay(v) ? v : helpers.error('any.invalid')))
  .messages({ 'any.invalid': 'Dates must be real dates in YYYY-MM-DD format' });

// Search (req 99) + filters (req 100). Unknown query parameters are rejected.
export const financeQuerySchema = Joi.object({
  q: Joi.string().trim().max(100).allow(''),
  dateFrom: day,
  dateTo: day,
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTIONS).allow(''),
  status: Joi.string().valid(...FINANCE_STATUSES).allow('')
});

export function validateFinanceQuery(query) {
  const { value, error } = financeQuerySchema.validate(query, { abortEarly: false });
  if (error) return { error: error.details.map((d) => d.message).join('; ') };
  if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
    return { error: 'The start date must not be after the end date' };
  }
  return { value };
}

// Turns validated query values into a MongoDB filter. All conditions combine with AND.
export function buildFinanceFilter({ q, dateFrom, dateTo, settlementOption, status } = {}) {
  const filter = {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ studentId: rx }, { requestId: rx }, { transactionReference: rx }, { deferredChargeReference: rx }];
  }
  if (dateFrom || dateTo) {
    filter.date = {};
    if (dateFrom) filter.date.$gte = cairoDayStart(dateFrom);
    if (dateTo) filter.date.$lt = cairoDayStart(nextCalendarDay(dateTo));
  }
  if (settlementOption) filter.settlementOption = settlementOption;
  if (status) filter.status = status;
  return filter;
}

// Shape returned by the API (EGP instead of piasters).
export function toFinanceDto(r, { detailed = false } = {}) {
  const dto = {
    id: String(r._id),
    studentId: r.studentId,
    studentName: r.studentName || null,
    requestId: r.requestId,
    courseIndex: Number.isSafeInteger(r.courseIndex) ? r.courseIndex : null,
    amount: r.amountPiasters / 100,
    currency: 'EGP',
    settlementOption: r.settlementOption || null,
    paymentMethod: r.paymentMethod || null,
    transactionReference: r.transactionReference || null,
    deferredChargeReference: r.deferredChargeReference || null,
    reference: r.transactionReference || r.deferredChargeReference || null,
    date: r.date,
    status: r.status
  };
  if (detailed) {
    dto.courses = (r.courses || []).map((c) => ({
      courseCode: c.courseCode,
      hours: c.hours,
      hourType: c.hourType,
      pricePerHour: c.pricePerHourPiasters / 100,
      subtotal: (c.hours * c.pricePerHourPiasters) / 100
    }));
    dto.statusHistory = (r.statusHistory || []).map((h) => ({ status: h.status, at: h.at, note: h.note || null }));
    dto.requestCancelledAt = r.requestCancelledAt || null;
    dto.reversalEligibility = reversalEligibility(r);
    dto.reversal = r.reversal
      ? {
          type: r.reversal.type,
          reason: r.reversal.reason,
          performedByName: r.reversal.performedByName || null,
          performedByEmail: r.reversal.performedByEmail || null,
          performedByRole: r.reversal.performedByRole || null,
          performedAt: r.reversal.performedAt,
          amount: (r.reversal.amountPiasters || r.amountPiasters) / 100,
          walletTransactionRef: r.reversal.walletTransactionRef || null,
          revokedCourses: r.reversal.revokedCourses || [],
          scheduleEntriesRemoved: r.reversal.scheduleEntriesRemoved || 0,
          completed: r.reversal.completed !== false
        }
      : null;
    dto.createdAt = r.createdAt;
    dto.updatedAt = r.updatedAt;
  }
  return dto;
}

const COLUMNS = [
  ['Record ID', 'id'], ['Student ID', 'studentId'], ['Student Name', 'studentName'], ['Request ID', 'requestId'],
  ['Amount (EGP)', 'amount'], ['Settlement Option', 'settlementOption'], ['Payment Method', 'paymentMethod'],
  ['Transaction Reference', 'transactionReference'], ['Deferred Charge Reference', 'deferredChargeReference'],
  ['Date', 'date'], ['Status', 'status']
];

function cell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : typeof value === 'number' ? value.toFixed(2) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// UTF-8 BOM first so Excel opens it correctly.
export function toFinanceCsv(dtos) {
  const lines = [COLUMNS.map(([h]) => h).join(',')];
  for (const dto of dtos) lines.push(COLUMNS.map(([, k]) => cell(dto[k])).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

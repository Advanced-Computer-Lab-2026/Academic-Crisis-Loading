import Joi from 'joi';
import { ACTIVITY_ACTIONS } from '../models/ScheduleActivity.js';
import { toCsv } from './csv.js';
import { cairoDayStart, nextCalendarDay } from './cairoDay.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function parseDay(text) {
  if (!DAY.test(text)) return null;
  const d = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text ? null : d;
}
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const day = Joi.string().trim().allow('').custom((v, helpers) => (v === '' || parseDay(v) ? v : helpers.error('any.invalid')))
  .messages({ 'any.invalid': 'Dates must be real dates in YYYY-MM-DD format' });

// q = search (req 125); action + dates = filters (req 124); studentId = one student's history (req 123).
const querySchema = Joi.object({
  q: Joi.string().trim().max(100).allow(''),
  studentId: Joi.string().trim().pattern(/^[A-Za-z0-9-]{1,32}$/).allow(''),
  action: Joi.string().valid(...ACTIVITY_ACTIONS).allow(''),
  dateFrom: day,
  dateTo: day
});

export function validateActivityQuery(query) {
  const { value, error } = querySchema.validate(query, { abortEarly: false });
  if (error) return { error: error.details.map((d) => d.message).join('; ') };
  if (value.dateFrom && value.dateTo && value.dateFrom > value.dateTo) {
    return { error: 'The start date must not be after the end date' };
  }
  return { value };
}

export function buildActivityFilter({ q, studentId, action, dateFrom, dateTo } = {}) {
  const filter = {};
  if (studentId) filter.studentId = studentId;
  if (action) filter.action = action;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ studentId: rx }, { staffName: rx }, { staffEmail: rx }];
  }
  if (dateFrom || dateTo) {
    filter.performedAt = {};
    if (dateFrom) filter.performedAt.$gte = cairoDayStart(dateFrom);
    if (dateTo) filter.performedAt.$lt = cairoDayStart(nextCalendarDay(dateTo));
  }
  return filter;
}

const roleLabel = (r) => (r ? String(r).replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : null);

export function toActivityDto(a) {
  return {
    id: String(a._id),
    studentId: a.studentId,
    studentName: a.studentName || null,
    action: a.action,
    scheduleVersion: a.scheduleVersion,
    staffName: a.staffName || null,
    staffEmail: a.staffEmail || null,
    staffRole: roleLabel(a.staffRole),
    performedAt: a.performedAt,
    reopeningReason: a.reopeningReason || null
  };
}

const COLUMNS = [
  ['Student ID', 'studentId'], ['Student Name', 'studentName'], ['Action', 'action'], ['Schedule Version', 'scheduleVersion'],
  ['Staff Name', 'staffName'], ['Staff GUC Email', 'staffEmail'], ['Staff Role', 'staffRole'],
  ['Date and Time', 'performedAt'], ['Reopening Reason', 'reopeningReason']
];
export const toActivityCsv = (dtos) => toCsv(COLUMNS, dtos);

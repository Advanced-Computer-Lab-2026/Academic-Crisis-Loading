import Joi from 'joi';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';

const sessionSchema = Joi.object({
  courseCode: Joi.string().trim().uppercase().min(1).max(20).required(),
  courseName: Joi.string().trim().min(1).max(160).required(),
  activityType: Joi.string().valid('lecture', 'tutorial', 'lab').required(),
  groupNumber: Joi.string().trim().min(1).max(20).required(),
  day: Joi.string().valid('Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday').required(),
  startTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
  endTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
  room: Joi.string().trim().min(1).max(80).required()
}).unknown(false);

const createSchema = Joi.object({
  academicYear: Joi.string().trim().pattern(/^\d{4}-\d{4}$/).required(),
  term: Joi.string().valid('Winter', 'Spring', 'Summer').required(),
  major: Joi.string().trim().uppercase().min(1).max(60).required(),
  semester: Joi.number().integer().min(1).max(20).required(),
  studyGroup: Joi.string().trim().min(1).max(30).required(),
  sessions: Joi.array().items(sessionSchema).min(1).required()
}).unknown(false);

function hasTimeConflict(sessions) {
  const byDay = new Map();
  for (const session of sessions) {
    const intervals = byDay.get(session.day) || [];
    const start = Number(session.startTime.replace(':', ''));
    const end = Number(session.endTime.replace(':', ''));
    if (end <= start || intervals.some(item => start < item.end && end > item.start)) return true;
    intervals.push({ start, end });
    byDay.set(session.day, intervals);
  }
  return false;
}

export async function createStandardScheduleTemplate(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false, convert: true });
    if (error) return res.status(400).json({ message: error.message });
    if (hasTimeConflict(value.sessions)) {
      return res.status(400).json({ message: 'Schedule sessions must have valid times and cannot overlap on the same day' });
    }

    const template = await StandardScheduleTemplate.create({
      ...value,
      createdBy: req.scheduleTemplateTestMode ? null : req.user._id
    });
    res.status(201).json({ template });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'A standard schedule template already exists for this academic year, term, major, semester, and study group' });
    }
    next(err);
  }
}

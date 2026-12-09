import Joi from 'joi';
import * as service from '../services/examScheduleService.js';

const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) {
    if (err instanceof service.ExamScheduleError) return res.status(err.status).json({ message: err.message, ...err.extra });
    next(err);
  }
};

const validate = (schema, value) => {
  const { error, value: clean } = schema.validate(value, { abortEarly: true, stripUnknown: true });
  if (error) throw new service.ExamScheduleError(400, error.details[0].message);
  return clean;
};

const generateSchema = Joi.object({
  termId: Joi.string().required().messages({ 'any.required': 'Choose an academic term.' }),
  startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow('', null).messages({ 'string.pattern.base': 'The first exam day must be a date (YYYY-MM-DD).' })
});
const moveSchema = Joi.object({
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required().messages({ 'any.required': 'Choose a day.', 'string.pattern.base': 'Choose a valid day.' })
});

// GET /api/exam-schedules/overview?termId=
export const getOverview = handle(async (req, res) => {
  res.json(await service.overview(req.query.termId || null));
});

// GET /api/exam-schedules?termId=
export const listSchedules = handle(async (req, res) => {
  if (!req.query.termId) throw new service.ExamScheduleError(400, 'Choose an academic term.');
  res.json({ schedules: await service.listForTerm(req.query.termId) });
});

// POST /api/exam-schedules  { termId, startDate }
export const generateSchedule = handle(async (req, res) => {
  const body = validate(generateSchema, req.body || {});
  res.status(201).json({ schedule: await service.generate({ termId: body.termId, startDate: body.startDate || null, userId: req.user.id }) });
});

// GET /api/exam-schedules/:id
export const getSchedule = handle(async (req, res) => {
  res.json({ schedule: await service.detail(req.params.id) });
});

// GET /api/exam-schedules/:id/exams/:courseId/options
export const getExamOptions = handle(async (req, res) => {
  res.json(await service.examOptions(req.params.id, req.params.courseId));
});

// PATCH /api/exam-schedules/:id/exams/:courseId  { date }
export const moveExam = handle(async (req, res) => {
  const { date } = validate(moveSchema, req.body || {});
  res.json({ schedule: await service.moveExam(req.params.id, req.params.courseId, date) });
});

// POST /api/exam-schedules/:id/publish
export const publishSchedule = handle(async (req, res) => {
  const schedule = await service.publish(req.params.id, req.user.id);
  res.json({ schedule, message: `Exam schedule published. ${schedule.notifiedCount} student${schedule.notifiedCount === 1 ? '' : 's'} notified.` });
});

// DELETE /api/exam-schedules/:id
export const deleteSchedule = handle(async (req, res) => {
  await service.removeDraft(req.params.id);
  res.json({ message: 'Draft deleted.' });
});

// GET /api/exam-schedules/me
export const getMyExams = handle(async (req, res) => {
  res.json(await service.myExams(req.user.id));
});

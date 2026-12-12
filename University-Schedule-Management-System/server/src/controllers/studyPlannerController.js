import * as planner from '../services/studyPlannerService.js';

const me = (req) => req.user?.id || req.user?._id;
// "with" comes as a comma-separated list of user ids in query strings, or as an array in JSON bodies.
const idList = (value) => (Array.isArray(value) ? value : String(value || '').split(','))
  .map((v) => String(v).trim()).filter(Boolean);

const handle = (work) => async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await work(req));
  } catch (err) {
    if (err instanceof planner.PlannerError) return res.status(err.status).json({ message: err.message });
    next(err);
  }
};

// GET /api/study-planner/overview
export const getOverview = handle((req) => planner.overview(me(req)));

// GET /api/study-planner/classmates?course=<courseId>&q=<name or ID>
export const getClassmates = handle(async (req) => ({ classmates: await planner.classmates(me(req), req.query.course, req.query.q) }));

// GET /api/study-planner/availability?with=<id,id>&when=week|today|now
export const getAvailability = handle((req) => planner.availability(me(req), {
  withIds: idList(req.query.with),
  when: ['week', 'today', 'now'].includes(req.query.when) ? req.query.when : 'week',
  excludeId: req.query.exclude || null
}));

// GET /api/study-planner/rooms?date=YYYY-MM-DD&start=HH:MM&with=<id,id>
export const getRooms = handle((req) => planner.freeRooms(me(req), {
  date: String(req.query.date || ''),
  start: String(req.query.start || ''),
  withIds: idList(req.query.with),
  excludeId: req.query.exclude || null
}));

// GET /api/study-planner/sessions
export const getSessions = handle((req) => planner.mySessions(me(req)));

// POST /api/study-planner/sessions { course, with: [ids], date, start, room }
export const createSession = handle((req) => planner.book(me(req), {
  courseId: req.body?.course || null,
  withIds: idList(req.body?.with),
  date: String(req.body?.date || ''),
  start: String(req.body?.start || ''),
  room: String(req.body?.room || '')
}));

export const acceptSession = handle((req) => planner.accept(me(req), req.params.id));
export const declineSession = handle((req) => planner.decline(me(req), req.params.id));
export const cancelSession = handle((req) => planner.cancel(me(req), req.params.id));
export const rebookSession = handle((req) => planner.rebook(me(req), req.params.id));

// PATCH /api/study-planner/sessions/:id { date, start, room }: the organizer moves the session.
export const rescheduleSession = handle((req) => planner.reschedule(me(req), req.params.id, {
  date: String(req.body?.date || ''),
  start: String(req.body?.start || ''),
  room: String(req.body?.room || '')
}));

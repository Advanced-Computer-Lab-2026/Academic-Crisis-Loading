import mongoose from 'mongoose';

// Coordinator side of exit-exam requests (the Advisor creates them):
//   GET /?q=&status=          list, search and filter the requests
//   GET /:id                  one request, with hints for the decision
//   PATCH /:id/decision       req 109: approve or reject, with a response note
//
// An exit-exam request asks for a FAILED course to be represented by an exit exam in the student's
// graduation plan instead of being placed in a term.
//   Approve: the course may be represented by an exit exam in the graduation plan.
//   Reject:  the Advisor must place the course in a valid term before submitting the plan.
// Deciding writes ONLY to the request itself. The graduation plan is not touched: when a plan is
// submitted it simply looks for an APPROVED exit-exam request for the course.
//
// The requests are created by the Advisor feature, so this file works on that collection directly
// instead of registering a model. Change COLLECTION if yours is named differently.
//
// ONE DATABASE: requests and users are read from DEFAULT_DB (or the env var EXIT_EXAM_DB). The app
// connects to University_Scheduling_System, so requests saved by the app land THERE.
//
// Fields read from each document:
//   student, advisor (user ids), course{code,name,creditHours}, reason (the Advisor's explanation),
//   status ('pending'|'approved'|'rejected'), submittedAt, decidedBy, decidedAt, decisionNote.
//   studentInfo{studentId,name,email} / advisorInfo{name,email} are used if present (copies).
const DEFAULT_DB = 'University_Scheduling_System';
const COLLECTION = 'exitexamrequests';
export const STATUSES = ['pending', 'approved', 'rejected'];
const MAX_NOTE_LENGTH = 1000;

const ObjectId = mongoose.Types.ObjectId;
const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');

// Read lazily so values from .env are already loaded.
export function getDb() {
  const client = mongoose.connection.getClient?.() ?? mongoose.connection.client;
  return client.db(process.env.EXIT_EXAM_DB || DEFAULT_DB);
}

// "csen401", "CSEN 401" and "csen  401" should all find "CSEN 401".
function courseCodePattern(text) {
  const t = String(text).trim();
  const m = t.match(/^([a-z]+)\s*(\d+[a-z]?)$/i);
  return m ? new RegExp(`${escapeRegex(m[1])}\\s*${escapeRegex(m[2])}`, 'i') : contains(t);
}

function param(query, name) {
  const raw = query[name];
  if (Array.isArray(raw)) return { error: `${name} can only be given once` };
  return { value: String(raw ?? '').trim() };
}

// No database: check the query string.
export function parseQuery(query = {}) {
  const status = param(query, 'status');
  if (status.error) return status;
  const q = param(query, 'q');
  if (q.error) return q;

  const parsed = { status: null, q: q.value };
  if (status.value) {
    const v = status.value.toLowerCase();
    if (!STATUSES.includes(v)) return { error: `status must be one of ${STATUSES.join(', ')}` };
    parsed.status = v;
  }
  if (parsed.q.length > 120) return { error: 'The search text is too long' };
  return parsed;
}

const ids = (rows) => rows.map((r) => r._id);

// Student ID / GUC email / advisor name or email / course code, turned into a filter on the requests.
export async function buildMatch(db, { status, q }) {
  const match = {};
  // A request with no status written yet counts as pending.
  if (status) match.status = status === 'pending' ? { $in: ['pending', null] } : status;

  if (q) {
    const users = db.collection('users');
    const rx = contains(q);
    const [students, advisors] = await Promise.all([
      users.find({ studentId: { $exists: true }, $or: [{ studentId: rx }, { email: rx }] }, { projection: { _id: 1 } }).toArray(),
      users.find({ role: 'advisor', $or: [{ name: rx }, { fullName: rx }, { email: rx }] }, { projection: { _id: 1 } }).toArray()
    ]);
    match.$or = [
      { student: { $in: ids(students) } },
      { advisor: { $in: ids(advisors) } },
      { 'course.code': courseCodePattern(q) },
      { 'studentInfo.studentId': rx }
    ];
  }
  return match;
}

const USER_FIELDS = { name: 1, fullName: 1, email: 1, studentId: 1, major: 1, completedHours: 1, gpa: 1, academicStanding: 1 };

export async function loadUsers(db, idList) {
  const unique = [...new Map(idList.filter(Boolean).map((id) => [String(id), id])).values()];
  const map = new Map();
  if (!unique.length) return map;
  for (const u of await db.collection('users').find({ _id: { $in: unique } }, { projection: USER_FIELDS }).toArray()) map.set(String(u._id), u);
  return map;
}

const person = (live, copy, id) => ({
  id: live?._id ? String(live._id) : id ? String(id) : null,
  name: live?.fullName || live?.name || copy?.name || null,
  email: live?.email ?? copy?.email ?? null
});

export function shapeRequest(doc, users) {
  const live = users.get(String(doc.student));
  const copy = doc.studentInfo || {};
  const status = doc.status ?? 'pending';
  const decided = status !== 'pending';
  return {
    id: String(doc._id),
    status,
    submittedAt: doc.submittedAt ?? null,
    student: { ...person(live, copy, doc.student), studentId: live?.studentId ?? copy.studentId ?? null },
    advisor: person(users.get(String(doc.advisor)), doc.advisorInfo, doc.advisor),
    course: { code: doc.course?.code ?? null, name: doc.course?.name ?? null, creditHours: doc.course?.creditHours ?? null },
    decision: decided
      ? { decidedAt: doc.decidedAt ?? null, decidedBy: person(users.get(String(doc.decidedBy)), null, doc.decidedBy), note: doc.decisionNote ?? null }
      : null
  };
}

// ---- list / search / filter ------------------------------------------------------------------
export async function runList(db, query) {
  const parsed = parseQuery(query);
  if (parsed.error) return { status: 400, error: parsed.error };

  const match = await buildMatch(db, parsed);
  const docs = await db.collection(COLLECTION).find(match).sort({ submittedAt: -1, _id: -1 }).toArray();
  const users = await loadUsers(db, docs.flatMap((d) => [d.student, d.advisor, d.decidedBy]));
  const body = { total: docs.length, requests: docs.map((d) => shapeRequest(d, users)), statuses: STATUSES };
  if (!docs.length) {
    body.message = parsed.status || parsed.q ? 'No exit-exam requests match your search and filters.' : 'There are no exit-exam requests yet.';
  }
  return { body };
}

// ---- details, with hints --------------------------------------------------------------------
// Hints only: they help the Coordinator decide and never block a decision.
export async function runDetails(db, id) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid request id' };
  const doc = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });
  if (!doc) return { status: 404, error: 'Exit-exam request not found' };

  const users = await loadUsers(db, [doc.student, doc.advisor, doc.decidedBy]);
  const live = users.get(String(doc.student)) || {};
  const history = await db.collection('users').findOne({ _id: doc.student }, { projection: { completedCourses: 1 } });
  const failed = Array.isArray(history?.completedCourses)
    ? history.completedCourses.filter((c) => c.grade === 'F').map((c) => c.code)
    : null;
  const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
  const code = doc.course?.code;

  const base = shapeRequest(doc, users);
  return {
    body: {
      ...base,
      student: {
        ...base.student,
        major: live.major ?? null,
        completedHours: live.completedHours ?? null,
        gpa: live.gpa ?? null,
        academicStanding: live.academicStanding ?? null
      },
      reason: doc.reason ?? null,
      check: {
        failedCourses: failed,
        courseIsFailed: failed ? failed.some((c) => norm(c) === norm(code)) : null
      }
    }
  };
}

// ---- req 109: approve or reject ------------------------------------------------------------
// Only a pending request can be decided, and only once. A note is required to reject (it tells the
// Advisor why the course must go in a term) and is optional when approving.
export async function runDecision(db, id, body, coordinatorRef) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid request id' };

  const decision = String(body?.decision ?? '').trim().toLowerCase();
  if (!['approved', 'rejected'].includes(decision)) return { status: 400, error: 'decision must be approved or rejected' };

  const rawNote = body?.note;
  if (rawNote !== undefined && rawNote !== null && typeof rawNote !== 'string') return { status: 400, error: 'note must be text' };
  const note = (rawNote ?? '').trim();
  if (note.length > MAX_NOTE_LENGTH) return { status: 400, error: `note can be at most ${MAX_NOTE_LENGTH} characters` };
  if (decision === 'rejected' && !note) return { status: 400, error: 'A response note is required when rejecting a request' };

  if (!HEX24.test(String(coordinatorRef ?? ''))) return { status: 401, error: 'The Coordinator could not be identified' };

  const requests = db.collection(COLLECTION);
  const doc = await requests.findOne({ _id: new ObjectId(id) });
  if (!doc) return { status: 404, error: 'Exit-exam request not found' };
  const current = doc.status ?? 'pending';
  if (current !== 'pending') return { status: 409, error: `This request was already ${current}. A decided request cannot be changed.` };

  const now = new Date();
  // Only a request that is still pending can be decided, even if two coordinators click at once.
  const result = await requests.updateOne(
    { _id: doc._id, status: { $in: ['pending', null] } },
    { $set: { status: decision, decidedBy: new ObjectId(String(coordinatorRef)), decidedAt: now, decisionNote: note || null, updatedAt: now } }
  );
  if (result.matchedCount === 0) return { status: 409, error: 'This request was just decided by someone else.' };

  const updated = await runDetails(db, id);
  updated.body.message =
    decision === 'approved'
      ? 'Exit-exam request approved. The course can now be represented by an exit exam in the student’s graduation plan.'
      : 'Exit-exam request rejected. The advisor must place the course in a valid term before submitting the plan.';
  return updated;
}

// ---- express handlers -----------------------------------------------------------------------
const send = (res, result) => (result.error ? res.status(result.status).json({ message: result.error }) : res.json(result.body));

// GET /api/coordinator/exit-exam-requests?q=&status=
export async function listExitExamRequests(req, res, next) {
  try {
    send(res, await runList(getDb(), req.query));
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/exit-exam-requests/:id
export async function getExitExamRequest(req, res, next) {
  try {
    send(res, await runDetails(getDb(), req.params.id));
  } catch (err) {
    next(err);
  }
}

// PATCH /api/coordinator/exit-exam-requests/:id/decision
export async function decideExitExamRequest(req, res, next) {
  try {
    send(res, await runDecision(getDb(), req.params.id, req.body, req.user?.id ?? req.user?._id));
  } catch (err) {
    next(err);
  }
}
import mongoose from 'mongoose';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import { User } from '../models/User.js';

export const STATUSES = ExitExamRequest.schema.path('status').enumValues;
const MAX_NOTE_LENGTH = 1000;

const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();

// "csen401", "CSEN 401" and "csen  401" all find "CSEN 401".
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

// Student ID / GUC email / advisor name or email / course code, turned into a filter on the requests.
async function buildMatch({ status, q }) {
  const match = {};
  if (status) match.status = status === 'pending' ? { $in: ['pending', null] } : status;

  if (q) {
    const rx = contains(q);
    const [students, advisors] = await Promise.all([
      User.find({ $or: [{ studentId: rx }, { email: rx }] }).select('_id').lean(),
      User.find({ role: 'advisor', $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean()
    ]);
    match.$or = [
      { student: { $in: students.map((u) => u._id) } },
      { advisor: { $in: advisors.map((u) => u._id) } },
      { 'course.code': courseCodePattern(q) }
    ];
  }
  return match;
}

// Users for display (the student, the advisor and whoever made the decision), keyed by id.
async function loadUsers(idList) {
  const unique = [...new Map(idList.filter(Boolean).map((id) => [String(id), id])).values()];
  const map = new Map();
  if (!unique.length) return map;
  const rows = await User.find({ _id: { $in: unique } })
    .select('name fullName email studentId major completedHours gpa academicStanding')
    .lean();
  rows.forEach((u) => map.set(String(u._id), u));
  return map;
}

const person = (user, id) => ({
  id: user?._id ? String(user._id) : id ? String(id) : null,
  name: user?.fullName || user?.name || null,
  email: user?.email ?? null
});

function shapeRequest(doc, users) {
  const student = users.get(String(doc.student));
  const status = doc.status ?? 'pending';
  return {
    id: String(doc._id),
    status,
    submittedAt: doc.submittedAt ?? null,
    student: { ...person(student, doc.student), studentId: student?.studentId ?? null },
    advisor: person(users.get(String(doc.advisor)), doc.advisor),
    course: { code: doc.course?.code ?? null, name: doc.course?.name ?? null, creditHours: doc.course?.creditHours ?? null },
    decision:
      status !== 'pending'
        ? { decidedAt: doc.decidedAt ?? null, decidedBy: person(users.get(String(doc.decidedBy)), doc.decidedBy), note: doc.decisionNote ?? null }
        : null
  };
}

// ---- list / search / filter --------------------------------------------------------------
export async function runList(query) {
  const parsed = parseQuery(query);
  if (parsed.error) return { status: 400, error: parsed.error };

  const docs = await ExitExamRequest.find(await buildMatch(parsed)).sort({ submittedAt: -1, _id: -1 }).lean();
  const users = await loadUsers(docs.flatMap((d) => [d.student, d.advisor, d.decidedBy]));
  const body = { total: docs.length, requests: docs.map((d) => shapeRequest(d, users)), statuses: STATUSES };
  if (!docs.length) {
    body.message = parsed.status || parsed.q ? 'No exit-exam requests match your search and filters.' : 'There are no exit-exam requests yet.';
  }
  return { body };
}

// ---- details, with a hint (it helps the Coordinator and never blocks a decision) ----------
export async function runDetails(id) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid request id' };
  const doc = await ExitExamRequest.findById(id).lean();
  if (!doc) return { status: 404, error: 'Exit-exam request not found' };

  const users = await loadUsers([doc.student, doc.advisor, doc.decidedBy]);
  const student = users.get(String(doc.student)) || {};
  const history = await User.findById(doc.student).select('completedCourses').lean();
  const failed = Array.isArray(history?.completedCourses)
    ? history.completedCourses.filter((c) => c.grade === 'F').map((c) => c.code ?? c.courseCode)
    : null;

  const base = shapeRequest(doc, users);
  return {
    body: {
      ...base,
      student: {
        ...base.student,
        major: student.major ?? null,
        completedHours: student.completedHours ?? null,
        gpa: student.gpa ?? null,
        academicStanding: student.academicStanding ?? null
      },
      reason: doc.reason ?? null,
      placementEvidence: doc.placementEvidence ?? null,
      check: {
        failedCourses: failed,
        courseIsFailed: failed ? failed.some((c) => norm(c) === norm(doc.course?.code)) : null
      }
    }
  };
}

// ---- req 109: approve or reject ----------------------------------------------------------
export async function runDecision(id, body, coordinatorRef) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid request id' };

  const decision = String(body?.decision ?? '').trim().toLowerCase();
  if (!['approved', 'rejected'].includes(decision)) return { status: 400, error: 'decision must be approved or rejected' };

  const rawNote = body?.note;
  if (rawNote !== undefined && rawNote !== null && typeof rawNote !== 'string') return { status: 400, error: 'note must be text' };
  const note = (rawNote ?? '').trim();
  if (note.length > MAX_NOTE_LENGTH) return { status: 400, error: `note can be at most ${MAX_NOTE_LENGTH} characters` };
  if (decision === 'rejected' && !note) return { status: 400, error: 'A response note is required when rejecting a request' };

  if (!HEX24.test(String(coordinatorRef ?? ''))) return { status: 401, error: 'The Coordinator could not be identified' };

  const doc = await ExitExamRequest.findById(id).lean();
  if (!doc) return { status: 404, error: 'Exit-exam request not found' };
  const current = doc.status ?? 'pending';
  if (current !== 'pending') return { status: 409, error: `This request was already ${current}. A decided request cannot be changed.` };

  const now = new Date();
  // Only a request that is still pending can be decided, even if two coordinators click at once.
  const result = await ExitExamRequest.updateOne(
    { _id: doc._id, status: { $in: ['pending', null] } },
    { $set: { status: decision, decidedBy: coordinatorRef, decidedAt: now, decisionNote: note || null } }
  );
  if (result.matchedCount === 0) return { status: 409, error: 'This request was just decided by someone else.' };

  await notifyAdvisingStudent(doc.student, {
    type: NT.EXIT_EXAM_DECISION,
    title: decision === 'approved' ? 'Exit-exam request approved' : 'Exit-exam request rejected',
    message: `Your exit-exam request for ${doc.course?.code || 'the course'} was ${decision}.${note ? ` Note: ${note}` : ''}`
  });

  const updated = await runDetails(id);
  updated.body.message =
    decision === 'approved'
      ? 'Exit-exam request approved. The course can now be represented by an exit exam in the student’s graduation plan.'
      : 'Exit-exam request rejected. The advisor must place the course in a valid term before submitting the plan.';
  return updated;
}

// ---- express handlers --------------------------------------------------------------------
const send = (res, result) => (result.error ? res.status(result.status).json({ message: result.error }) : res.json(result.body));

export async function listExitExamRequests(req, res, next) {
  try { send(res, await runList(req.query)); } catch (err) { next(err); }
}
export async function getExitExamRequest(req, res, next) {
  try { send(res, await runDetails(req.params.id)); } catch (err) { next(err); }
}
export async function decideExitExamRequest(req, res, next) {
  try { send(res, await runDecision(req.params.id, req.body, req.user?.id ?? req.user?._id)); } catch (err) { next(err); }
}
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import { User } from '../models/User.js';

export const STATUSES = MandatoryCourseRemovalRequest.schema.path('status').enumValues;

const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');

// "csen401", "CSEN 401" and "csen  401" should all find "CSEN 401".
function courseCodePattern(text) {
  const t = String(text).trim();
  const m = t.match(/^([a-z]+)\s*(\d+[a-z]?)$/i);
  return m ? new RegExp(`${escapeRegex(m[1])}\\s*${escapeRegex(m[2])}`, 'i') : contains(t);
}

// "2026-10-31" is a whole day (UTC); as the END of a range it includes that entire day.
function parseDate(value, name, isEnd) {
  const text = String(value).trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const date = new Date(dateOnly ? `${text}T00:00:00.000Z` : text);
  if (Number.isNaN(date.getTime())) return { error: `${name} must be a date like 2026-10-31` };
  if (dateOnly && isEnd) {
    date.setUTCDate(date.getUTCDate() + 1);
    return { date, exclusive: true };
  }
  return { date, exclusive: false };
}

// Req 65 + 66 + 67: search (q) and filters by status, advisor and submission date. All combine with AND.
export function buildFilter(query = {}) {
  const match = {};
  let advisorText = '';

  const status = String(query.status ?? '').trim().toLowerCase();
  if (status) {
    if (!STATUSES.includes(status)) return { error: `status must be one of ${STATUSES.join(', ')}` };
    match.status = status;
  }

  const advisor = String(query.advisor ?? '').trim();
  if (advisor) {
    if (HEX24.test(advisor)) match.advisor = advisor;
    else advisorText = advisor;
  }

  const range = {};
  let from = null;
  let to = null;
  if (String(query.submittedFrom ?? '').trim()) {
    from = parseDate(query.submittedFrom, 'submittedFrom', false);
    if (from.error) return { error: from.error };
    range.$gte = from.date;
  }
  if (String(query.submittedTo ?? '').trim()) {
    to = parseDate(query.submittedTo, 'submittedTo', true);
    if (to.error) return { error: to.error };
    range[to.exclusive ? '$lt' : '$lte'] = to.date;
  }
  if (from && to && (to.exclusive ? from.date >= to.date : from.date > to.date)) {
    return { error: 'submittedFrom must be on or before submittedTo' };
  }
  if (Object.keys(range).length) match.submittedAt = range;

  return { match, advisorText, searchText: String(query.q ?? '').trim() };
}

// Req 66: one box that matches a student ID, a course code, an advisor's name, or a GUC email.
async function buildMatch({ match, advisorText, searchText }) {
  const full = { ...match };
  const and = [];

  if (advisorText) {
    const rx = contains(advisorText);
    const advisors = await User.find({ $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean();
    and.push({ advisor: { $in: advisors.map((u) => u._id) } });
  }
  if (searchText) {
    const rx = contains(searchText);
    const [students, advisors] = await Promise.all([
      User.find({ $or: [{ studentId: rx }, { email: rx }] }).select('_id').lean(),
      User.find({ $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean()
    ]);
    and.push({
      $or: [
        { student: { $in: students.map((u) => u._id) } },
        { advisor: { $in: advisors.map((u) => u._id) } },
        { 'course.code': courseCodePattern(searchText) }
      ]
    });
  }
  if (and.length) full.$and = and;
  return full;
}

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

export function shapeRequest(doc, users) {
  const student = users.get(String(doc.student));
  return {
    id: String(doc._id),
    status: doc.status,
    submittedAt: doc.submittedAt ?? null,
    reasonType: doc.reasonType ?? null,
    student: { ...person(student, doc.student), studentId: student?.studentId ?? null },
    advisor: person(users.get(String(doc.advisor)), doc.advisor),
    course: {
      code: doc.course?.code ?? null,
      name: doc.course?.name ?? null,
      creditHours: doc.course?.creditHours ?? null,
      status: doc.courseStatus ?? null // failed | unattended
    }
  };
}

// Req 68: everything the Coordinator needs to open one request.
export function shapeDetails(doc, users) {
  const base = shapeRequest(doc, users);
  const s = users.get(String(doc.student)) || {};
  const decider = users.get(String(doc.decidedBy));
  return {
    ...base,
    reason: doc.reason ?? null,
    student: {
      ...base.student,
      major: s.major ?? null,
      completedHours: s.completedHours ?? null,
      gpa: s.gpa ?? null,
      academicStanding: s.academicStanding ?? null
    },
    decision:
      doc.decidedAt || doc.decisionNote || doc.decidedBy
        ? { decidedAt: doc.decidedAt ?? null, decidedBy: person(decider, doc.decidedBy), note: doc.decisionNote ?? null }
        : null,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one request, for the advisor dropdown.
async function advisorOptions() {
  const ids = await MandatoryCourseRemovalRequest.distinct('advisor');
  const users = await loadUsers(ids);
  return [...users.values()]
    .map((u) => ({ id: String(u._id), name: u.fullName || u.name || u.email, email: u.email ?? null }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// GET /api/coordinator/mandatory-course-removal-requests?q=&status=&advisor=&submittedFrom=&submittedTo=
export async function listRemovalRequests(req, res, next) {
  try {
    const filter = buildFilter(req.query);
    if (filter.error) return res.status(400).json({ message: filter.error });

    const docs = await MandatoryCourseRemovalRequest.find(await buildMatch(filter)).sort({ submittedAt: -1, _id: -1 }).lean();
    const users = await loadUsers(docs.flatMap((d) => [d.student, d.advisor]));
    const body = { total: docs.length, requests: docs.map((d) => shapeRequest(d, users)), advisors: await advisorOptions() };
    if (!docs.length) body.message = 'No mandatory-course removal requests match your search and filters.';
    res.json(body);
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/mandatory-course-removal-requests/:id
export async function getRemovalRequest(req, res, next) {
  try {
    if (!HEX24.test(req.params.id)) return res.status(400).json({ message: 'Invalid request id' });

    const doc = await MandatoryCourseRemovalRequest.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ message: 'Removal request not found' });
    const users = await loadUsers([doc.student, doc.advisor, doc.decidedBy]);
    res.json(shapeDetails(doc, users));
  } catch (err) {
    next(err);
  }
}
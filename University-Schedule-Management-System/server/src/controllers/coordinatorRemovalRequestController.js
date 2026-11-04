import mongoose from 'mongoose';

// Coordinator side of mandatory-course removal requests (req 65-68), all on ONE endpoint:
//   GET /?q=&status=&advisor=&submittedFrom=&submittedTo=   list + search + filter (65, 66, 67)
//   GET /:id                                                 open one request (68)
// READ-ONLY: the requests are
// created by the Advisor feature (req 60), so this file reads that collection directly instead of
// registering a second model. Change the name if the collection is called something else.
const COLLECTION = 'mandatorycourseremovalrequests';

export const STATUSES = ['pending', 'approved', 'rejected'];

const ObjectId = mongoose.Types.ObjectId;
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

// Req 65 + 66 + 67: list, optionally searched (q) and filtered by Advisor, status and submission date.
// Search and filters combine: a request must match all of them.
export function buildFilter(query = {}) {
  const match = {};
  let advisorText = '';

  const status = String(query.status ?? '').trim().toLowerCase();
  if (status) {
    if (!STATUSES.includes(status)) return { error: `status must be one of ${STATUSES.join(', ')}` };
    match.status = status;
  }

  // The advisor can be given as an id, or as part of a name or GUC email.
  const advisor = String(query.advisor ?? '').trim();
  if (advisor) {
    if (HEX24.test(advisor)) match.advisor = new ObjectId(advisor);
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
  if (from && to) {
    const tooLate = to.exclusive ? from.date >= to.date : from.date > to.date;
    if (tooLate) return { error: 'submittedFrom must be on or before submittedTo' };
  }
  if (Object.keys(range).length) match.submittedAt = range;

  const q = String(query.q ?? '').trim();
  return { match, advisorText, searchOr: q ? searchConditions(q) : null };
}

// Req 66: one box that matches a student ID, a course code, an advisor's name, or a GUC email
// (the student's or the advisor's).
function searchConditions(q) {
  const rx = contains(q);
  return [
    { 'studentDoc.studentId': rx },
    { 'studentDoc.email': rx },
    { 'advisorDoc.name': rx },
    { 'advisorDoc.fullName': rx },
    { 'advisorDoc.email': rx },
    { 'course.code': courseCodePattern(q) }
  ];
}

const lookups = [
  { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'studentDoc' } },
  { $lookup: { from: 'users', localField: 'advisor', foreignField: '_id', as: 'advisorDoc' } },
  { $lookup: { from: 'users', localField: 'decidedBy', foreignField: '_id', as: 'deciderDoc' } },
  {
    $addFields: {
      studentDoc: { $arrayElemAt: ['$studentDoc', 0] },
      advisorDoc: { $arrayElemAt: ['$advisorDoc', 0] },
      deciderDoc: { $arrayElemAt: ['$deciderDoc', 0] }
    }
  }
];

export function buildPipeline({ match = {}, advisorText = '', searchOr = null }) {
  const stages = [{ $match: match }, ...lookups];
  if (advisorText) {
    const rx = contains(advisorText);
    stages.push({ $match: { $or: [{ 'advisorDoc.name': rx }, { 'advisorDoc.fullName': rx }, { 'advisorDoc.email': rx }] } });
  }
  if (searchOr) stages.push({ $match: { $or: searchOr } });
  stages.push({ $sort: { submittedAt: -1, _id: -1 } });
  return stages;
}

const person = (user, id) => ({
  id: user?._id ? String(user._id) : id ? String(id) : null,
  name: user?.fullName || user?.name || null,
  email: user?.email ?? null
});

export function shapeRequest(doc) {
  return {
    id: String(doc._id),
    status: doc.status,
    submittedAt: doc.submittedAt ?? null,
    reasonType: doc.reasonType ?? null,
    student: { ...person(doc.studentDoc, doc.student), studentId: doc.studentDoc?.studentId ?? null },
    advisor: person(doc.advisorDoc, doc.advisor),
    course: {
      code: doc.course?.code ?? null,
      name: doc.course?.name ?? null,
      creditHours: doc.course?.creditHours ?? null,
      status: doc.courseStatus ?? null // failed | unattended
    }
  };
}

// Req 68: everything the Coordinator needs to open one request.
export function shapeDetails(doc) {
  const s = doc.studentDoc || {};
  return {
    ...shapeRequest(doc),
    reason: doc.reason ?? null, // the explanation the Advisor wrote
    student: {
      ...shapeRequest(doc).student,
      major: s.major ?? null,
      completedHours: s.completedHours ?? null,
      gpa: s.gpa ?? null,
      academicStanding: s.academicStanding ?? null
    },
    decision: doc.decidedAt || doc.decisionNote || doc.deciderDoc
      ? {
          decidedAt: doc.decidedAt ?? null,
          decidedBy: person(doc.deciderDoc, doc.decidedBy),
          note: doc.decisionNote ?? null
        }
      : null,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one request, for the advisor filter dropdown.
async function advisorOptions(db) {
  const rows = await db
    .collection(COLLECTION)
    .aggregate([
      { $group: { _id: '$advisor' } },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $addFields: { user: { $arrayElemAt: ['$user', 0] } } }
    ])
    .toArray();
  return rows
    .filter((r) => r.user)
    .map((r) => ({ id: String(r._id), name: r.user.fullName || r.user.name || r.user.email, email: r.user.email ?? null }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// GET /api/coordinator/mandatory-course-removal-requests?q=&status=&advisor=&submittedFrom=&submittedTo=
export async function listRemovalRequests(req, res, next) {
  try {
    const filter = buildFilter(req.query);
    if (filter.error) return res.status(400).json({ message: filter.error });

    const db = mongoose.connection.db;
    const docs = await db.collection(COLLECTION).aggregate(buildPipeline(filter)).toArray();
    const body = { total: docs.length, requests: docs.map(shapeRequest), advisors: await advisorOptions(db) };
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

    const db = mongoose.connection.db;
    const [doc] = await db
      .collection(COLLECTION)
      .aggregate(buildPipeline({ match: { _id: new ObjectId(req.params.id) } }))
      .toArray();
    if (!doc) return res.status(404).json({ message: 'Removal request not found' });
    res.json(shapeDetails(doc));
  } catch (err) {
    next(err);
  }
}
import mongoose from 'mongoose';

// The graduation plans are created by another part of the system. This file only READS them, so it
// uses the collection directly instead of registering a second model.
// Change the name if your graduation-plan collection is called something else.
const PLANS_COLLECTION = 'graduationplans';

// Draft plans are private: only the Advisor who created a draft can see it, so the coordinator
// never gets drafts, whatever the filters say.
export const VIEWABLE_STATUSES = ['submitted', 'approved', 'rejected'];

const ObjectId = mongoose.Types.ObjectId;
const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');

// "2026-10-31" or a full ISO date. A date without a time is a whole day (UTC), so as the END of a
// range it includes that entire day.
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

// Requirement 111: filter by status, advisor and submission date.
// Returns { match, advisorText } or { error }.
export function buildListFilter(query = {}) {
  const match = { status: { $in: VIEWABLE_STATUSES } };
  let advisorText = '';

  const status = String(query.status ?? '').trim().toLowerCase();
  if (status) {
    if (status === 'draft') {
      return { error: 'Draft graduation plans are private to the Advisor who created them, so they are not listed.' };
    }
    if (!VIEWABLE_STATUSES.includes(status)) {
      return { error: `status must be one of ${VIEWABLE_STATUSES.join(', ')}` };
    }
    match.status = status;
  }

  // The advisor can be given as an id, or as part of a name or GUC email.
  const advisor = String(query.advisor ?? '').trim();
  if (advisor) {
    if (HEX24.test(advisor)) match.advisor = new ObjectId(advisor);
    else advisorText = advisor;
  }

  const range = {};
  if (String(query.submittedFrom ?? '').trim()) {
    const from = parseDate(query.submittedFrom, 'submittedFrom', false);
    if (from.error) return { error: from.error };
    range.$gte = from.date;
  }
  if (String(query.submittedTo ?? '').trim()) {
    const to = parseDate(query.submittedTo, 'submittedTo', true);
    if (to.error) return { error: to.error };
    range[to.exclusive ? '$lt' : '$lte'] = to.date;
  }
  if (range.$gte && (range.$lt || range.$lte) && range.$gte >= (range.$lt || range.$lte) && !range.$lte) {
    return { error: 'submittedFrom must be before submittedTo' };
  }
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    return { error: 'submittedFrom must be before submittedTo' };
  }
  if (Object.keys(range).length) match.submittedAt = range;

  return { match, advisorText };
}

// Requirement 112: one box that matches a student ID, or an advisor's name or GUC email.
// (A student's GUC email is matched too, and so are Mongo ids, so pasting one of those also works.)
export function buildSearchFilter(text) {
  const q = String(text ?? '').trim();
  if (!q) return { error: 'Enter a student ID, an advisor name or a GUC email to search.' };
  const rx = contains(q);
  const or = [
    { 'studentDoc.studentId': rx },
    { 'studentDoc.email': rx },
    { 'advisorDoc.name': rx },
    { 'advisorDoc.fullName': rx },
    { 'advisorDoc.email': rx }
  ];
  if (HEX24.test(q)) or.push({ student: new ObjectId(q) }, { advisor: new ObjectId(q) });
  return { match: { status: { $in: VIEWABLE_STATUSES } }, searchOr: or };
}

// Combined: the filters from req 111 AND the text search from req 112.
// Every part is optional; with nothing given, every viewable plan matches.
// Returns { match, advisorText, searchOr } or { error }.
export function buildCombinedFilter(query = {}) {
  const filter = buildListFilter(query);
  if (filter.error) return filter;

  const q = String(query.q ?? '').trim();
  if (q) {
    const search = buildSearchFilter(q);
    if (search.error) return search;
    filter.searchOr = search.searchOr;
  }
  return filter;
}

export function buildPipeline({ match, advisorText = '', searchOr = null }) {
  const stages = [
    { $match: match },
    { $lookup: { from: 'users', localField: 'student', foreignField: '_id', as: 'studentDoc' } },
    { $lookup: { from: 'users', localField: 'advisor', foreignField: '_id', as: 'advisorDoc' } },
    {
      $addFields: {
        studentDoc: { $arrayElemAt: ['$studentDoc', 0] },
        advisorDoc: { $arrayElemAt: ['$advisorDoc', 0] }
      }
    }
  ];
  if (advisorText) {
    const rx = contains(advisorText);
    stages.push({ $match: { $or: [{ 'advisorDoc.name': rx }, { 'advisorDoc.fullName': rx }, { 'advisorDoc.email': rx }] } });
  }
  if (searchOr) stages.push({ $match: { $or: searchOr } });
  stages.push({ $sort: { submittedAt: -1, createdAt: -1 } });
  return stages;
}

const person = (user, id) => ({
  id: user?._id ? String(user._id) : id ? String(id) : null,
  name: user?.fullName || user?.name || null,
  email: user?.email ?? null
});

export function shapePlan(doc) {
  const terms = (doc.terms || []).map((t) => {
    const courses = (t.courses || []).map((c) => ({ code: c.code, name: c.name, creditHours: c.creditHours }));
    return {
      season: t.season,
      academicYear: t.academicYear,
      totalCreditHours: t.totalCreditHours ?? courses.reduce((sum, c) => sum + (c.creditHours || 0), 0),
      courses
    };
  });
  return {
    id: String(doc._id),
    status: doc.status,
    submittedAt: doc.submittedAt ?? null,
    student: { ...person(doc.studentDoc, doc.student), studentId: doc.studentDoc?.studentId ?? null },
    advisor: person(doc.advisorDoc, doc.advisor),
    totalCreditHours: terms.reduce((sum, t) => sum + (t.totalCreditHours || 0), 0),
    termsCount: terms.length,
    coursesCount: terms.reduce((sum, t) => sum + t.courses.length, 0),
    terms,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one viewable plan, for the advisor filter dropdown.
async function advisorOptions(db) {
  const rows = await db
    .collection(PLANS_COLLECTION)
    .aggregate([
      { $match: { status: { $in: VIEWABLE_STATUSES } } },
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

// GET /api/coordinator/graduation-plans?q=&status=&advisor=&submittedFrom=&submittedTo=
// Search (req 112) and filters (req 111) in one request. All parts are optional and combined with AND.
export async function listSubmittedPlans(req, res, next) {
  try {
    const filter = buildCombinedFilter(req.query);
    if (filter.error) return res.status(400).json({ message: filter.error });

    const db = mongoose.connection.db;
    const docs = await db.collection(PLANS_COLLECTION).aggregate(buildPipeline(filter)).toArray();
    const body = { total: docs.length, plans: docs.map(shapePlan), advisors: await advisorOptions(db) };
    if (!docs.length) {
      const narrowed = ['q', 'status', 'advisor', 'submittedFrom', 'submittedTo'].some((key) =>
        String(req.query[key] ?? '').trim()
      );
      body.message = narrowed
        ? 'No submitted graduation plans match your search or filters.'
        : 'No submitted graduation plans found.';
    }
    res.json(body);
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/graduation-plans/search?q=
// Kept so anything still calling the old URL keeps working. Same handler, but q is required here,
// exactly as before. You can delete this export and its route once nothing uses it.
export async function searchSubmittedPlans(req, res, next) {
  const { error } = buildSearchFilter(req.query.q);
  if (error) return res.status(400).json({ message: error });
  return listSubmittedPlans(req, res, next);
}
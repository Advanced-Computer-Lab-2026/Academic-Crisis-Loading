import mongoose from 'mongoose';

// The graduation plans are created by another part of the system, so this file works on the
// collection directly instead of registering a second model.
//   Req 111 + 112   list, filter and search the SUBMITTED plans       GET /  (and GET /search)
//   Req 113         open a plan, then accept or reject it             GET /:id  and  PATCH /:id/decision
// Change the name if your graduation-plan collection is called something else.
const PLANS_COLLECTION = 'graduationplans';
const TERMS_COLLECTION = 'terms';
const EXIT_EXAM_COLLECTION = 'exitexamrequests';

// Draft plans are private: only the Advisor who created a draft can see it, so the coordinator
// never gets drafts, whatever the filters say. There is no 'rejected' status: a plan the
// Coordinator rejects goes back to its Advisor as a private draft (req 113).
export const VIEWABLE_STATUSES = ['submitted', 'approved'];

const ObjectId = mongoose.Types.ObjectId;
const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const termKey = (t) => `${t.academicYear}|${t.season}`;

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

// ===================================== REQ 113: accept or reject =====================================
//   GET   /:id            one plan, with its exit exam and the completion check
//   PATCH /:id/decision   { decision: 'accepted' | 'rejected', note? }
//   Accept: the Coordinator confirms the student can complete the remaining graduation requirements
//           within one year. The plan becomes status 'approved' (read-only).
//   Reject: the plan goes back to its creating Advisor as a PRIVATE DRAFT (status 'draft', no
//           submission date) with the Coordinator's note, so it can be corrected and resubmitted.
// Only a plan that is 'submitted' (waiting for a decision) can be decided, and only once.
// Drafts are private: asking for one here is answered "not found", exactly like an unknown id.
// Deciding writes ONLY to the plan document. Every decision is also appended to decisionHistory.

// The completion check below is a HELP for the Coordinator. Set this to true to also BLOCK
// acceptance (422) when it does not pass.
export const REQUIRE_COMPLETION_CHECK = false;

const MAX_NOTE_LENGTH = 1000;
const NEXT_TERMS = 3; // one year = the next three terms (Winter, Spring and Summer)

// ---- the completion check ---------------------------------------------------------------------
// Acceptance confirms the student can finish within one year, so the plan must:
//   1. use only the next three terms after the one it was submitted in, and
//   2. place every remaining course of the student, except ONE failed course that is represented
//      by an exit exam whose request is APPROVED (for this student and this course).
// Returns { passed, checks:[{key,label,passed,detail}], missingCourses:[{code,name}] }.
// passed is null when it cannot be worked out (for example, no terms are stored).
export async function completionCheck(db, doc) {
  const student = doc.studentDoc || {};
  const planTerms = Array.isArray(doc.terms) ? doc.terms : [];
  const placed = new Set(planTerms.flatMap((t) => (t.courses || []).map((c) => norm(c.code))));
  const checks = [];

  // 1. within the next three terms
  const all = (await db.collection(TERMS_COLLECTION).find({}).toArray())
    .filter((t) => t.termStart)
    .sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
  const at = new Date(doc.submittedAt ?? doc.updatedAt ?? Date.now());
  let current = -1;
  all.forEach((t, i) => { if (new Date(t.termStart) <= at) current = i; });
  const allowed = current >= 0 ? all.slice(current + 1, current + 1 + NEXT_TERMS) : [];
  if (!allowed.length) {
    checks.push({ key: 'within-one-year', label: 'Within the next three terms', passed: null, detail: 'The terms needed for this check are not available' });
  } else {
    const allowedKeys = new Set(allowed.map(termKey));
    const outside = planTerms.filter((t) => !allowedKeys.has(termKey(t))).map((t) => `${t.season} ${t.academicYear}`);
    checks.push({
      key: 'within-one-year',
      label: 'Within the next three terms',
      passed: outside.length === 0,
      detail: outside.length
        ? `Not within one year of submission: ${outside.join(', ')}. Allowed: ${allowed.map((t) => `${t.season} ${t.academicYear}`).join(', ')}`
        : `All terms are among ${allowed.map((t) => `${t.season} ${t.academicYear}`).join(', ')}`
    });
  }

  // 2. the exit exam, if the plan has one
  let covered = null;
  const exit = doc.exitExam;
  if (exit?.course?.code) {
    const request = exit.request && HEX24.test(String(exit.request))
      ? await db.collection(EXIT_EXAM_COLLECTION).findOne({ _id: new ObjectId(String(exit.request)) })
      : null;
    const problems = [];
    if (!request) problems.push('its exit-exam request was not found');
    else {
      if (String(request.student) !== String(doc.student)) problems.push('the request belongs to another student');
      if (norm(request.course?.code) !== norm(exit.course.code)) problems.push('the request is for a different course');
      if ((request.status ?? 'pending') !== 'approved') problems.push(`the request is ${request.status ?? 'pending'}, not approved`);
    }
    if (placed.has(norm(exit.course.code))) problems.push('the course is also placed in a term');
    if (!problems.length) covered = norm(exit.course.code);
    checks.push({
      key: 'exit-exam',
      label: `Exit exam for ${exit.course.code}`,
      passed: problems.length === 0,
      detail: problems.length ? `Cannot count it: ${problems.join('; ')}` : 'Approved exit-exam request, and the course is not placed in a term'
    });
  }

  // 3. every remaining course is placed (or covered by the exit exam)
  const remaining = Array.isArray(student.remainingCourses) ? student.remainingCourses : null;
  if (!remaining) {
    checks.push({ key: 'all-courses-placed', label: 'Every remaining course is placed', passed: null, detail: 'The student’s remaining courses are not available' });
  } else {
    const missing = remaining.filter((c) => !placed.has(norm(c.code)) && norm(c.code) !== covered);
    const shown = missing.slice(0, 8).map((c) => c.code).join(', ');
    checks.push({
      key: 'all-courses-placed',
      label: 'Every remaining course is placed',
      passed: missing.length === 0,
      detail: missing.length
        ? `${missing.length} of ${remaining.length} remaining course${remaining.length === 1 ? '' : 's'} not placed: ${shown}${missing.length > 8 ? ', …' : ''}`
        : `All ${remaining.length} remaining courses are placed${covered ? ' (one by the exit exam)' : ''}`
    });
    return finish(checks, missing.map((c) => ({ code: c.code, name: c.name ?? c.title ?? null })));
  }
  return finish(checks, []);
}

function finish(checks, missingCourses) {
  const passed = checks.some((c) => c.passed === false) ? false : checks.some((c) => c.passed === null) ? null : true;
  return { passed, checks, missingCourses };
}

// ---- shaping ----------------------------------------------------------------------------------
async function personName(db, id) {
  if (!id) return null;
  const u = await db.collection('users').findOne({ _id: id }, { projection: { name: 1, fullName: 1, email: 1 } });
  return { id: String(id), name: u?.fullName || u?.name || null, email: u?.email ?? null };
}

async function shapeDetails(db, doc) {
  const plan = shapePlan(doc);
  const history = Array.isArray(doc.decisionHistory) ? doc.decisionHistory : [];
  const lastReturn = [...history].reverse().find((h) => h.decision === 'rejected');
  return {
    ...plan,
    exitExam: doc.exitExam?.course
      ? {
          requestId: doc.exitExam.request ? String(doc.exitExam.request) : null,
          course: { code: doc.exitExam.course.code ?? null, name: doc.exitExam.course.name ?? null, creditHours: doc.exitExam.course.creditHours ?? null }
        }
      : null,
    // shown for a plan that has been decided
    decision: doc.status === 'approved' && doc.decidedAt
      ? { decidedAt: doc.decidedAt, decidedBy: await personName(db, doc.decidedBy), note: doc.decisionNote ?? null }
      : null,
    // shown for a plan that was returned once and has been submitted again
    earlierRejection: doc.status === 'submitted' && lastReturn
      ? { decidedAt: lastReturn.decidedAt ?? null, note: lastReturn.note ?? null }
      : null,
    completionCheck: await completionCheck(db, doc)
  };
}

async function loadPlan(db, id) {
  const [doc] = await db
    .collection(PLANS_COLLECTION)
    .aggregate(buildPipeline({ match: { _id: new ObjectId(id), status: { $in: VIEWABLE_STATUSES } } }))
    .toArray();
  return doc ?? null;
}

// ---- GET /:id ---------------------------------------------------------------------------------
export async function runDetails(db, id) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid plan id' };
  const doc = await loadPlan(db, id);
  if (!doc) return { status: 404, error: 'Graduation plan not found' }; // unknown ids and private drafts look the same
  return { body: await shapeDetails(db, doc) };
}

// ---- PATCH /:id/decision ----------------------------------------------------------------------
export async function runDecision(db, id, body, coordinatorRef) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid plan id' };

  const word = String(body?.decision ?? '').trim().toLowerCase();
  const decision = word === 'accepted' || word === 'approved' ? 'accepted' : word === 'rejected' ? 'rejected' : null;
  if (!decision) return { status: 400, error: 'decision must be accepted or rejected' };

  const rawNote = body?.note;
  if (rawNote !== undefined && rawNote !== null && typeof rawNote !== 'string') return { status: 400, error: 'note must be text' };
  const note = (rawNote ?? '').trim();
  if (note.length > MAX_NOTE_LENGTH) return { status: 400, error: `note can be at most ${MAX_NOTE_LENGTH} characters` };
  if (decision === 'rejected' && !note) return { status: 400, error: 'A response note is required when rejecting a plan, so the advisor knows what to correct' };

  if (!HEX24.test(String(coordinatorRef ?? ''))) return { status: 401, error: 'The Coordinator could not be identified' };

  const plans = db.collection(PLANS_COLLECTION);
  const raw = await plans.findOne({ _id: new ObjectId(id) });
  if (!raw || !raw.status || raw.status === 'draft') return { status: 404, error: 'Graduation plan not found' };
  if (raw.status !== 'submitted') return { status: 409, error: `This plan is already ${raw.status}. Only a submitted plan can be decided.` };

  if (decision === 'accepted' && REQUIRE_COMPLETION_CHECK) {
    const doc = await loadPlan(db, id);
    const check = await completionCheck(db, doc);
    if (check.passed !== true) {
      const problems = check.checks.filter((c) => c.passed !== true).map((c) => `${c.label}: ${c.detail}`);
      return { status: 422, error: `This plan cannot be accepted. ${problems.join(' ')}`, details: { problems, completionCheck: check } };
    }
  }

  const now = new Date();
  const by = new ObjectId(String(coordinatorRef));
  const entry = { decision, note: note || null, decidedBy: by, decidedAt: now, submittedAt: raw.submittedAt ?? null };
  const set =
    decision === 'accepted'
      ? { status: 'approved', decidedBy: by, decidedAt: now, decisionNote: note || null, updatedAt: now }
      : { status: 'draft', submittedAt: null, decidedBy: by, decidedAt: now, decisionNote: note, returnedAt: now, updatedAt: now };

  // Only a plan that is still 'submitted' can be decided, even if two coordinators click at once.
  const result = await plans.updateOne({ _id: raw._id, status: 'submitted' }, { $set: set, $push: { decisionHistory: entry } });
  if (result.matchedCount === 0) return { status: 409, error: 'This plan was just decided by someone else.' };

  if (decision === 'rejected') {
    return {
      body: {
        message: 'Plan rejected and returned to the advisor as a private draft. They can correct it and submit it again.',
        returned: true,
        planId: String(raw._id)
      }
    };
  }
  const doc = await loadPlan(db, id);
  return { body: { message: 'Plan accepted. The student can complete the remaining graduation requirements within one year.', ...(await shapeDetails(db, doc)) } };
}

// ---- express handlers ---------------------------------------------------------------------------
const send = (res, result) =>
  result.error ? res.status(result.status).json({ message: result.error, ...(result.details || {}) }) : res.json(result.body);

// GET /api/coordinator/graduation-plans/:id
export async function getGraduationPlan(req, res, next) {
  try {
    send(res, await runDetails(mongoose.connection.db, req.params.id));
  } catch (err) {
    next(err);
  }
}

// PATCH /api/coordinator/graduation-plans/:id/decision
export async function decideGraduationPlan(req, res, next) {
  try {
    send(res, await runDecision(mongoose.connection.db, req.params.id, req.body, req.user?.id ?? req.user?._id));
  } catch (err) {
    next(err);
  }
}
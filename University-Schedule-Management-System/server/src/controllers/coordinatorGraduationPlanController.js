import GraduationPlan from '../models/GraduationPlan.js';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import { User } from '../models/User.js';
import { Term } from '../models/Term.js';

// Drafts are private to their advisor, so the coordinator only ever sees the other statuses.
export const VIEWABLE_STATUSES = GraduationPlan.schema.path('status').enumValues.filter((s) => s !== 'draft');
export const REQUIRE_COMPLETION_CHECK = false; // true = also BLOCK acceptance (422) when the check fails
const MAX_NOTE_LENGTH = 1000;
const NEXT_TERMS = 3; // one year = the next three terms

const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const termKey = (t) => `${t.academicYear}|${t.season}`;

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

// Req 111 (filters) + req 112 (search): every part is optional and they combine with AND.
export function buildFilter(query = {}) {
  const match = { status: { $in: VIEWABLE_STATUSES } };

  const status = String(query.status ?? '').trim().toLowerCase();
  if (status) {
    if (status === 'draft') return { error: 'Draft graduation plans are private to the Advisor who created them, so they are not listed.' };
    if (!VIEWABLE_STATUSES.includes(status)) return { error: `status must be one of ${VIEWABLE_STATUSES.join(', ')}` };
    match.status = status;
  }

  let advisorText = '';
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

export function buildSearchFilter(text) {
  const q = String(text ?? '').trim();
  if (!q) return { error: 'Enter a student ID, an advisor name or a GUC email to search.' };
  return { searchText: q };
}

// Turn the advisor text and the search text into user ids, then into a filter on the plans.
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
    const or = [{ student: { $in: students.map((u) => u._id) } }, { advisor: { $in: advisors.map((u) => u._id) } }];
    if (HEX24.test(searchText)) or.push({ student: searchText }, { advisor: searchText });
    and.push({ $or: or });
  }
  if (and.length) full.$and = and;
  return full;
}

async function loadUsers(idList) {
  const unique = [...new Map(idList.filter(Boolean).map((id) => [String(id), id])).values()];
  const map = new Map();
  if (!unique.length) return map;
  const rows = await User.find({ _id: { $in: unique } })
    .select('name fullName email studentId remainingCourses')
    .lean();
  rows.forEach((u) => map.set(String(u._id), u));
  return map;
}

const person = (user, id) => ({
  id: user?._id ? String(user._id) : id ? String(id) : null,
  name: user?.fullName || user?.name || null,
  email: user?.email ?? null
});

export function shapePlan(doc, users) {
  const student = users.get(String(doc.student));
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
    student: { ...person(student, doc.student), studentId: student?.studentId ?? null },
    advisor: person(users.get(String(doc.advisor)), doc.advisor),
    totalCreditHours: terms.reduce((sum, t) => sum + (t.totalCreditHours || 0), 0),
    termsCount: terms.length,
    coursesCount: terms.reduce((sum, t) => sum + t.courses.length, 0),
    terms,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one viewable plan, for the advisor dropdown.
async function advisorOptions() {
  const ids = await GraduationPlan.distinct('advisor', { status: { $in: VIEWABLE_STATUSES } });
  const users = await loadUsers(ids);
  return [...users.values()]
    .map((u) => ({ id: String(u._id), name: u.fullName || u.name || u.email, email: u.email ?? null }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// GET /api/coordinator/graduation-plans?q=&status=&advisor=&submittedFrom=&submittedTo=
export async function listSubmittedPlans(req, res, next) {
  try {
    const filter = buildFilter(req.query);
    if (filter.error) return res.status(400).json({ message: filter.error });

    const docs = await GraduationPlan.find(await buildMatch(filter)).sort({ submittedAt: -1, createdAt: -1 }).lean();
    const users = await loadUsers(docs.flatMap((d) => [d.student, d.advisor]));
    const body = { total: docs.length, plans: docs.map((d) => shapePlan(d, users)), advisors: await advisorOptions() };
    if (!docs.length) {
      const narrowed = ['q', 'status', 'advisor', 'submittedFrom', 'submittedTo'].some((k) => String(req.query[k] ?? '').trim());
      body.message = narrowed ? 'No submitted graduation plans match your search or filters.' : 'No submitted graduation plans found.';
    }
    res.json(body);
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/graduation-plans/search?q=   (old URL, q is required here)
export async function searchSubmittedPlans(req, res, next) {
  const { error } = buildSearchFilter(req.query.q);
  if (error) return res.status(400).json({ message: error });
  return listSubmittedPlans(req, res, next);
}

// ---- the completion check (a help for the Coordinator) -----------------------------------
// The plan must use only the next three terms after the one it was submitted in, and place every
// remaining course, except ONE failed course covered by an APPROVED exit-exam request.
export async function completionCheck(doc, student) {
  const planTerms = Array.isArray(doc.terms) ? doc.terms : [];
  const placed = new Set(planTerms.flatMap((t) => (t.courses || []).map((c) => norm(c.code))));
  const checks = [];

  // 1. within the next three terms
  const all = (await Term.find().lean()).filter((t) => t.termStart).sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
  const at = new Date(doc.submittedAt ?? doc.updatedAt ?? Date.now());
  let current = -1;
  all.forEach((t, i) => { if (new Date(t.termStart) <= at) current = i; });
  const allowed = current >= 0 ? all.slice(current + 1, current + 1 + NEXT_TERMS) : [];
  const label = (t) => `${t.season} ${t.academicYear}`;
  if (!allowed.length) {
    checks.push({ key: 'within-one-year', label: 'Within the next three terms', passed: null, detail: 'The terms needed for this check are not available' });
  } else {
    const allowedKeys = new Set(allowed.map(termKey));
    const outside = planTerms.filter((t) => !allowedKeys.has(termKey(t))).map(label);
    checks.push({
      key: 'within-one-year',
      label: 'Within the next three terms',
      passed: outside.length === 0,
      detail: outside.length
        ? `Not within one year of submission: ${outside.join(', ')}. Allowed: ${allowed.map(label).join(', ')}`
        : `All terms are among ${allowed.map(label).join(', ')}`
    });
  }

  // 2. the exit exam, if the plan has one
  let covered = null;
  const exit = doc.exitExam;
  if (exit?.course?.code) {
    const request = exit.request ? await ExitExamRequest.findById(exit.request).lean() : null;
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
  const remaining = Array.isArray(student?.remainingCourses) ? student.remainingCourses : null;
  if (!remaining) {
    checks.push({ key: 'all-courses-placed', label: 'Every remaining course is placed', passed: null, detail: 'The student’s remaining courses are not available' });
    return finish(checks, []);
  }
  const codeOf = (c) => c.code ?? c.courseCode;
  const missing = remaining.filter((c) => !placed.has(norm(codeOf(c))) && norm(codeOf(c)) !== covered);
  const shown = missing.slice(0, 8).map(codeOf).join(', ');
  checks.push({
    key: 'all-courses-placed',
    label: 'Every remaining course is placed',
    passed: missing.length === 0,
    detail: missing.length
      ? `${missing.length} of ${remaining.length} remaining course${remaining.length === 1 ? '' : 's'} not placed: ${shown}${missing.length > 8 ? ', …' : ''}`
      : `All ${remaining.length} remaining courses are placed${covered ? ' (one by the exit exam)' : ''}`
  });
  return finish(checks, missing.map((c) => ({ code: codeOf(c), name: c.name ?? c.title ?? null })));
}

function finish(checks, missingCourses) {
  const passed = checks.some((c) => c.passed === false) ? false : checks.some((c) => c.passed === null) ? null : true;
  return { passed, checks, missingCourses };
}

// ---- shaping the opened plan -------------------------------------------------------------
async function shapeDetails(doc) {
  const users = await loadUsers([doc.student, doc.advisor, doc.decidedBy]);
  const history = Array.isArray(doc.decisionHistory) ? doc.decisionHistory : [];
  const lastReturn = [...history].reverse().find((h) => h.decision === 'rejected');
  return {
    ...shapePlan(doc, users),
    exitExam: doc.exitExam?.course
      ? {
          requestId: doc.exitExam.request ? String(doc.exitExam.request) : null,
          course: { code: doc.exitExam.course.code ?? null, name: doc.exitExam.course.name ?? null, creditHours: doc.exitExam.course.creditHours ?? null }
        }
      : null,
    decision:
      doc.status === 'approved' && doc.decidedAt
        ? { decidedAt: doc.decidedAt, decidedBy: person(users.get(String(doc.decidedBy)), doc.decidedBy), note: doc.decisionNote ?? null }
        : null,
    earlierRejection:
      doc.status === 'submitted' && lastReturn ? { decidedAt: lastReturn.decidedAt ?? null, note: lastReturn.note ?? null } : null,
    completionCheck: await completionCheck(doc, users.get(String(doc.student)))
  };
}

const loadPlan = (id) => GraduationPlan.findOne({ _id: id, status: { $in: VIEWABLE_STATUSES } }).lean();

// ---- GET /:id ----------------------------------------------------------------------------
export async function runDetails(id) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid plan id' };
  const doc = await loadPlan(id);
  if (!doc) return { status: 404, error: 'Graduation plan not found' }; // unknown ids and private drafts look the same
  return { body: await shapeDetails(doc) };
}

// ---- PATCH /:id/decision (req 113) -------------------------------------------------------
export async function runDecision(id, body, coordinatorRef) {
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

  const raw = await GraduationPlan.findById(id).lean();
  if (!raw || !raw.status || raw.status === 'draft') return { status: 404, error: 'Graduation plan not found' };
  if (raw.status !== 'submitted') return { status: 409, error: `This plan is already ${raw.status}. Only a submitted plan can be decided.` };

  if (decision === 'accepted' && REQUIRE_COMPLETION_CHECK) {
    const student = await User.findById(raw.student).select('remainingCourses').lean();
    const check = await completionCheck(raw, student);
    if (check.passed !== true) {
      const problems = check.checks.filter((c) => c.passed !== true).map((c) => `${c.label}: ${c.detail}`);
      return { status: 422, error: `This plan cannot be accepted. ${problems.join(' ')}`, details: { problems, completionCheck: check } };
    }
  }

  const now = new Date();
  const entry = { decision, note: note || null, decidedBy: coordinatorRef, decidedAt: now, submittedAt: raw.submittedAt ?? null };
  const set =
    decision === 'accepted'
      ? { status: 'approved', decidedBy: coordinatorRef, decidedAt: now, decisionNote: note || null }
      : { status: 'draft', submittedAt: null, decidedBy: coordinatorRef, decidedAt: now, decisionNote: note, returnedAt: now };

  // Only a plan that is still 'submitted' can be decided, even if two coordinators click at once.
  const result = await GraduationPlan.updateOne({ _id: raw._id, status: 'submitted' }, { $set: set, $push: { decisionHistory: entry } });
  if (result.matchedCount === 0) return { status: 409, error: 'This plan was just decided by someone else.' };

  await notifyAdvisingStudent(raw.student, {
    type: NT.GRADUATION_PLAN_DECISION,
    title: decision === 'accepted' ? 'Graduation plan accepted' : 'Graduation plan returned',
    message: decision === 'accepted'
      ? `Your graduation plan was accepted. You can complete the remaining graduation requirements within one year.${note ? ` Note: ${note}` : ''}`
      : `Your graduation plan was not accepted and was returned to your advisor for correction. Note: ${note}`
  });

  if (decision === 'rejected') {
    return {
      body: {
        message: 'Plan rejected and returned to the advisor as a private draft. They can correct it and submit it again.',
        returned: true,
        planId: String(raw._id)
      }
    };
  }
  const doc = await loadPlan(id);
  return { body: { message: 'Plan accepted. The student can complete the remaining graduation requirements within one year.', ...(await shapeDetails(doc)) } };
}

// ---- express handlers --------------------------------------------------------------------
const send = (res, result) =>
  result.error ? res.status(result.status).json({ message: result.error, ...(result.details || {}) }) : res.json(result.body);

export async function getGraduationPlan(req, res, next) {
  try { send(res, await runDetails(req.params.id)); } catch (err) { next(err); }
}
export async function decideGraduationPlan(req, res, next) {
  try { send(res, await runDecision(req.params.id, req.body, req.user?.id ?? req.user?._id)); } catch (err) { next(err); }
}
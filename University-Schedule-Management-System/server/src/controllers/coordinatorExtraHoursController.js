import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import { User } from '../models/User.js';
import { allExtraHoursCoursesSettled } from '../utils/extraHoursSettlement.js';
import { buildExtraHoursRequestHistory } from '../utils/extraHoursRequestHistory.js';
import { evaluateExtraHours, extraHoursFacts, registeredHoursFor, studentsWithAcceptedPlan } from '../services/extraHoursEligibility.js';

const DECISIONS = ExtraHoursRequest.schema.path('decision').enumValues;
const SETTLEMENT_OPTIONS = ['wallet', 'next-installment'];
const SETTLEMENT_STATUSES = ExtraHoursRequest.schema.path('settlementStatus').enumValues;

const RATE_PER_HOUR_EGP = { repeated: 1000, new: 800 };
const MAX_NOTE_LENGTH = 1000;

const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');
const oneOf = (list) => list.join(', ');

function param(query, name) {
  const raw = query[name];
  if (Array.isArray(raw)) return { error: `${name} can only be given once` };
  return { value: String(raw ?? '').trim() };
}

// Req 85: "61-10007", "6110007", "61 10007" and a part such as "10007" all find student 61-10007.
function studentIdPattern(text) {
  const compact = text.replace(/\s+/g, '');
  if (!/^\d[\d-]*$/.test(compact)) return { error: 'studentId must be a student ID such as 61-10007' };
  const digits = compact.replace(/-/g, '');
  if (digits.length > 7) return { error: 'studentId must be a student ID such as 61-10007' };
  return { pattern: new RegExp(digits.split('').join('-?')) };
}

// Req 85 + 86: check the query string. Returns { match, advisorText, studentPattern } or { error }.
export function buildFilter(query = {}) {
  const match = {};
  let advisorText = '';
  let studentPattern = null;

  const decision = param(query, 'decision');
  if (decision.error) return decision;
  if (decision.value) {
    const v = decision.value.toLowerCase();
    if (!DECISIONS.includes(v)) return { error: `decision must be one of ${oneOf(DECISIONS)}` };
    match.decision = v === 'pending' ? { $in: ['pending', null] } : v;
  }

  const option = param(query, 'settlementOption');
  if (option.error) return option;
  if (option.value) {
    const v = option.value.toLowerCase();
    if (v === 'none') match.settlementOption = null;
    else if (SETTLEMENT_OPTIONS.includes(v)) match.settlementOption = v;
    else return { error: `settlementOption must be one of ${oneOf([...SETTLEMENT_OPTIONS, 'none'])}` };
  }

  const settlementStatus = param(query, 'settlementStatus');
  if (settlementStatus.error) return settlementStatus;
  if (settlementStatus.value) {
    const v = settlementStatus.value.toLowerCase();
    if (!SETTLEMENT_STATUSES.includes(v)) return { error: `settlementStatus must be one of ${oneOf(SETTLEMENT_STATUSES)}` };
    match.settlementStatus = v === 'not-applicable' ? { $in: ['not-applicable', null] } : v;
  }

  const advisor = param(query, 'advisor');
  if (advisor.error) return advisor;
  if (advisor.value) {
    if (HEX24.test(advisor.value)) match.advisor = advisor.value;
    else advisorText = advisor.value;
  }

  const id = param(query, 'studentId');
  if (id.error) return id;
  const q = param(query, 'q');
  if (q.error) return q;
  const idText = id.value || q.value;
  if (idText) {
    const parsed = studentIdPattern(idText);
    if (parsed.error) return { error: parsed.error };
    studentPattern = parsed.pattern;
  }

  return { match, advisorText, studentPattern };
}

// Turn the student ID and the advisor name/email into user ids and build the filter on the requests.
async function buildMatch({ match, advisorText, studentPattern }) {
  const full = { ...match };
  const and = [];

  if (studentPattern) {
    const students = await User.find({ studentId: studentPattern }).select('_id').lean();
    and.push({ $or: [{ student: { $in: students.map((u) => u._id) } }, { 'studentInfo.studentId': studentPattern }] });
  }
  if (advisorText) {
    const rx = contains(advisorText);
    const advisors = await User.find({ role: 'advisor', $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean();
    and.push({ $or: [{ advisor: { $in: advisors.map((u) => u._id) } }, { 'advisorInfo.name': rx }, { 'advisorInfo.email': rx }] });
  }
  if (and.length) full.$and = and;
  return full;
}

// Users for display (the student, the advisor and whoever made the decision), keyed by id.
async function loadUsers(idList) {
  const unique = [...new Map(idList.filter(Boolean).map((id) => [String(id), id])).values()];
  const map = new Map();
  if (!unique.length) return map;
  const rows = await User.find({ _id: { $in: unique } }).select('name fullName email studentId major gpa academicStanding currentSemester graduatingWithinOneYear').lean();
  rows.forEach((u) => map.set(String(u._id), u));
  return map;
}

const person = (live, copy, id) => ({
  id: live?._id ? String(live._id) : id ? String(id) : null,
  name: live?.fullName || live?.name || copy?.name || null,
  email: live?.email ?? copy?.email ?? null
});

// facts: the student's current facts. A pending request shows the checks its approval will make now; a decided one keeps what was recorded.
export function shapeRequest(doc, users, financeRecords = [], facts = null) {
  const live = users.get(String(doc.student)) || {};
  const copy = doc.studentInfo || {};
  const courses = doc.courses || [];
  const pending = (doc.decision ?? 'pending') === 'pending';
  const eligibility = pending && facts
    ? { ...doc.eligibility, ...evaluateExtraHours(facts, courses.reduce((sum, c) => sum + (Number(c.hours) || 0), 0), { requireFullAllowance: doc.eligibility?.source !== 'bachelor-project' }) }
    : doc.eligibility || {};
  const cost = doc.cost || {};
  const items = cost.items || [];
  const decided = doc.decision && doc.decision !== 'pending';

  return {
    id: String(doc._id),
    reason: doc.reason ?? null,
    submittedAt: doc.submittedAt ?? null,
    term: doc.term ? { academicYear: doc.term.academicYear, season: doc.term.season } : null,
    student: {
      ...person(live._id ? live : null, copy, doc.student),
      studentId: live.studentId ?? copy.studentId ?? null,
      major: live.major ?? copy.major ?? null,
      gpa: (pending ? live.gpa ?? copy.gpa : copy.gpa ?? live.gpa) ?? null,
      academicStanding: (pending ? live.academicStanding ?? copy.academicStanding : copy.academicStanding ?? live.academicStanding) ?? null,
      graduatingWithinOneYear: eligibility.graduatingWithinOneYear ?? null
    },
    advisor: person(users.get(String(doc.advisor)), doc.advisorInfo, doc.advisor),
    requestedCourses: courses.map((c) => ({ code: c.code, name: c.name ?? null, kind: c.kind ?? null, hours: c.hours })),
    requestedHours: eligibility.requestedHours ?? courses.reduce((sum, c) => sum + (Number(c.hours) || 0), 0),
    eligibility: {
      eligible: eligibility.eligible ?? null,
      standardAllowance: eligibility.standardAllowance ?? null,
      totalHoursAfter: eligibility.totalHoursAfter ?? null,
      checks: (eligibility.checks || []).map((c) => ({ key: c.key, label: c.label, passed: c.passed, detail: c.detail ?? null }))
    },
    cost: {
      currency: cost.currency ?? 'EGP',
      items: items.map((i) => ({ code: i.code, name: i.name ?? null, kind: i.kind ?? null, hours: i.hours, ratePerHour: i.ratePerHour, amount: i.amount })),
      total: cost.total ?? items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
    },
    decision: {
      status: doc.decision ?? 'pending',
      decidedAt: decided ? doc.decidedAt ?? null : null,
      decidedBy: decided ? person(users.get(String(doc.decidedBy)), null, doc.decidedBy) : null,
      note: doc.decisionNote ?? null
    },
    settlement: { ...(allExtraHoursCoursesSettled(doc, financeRecords)
      ? {
          option: financeRecords[0]?.settlementOption ?? 'next-installment',
          status: financeRecords.some((record) => record.status === 'Paid') ? 'paid' : 'deferred'
        }
      : { option: doc.settlementOption ?? null, status: doc.settlementStatus ?? 'not-applicable' }),
      statuses: buildExtraHoursRequestHistory(doc, financeRecords, users).currentStatuses
    },
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The facts of the pending requests, keyed by request id (a decided request keeps what was recorded).
async function loadFacts(docs, users) {
  const pending = docs.filter((d) => (d.decision ?? 'pending') === 'pending' && users.has(String(d.student)));
  const [plans, hours] = await Promise.all([studentsWithAcceptedPlan(pending.map((d) => d.student)), registeredHoursFor(pending)]);
  return new Map(pending.map((d, i) => [String(d._id), extraHoursFacts(users.get(String(d.student)), plans.has(String(d.student)), hours[i])]));
}

// The advisors who have at least one request, for the advisor dropdown.
async function advisorOptions() {
  const rows = await ExtraHoursRequest.aggregate([{ $group: { _id: '$advisor', copy: { $first: '$advisorInfo' } } }]);
  const users = await loadUsers(rows.map((r) => r._id));
  return rows
    .map((r) => {
      const u = users.get(String(r._id));
      return {
        id: String(r._id),
        name: u?.fullName || u?.name || r.copy?.name || u?.email || r.copy?.email || null,
        email: u?.email ?? r.copy?.email ?? null
      };
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function runList(query) {
  const filter = buildFilter(query);
  if (filter.error) return { status: 400, error: filter.error };

  const docs = await ExtraHoursRequest.find(await buildMatch(filter)).sort({ submittedAt: -1, _id: -1 }).lean();
  const users = await loadUsers(docs.flatMap((d) => [d.student, d.advisor, d.decidedBy]));
  const financeRecords = docs.length
    ? await ExtraHoursFinancialRecord.find({
      requestId: { $in: docs.map((doc) => String(doc._id)) }
    }).lean()
    : [];
  const financeByRequest = new Map();
  for (const record of financeRecords) {
    const requestRecords = financeByRequest.get(record.requestId) || [];
    requestRecords.push(record);
    financeByRequest.set(record.requestId, requestRecords);
  }
  const facts = await loadFacts(docs, users);
  const narrowed = Object.keys(filter.match).length > 0 || filter.advisorText || filter.studentPattern;

  const body = {
    total: docs.length,
    requests: docs.map((d) => shapeRequest(d, users, financeByRequest.get(String(d._id)) || [], facts.get(String(d._id)))),
    filterOptions: {
      advisors: await advisorOptions(),
      decisions: DECISIONS,
      settlementOptions: SETTLEMENT_OPTIONS,
      settlementStatuses: SETTLEMENT_STATUSES
    }
  };
  if (!docs.length) body.message = narrowed ? 'No extra-hours requests match your search and filters.' : 'There are no extra-hours requests yet.';
  return { body };
}

export async function runDetails(id) {
  if (!HEX24.test(String(id))) return { status: 400, error: 'Invalid request id' };
  const doc = await ExtraHoursRequest.findById(id).lean();
  if (!doc) return { status: 404, error: 'Extra-hours request not found' };
  const users = await loadUsers([doc.student, doc.advisor, doc.decidedBy]);
  const financeRecords = await ExtraHoursFinancialRecord.find({
    requestId: String(doc._id),
    student: doc.student
  }).lean();
  const facts = await loadFacts([doc], users);
  return { body: shapeRequest(doc, users, financeRecords, facts.get(String(doc._id))) };
}

// ───────────── REQ 87: approve or reject ─────────────
// Approving first CONFIRMS the request again: its itemized cost, and its eligibility from the student's current facts
// (the figures stored when it was submitted may be out of date; approval stores the confirmed ones).
// If anything fails the request is NOT approved and the problems are returned (422).
export function verifyForApproval(doc, facts) {
  const problems = [];
  const courses = Array.isArray(doc.courses) ? doc.courses : [];

  if (!courses.length) problems.push('The request has no courses.');
  for (const c of courses) {
    if (!Object.hasOwn(RATE_PER_HOUR_EGP, c.kind)) problems.push(`${c.code ?? 'A course'}: type must be new or repeated.`);
    if (!Number.isInteger(c.hours) || c.hours < 1) problems.push(`${c.code ?? 'A course'}: hours must be a whole number of at least 1.`);
  }

  const requested = courses.reduce((sum, c) => sum + (Number(c.hours) || 0), 0);

  const items = courses.map((c) => {
    const ratePerHour = RATE_PER_HOUR_EGP[c.kind] ?? 0;
    return { code: c.code, name: c.name ?? null, kind: c.kind, hours: c.hours, ratePerHour, amount: (Number(c.hours) || 0) * ratePerHour };
  });
  const cost = { currency: 'EGP', items, total: items.reduce((sum, i) => sum + i.amount, 0) };
  const stored = doc.cost || {};
  const storedItems = Array.isArray(stored.items) ? stored.items : [];
  const costMatches =
    (stored.currency ?? 'EGP') === 'EGP' &&
    storedItems.length === items.length &&
    items.every((i) => {
      const s = storedItems.find((x) => x.code === i.code);
      return s && s.kind === i.kind && s.hours === i.hours && s.ratePerHour === i.ratePerHour && s.amount === i.amount;
    }) &&
    stored.total === cost.total;
  if (!costMatches) {
    problems.push(`The itemized cost does not match the courses (expected EGP ${cost.total.toLocaleString('en-US')}, stored ${stored.total ?? 'none'}).`);
  }

  const storedHours = doc.eligibility?.requestedHours;
  if (storedHours !== undefined && storedHours !== null && storedHours !== requested) {
    problems.push(`The requested hours (${storedHours}) do not match the requested courses (${requested}).`);
  }

  if (!facts) {
    problems.push('The student account was not found.');
    return { ok: false, problems, checks: [], cost, requestedHours: requested };
  }
  // Courses taken with the bachelor project are extra hours by definition (requirement 60).
  const { problems: ruleProblems, eligible, ...result } = evaluateExtraHours(facts, requested, { requireFullAllowance: doc.eligibility?.source !== 'bachelor-project' });
  problems.push(...ruleProblems);
  return { ...result, ok: problems.length === 0, problems, cost };
}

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

  const doc = await ExtraHoursRequest.findById(id).lean();
  if (!doc) return { status: 404, error: 'Extra-hours request not found' };
  const current = doc.decision ?? 'pending';
  if (current !== 'pending') return { status: 409, error: `This request was already ${current}.` };

  const now = new Date();
  const set = { decidedBy: coordinatorRef, decidedAt: now, decisionNote: note || null };

  if (decision === 'approved') {
    const users = await loadUsers([doc.student]);
    const check = verifyForApproval(doc, (await loadFacts([doc], users)).get(String(doc._id)));
    if (!check.ok) {
      return {
        status: 422,
        error: 'This request cannot be approved.', // the reasons are listed in details.problems
        details: { problems: check.problems, checks: check.checks, cost: check.cost }
      };
    }
    Object.assign(set, {
      decision: 'approved',
      settlementOption: null,
      settlementStatus: 'awaiting-choice',
      eligibility: {
        ...doc.eligibility,
        eligible: true,
        standardAllowance: check.standardAllowance,
        graduatingWithinOneYear: check.graduatingWithinOneYear,
        registeredHours: check.registeredHours,
        requestedHours: check.requestedHours,
        totalHoursAfter: check.totalHoursAfter,
        checks: check.checks
      },
      approvalCheck: { verifiedAt: now, standingAtApproval: check.standing, totalHoursAfter: check.totalHoursAfter, costTotal: check.cost.total }
    });
  } else {
    Object.assign(set, { decision: 'rejected', settlementOption: null, settlementStatus: 'not-applicable' });
  }

  // Only a request that is still pending can be decided, even if two coordinators click at once.
  const result = await ExtraHoursRequest.updateOne({ _id: doc._id, decision: { $in: ['pending', null] } }, { $set: set });
  if (result.matchedCount === 0) return { status: 409, error: 'This request was just decided by someone else.' };

  await notifyAdvisingStudent(doc.student, decision === 'approved'
    ? {
        type: NT.EXTRA_HOURS_DECISION,
        title: 'Extra-hours request approved',
        message: `Your extra-hours request was approved. You can now choose how to settle EGP ${Number(doc.cost?.total ?? 0).toLocaleString('en-US')}.${note ? ` Note: ${note}` : ''}`
      }
    : {
        type: NT.EXTRA_HOURS_DECISION,
        title: 'Extra-hours request rejected',
        message: `Your extra-hours request was rejected. Nothing was charged. Note: ${note}`
      });

  const updated = await runDetails(id);
  const total = Number(doc.cost?.total ?? 0).toLocaleString('en-US');
  updated.body.message =
    decision === 'approved'
      ? `Request approved. The student can now choose how to settle EGP ${total}. No hours were added and the schedule was not changed.`
      : 'Request rejected. Nothing was charged and no hours were added.';
  return updated;
}

// ---- express handlers ----
const send = (res, result) =>
  result.error ? res.status(result.status).json({ message: result.error, ...(result.details || {}) }) : res.json(result.body);

export async function listExtraHoursRequests(req, res, next) {
  try { send(res, await runList(req.query)); } catch (err) { next(err); }
}
export async function getExtraHoursRequest(req, res, next) {
  try { send(res, await runDetails(req.params.id)); } catch (err) { next(err); }
}
export async function decideExtraHoursRequest(req, res, next) {
  try { send(res, await runDecision(req.params.id, req.body, req.user?.id ?? req.user?._id)); } catch (err) { next(err); }
}

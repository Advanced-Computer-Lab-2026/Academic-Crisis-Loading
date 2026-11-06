import mongoose from 'mongoose';

// Coordinator side of extra credit-hours requests (the Advisor creates them in requirement 72/83):
//   GET /?studentId=&advisor=&decision=&settlementOption=&settlementStatus=
//        req 84  view all extra-hours requests and their details
//        req 85  search by student ID          (studentId=)
//        req 86  filter by requesting Advisor, Coordinator decision, settlement option and status
//        Search and filters combine: a request must match all of them.
//   GET /:id  one request, same shape
//   PATCH /:id/decision   req 87  approve (or reject) a request, see "REQ 87" below
// The requests are created by the Advisor feature, so this file reads that collection directly
// instead of registering a model. Change COLLECTION if yours is named differently.
// Req 84-86 only read. Req 87 is the ONLY write, and it only ever changes the request document.
// Every request shows: the student, the requesting Advisor, the requested courses and hours, the
// eligibility checks, the itemized cost, the Coordinator decision, the settlement status and the
// submission date. Listing READS eligibility and cost as stored; approving (req 87) re-checks them.
//
// ONE DATABASE: the requests and the users are both read from the same database, DEFAULT_DB below.
// Change DEFAULT_DB, or set the env var EXTRA_HOURS_DB, to point at another one. The app itself
// connects to University_Scheduling_System, so requests saved by the app land THERE: if you point
// this at the Test database instead, those new requests will not be seen here.
//
// The users collection is read for: the Coordinator's name on a decision (it is not copied onto
// the request), the current student and advisor details, and to turn an advisor's name into an id.
// Fields read from each document:
//   student, advisor (user ids), studentInfo{studentId,name,email,major,gpa,academicStanding},
//   advisorInfo{name,email}, term{academicYear,season}, courses[{code,name,kind,hours}],
//   eligibility{eligible,checks[{key,label,passed,detail}],standardAllowance,requestedHours,
//   totalHoursAfter,graduatingWithinOneYear}, cost{currency,items[{code,name,kind,hours,ratePerHour,amount}],total},
//   decision ('pending'|'approved'|'rejected'), decidedBy, decidedAt, decisionNote,
//   settlementOption ('wallet'|'next-installment'|null),
//   settlementStatus ('not-applicable'|'awaiting-choice'|'paid'|'deferred'), submittedAt.
// studentInfo/advisorInfo are copies made at submission; the live user is shown when it exists.
const DEFAULT_DB = 'University_Scheduling_System';
const COLLECTION = 'extrahoursrequests';
const DECISIONS = ['pending', 'approved', 'rejected'];
const SETTLEMENT_OPTIONS = ['wallet', 'next-installment'];
const SETTLEMENT_STATUSES = ['not-applicable', 'awaiting-choice', 'paid', 'deferred'];

// Rules an approval must confirm again (the same rules the Advisor request is checked against).
const MAX_TOTAL_HOURS = 34;
const MAX_ABOVE_STANDARD_HOURS = 3;
const DEFAULT_STANDARD_ALLOWANCE = 30; // used only if a request did not record its own allowance
const RATE_PER_HOUR_EGP = { repeated: 1000, new: 800 };
const MAX_NOTE_LENGTH = 1000;

const ObjectId = mongoose.Types.ObjectId;
const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');
const oneOf = (list) => list.join(', ');

// Read lazily so values from .env are already loaded.
export function getDb() {
  const client = mongoose.connection.getClient?.() ?? mongoose.connection.client;
  return client.db(process.env.EXTRA_HOURS_DB || DEFAULT_DB);
}

// A query value as trimmed text, or an error when it was sent more than once (?a=1&a=2).
function param(query, name) {
  const raw = query[name];
  if (Array.isArray(raw)) return { error: `${name} can only be given once` };
  return { value: String(raw ?? '').trim() };
}

// Req 85: "61-10007", "6110007", "61 10007" and a part such as "10007" all find student 61-10007.
// Returns a pattern that allows an optional hyphen between digits.
function studentIdPattern(text) {
  const compact = text.replace(/\s+/g, '');
  if (!/^\d[\d-]*$/.test(compact)) return { error: 'studentId must be a student ID such as 61-10007' };
  const digits = compact.replace(/-/g, '');
  if (digits.length > 7) return { error: 'studentId must be a student ID such as 61-10007' };
  return { pattern: new RegExp(digits.split('').join('-?')) };
}

// Req 85 + 86, no database: check the query string. Returns { match, advisorText, studentPattern } or { error }.
export function buildFilter(query = {}) {
  const match = {};
  let advisorText = '';
  let studentPattern = null;

  const decision = param(query, 'decision');
  if (decision.error) return decision;
  if (decision.value) {
    const v = decision.value.toLowerCase();
    if (!DECISIONS.includes(v)) return { error: `decision must be one of ${oneOf(DECISIONS)}` };
    // A brand-new request may not have the field written yet: that still counts as pending.
    match.decision = v === 'pending' ? { $in: ['pending', null] } : v;
  }

  // "none" finds requests with no settlement option. Add decision=approved to see only the approved
  // ones that are still waiting for the student to choose.
  const option = param(query, 'settlementOption');
  if (option.error) return option;
  if (option.value) {
    const v = option.value.toLowerCase();
    if (v === 'none') match.settlementOption = null; // null also matches a missing field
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

  // The advisor can be given as an id, or as part of a name or GUC email.
  const advisor = param(query, 'advisor');
  if (advisor.error) return advisor;
  if (advisor.value) {
    if (HEX24.test(advisor.value)) match.advisor = new ObjectId(advisor.value);
    else advisorText = advisor.value;
  }

  // `q` is accepted as another name for studentId, like the other coordinator search boxes.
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

const ids = (rows) => rows.map((r) => r._id);

// Turn the student ID and the advisor name/email into user ids and build the filter for the
// requests collection. A request also matches on the details copied at submission, so it is
// still found if the user document was removed or renamed.
export async function buildMatch(db, { match, advisorText, studentPattern }) {
  const users = db.collection('users');
  const full = { ...match };
  const and = [];

  if (studentPattern) {
    const students = await users.find({ studentId: studentPattern }, { projection: { _id: 1 } }).toArray();
    and.push({ $or: [{ student: { $in: ids(students) } }, { 'studentInfo.studentId': studentPattern }] });
  }
  if (advisorText) {
    const rx = contains(advisorText);
    const advisors = await users.find({ role: 'advisor', $or: [{ name: rx }, { fullName: rx }, { email: rx }] }, { projection: { _id: 1 } }).toArray();
    and.push({ $or: [{ advisor: { $in: ids(advisors) } }, { 'advisorInfo.name': rx }, { 'advisorInfo.email': rx }] });
  }
  if (and.length) full.$and = and;
  return full;
}

const USER_FIELDS = { name: 1, fullName: 1, email: 1, studentId: 1, major: 1, gpa: 1, academicStanding: 1 };

// Users for display (the student, the advisor and whoever made the decision).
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
  const live = users.get(String(doc.student)) || {};
  const copy = doc.studentInfo || {};
  const courses = doc.courses || [];
  const eligibility = doc.eligibility || {};
  const cost = doc.cost || {};
  const items = cost.items || [];
  const decided = doc.decision && doc.decision !== 'pending';

  return {
    id: String(doc._id),
    submittedAt: doc.submittedAt ?? null,
    term: doc.term ? { academicYear: doc.term.academicYear, season: doc.term.season } : null,
    student: {
      ...person(live._id ? live : null, copy, doc.student),
      studentId: live.studentId ?? copy.studentId ?? null,
      major: live.major ?? copy.major ?? null,
      gpa: copy.gpa ?? live.gpa ?? null,
      academicStanding: copy.academicStanding ?? live.academicStanding ?? null,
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
      items: items.map((i) => ({
        code: i.code, name: i.name ?? null, kind: i.kind ?? null, hours: i.hours, ratePerHour: i.ratePerHour, amount: i.amount
      })),
      total: cost.total ?? items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
    },
    decision: {
      status: doc.decision ?? 'pending',
      decidedAt: decided ? doc.decidedAt ?? null : null,
      decidedBy: decided ? person(users.get(String(doc.decidedBy)), null, doc.decidedBy) : null,
      note: doc.decisionNote ?? null
    },
    settlement: {
      option: doc.settlementOption ?? null,
      status: doc.settlementStatus ?? 'not-applicable'
    },
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one request, for the advisor filter dropdown.
async function advisorOptions(db) {
  const rows = await db
    .collection(COLLECTION)
    .aggregate([{ $group: { _id: '$advisor', copy: { $first: '$advisorInfo' } } }])
    .toArray();
  const users = await loadUsers(db, rows.map((r) => r._id));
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

// Testable cores: take the db handle, return { status, error } or { body }.
export async function runList(db, query) {
  const filter = buildFilter(query);
  if (filter.error) return { status: 400, error: filter.error };

  const match = await buildMatch(db, filter);
  const docs = await db.collection(COLLECTION).find(match).sort({ submittedAt: -1, _id: -1 }).toArray();
  const users = await loadUsers(db, docs.flatMap((d) => [d.student, d.advisor, d.decidedBy]));
  const narrowed = Object.keys(filter.match).length > 0 || filter.advisorText || filter.studentPattern;

  const body = {
    total: docs.length,
    requests: docs.map((d) => shapeRequest(d, users)),
    filterOptions: {
      advisors: await advisorOptions(db),
      decisions: DECISIONS,
      settlementOptions: SETTLEMENT_OPTIONS,
      settlementStatuses: SETTLEMENT_STATUSES
    }
  };
  if (!docs.length) {
    body.message = narrowed
      ? 'No extra-hours requests match your search and filters.'
      : 'There are no extra-hours requests yet.';
  }
  return { body };
}

export async function runDetails(db, id) {
  if (!HEX24.test(id)) return { status: 400, error: 'Invalid request id' };
  const doc = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });
  if (!doc) return { status: 404, error: 'Extra-hours request not found' };
  const users = await loadUsers(db, [doc.student, doc.advisor, doc.decidedBy]);
  return { body: shapeRequest(doc, users) };
}

const send = (res, result) =>
  result.error ? res.status(result.status).json({ message: result.error, ...(result.details || {}) }) : res.json(result.body);

// GET /api/coordinator/extra-hours-requests?studentId=&advisor=&decision=&settlementOption=&settlementStatus=
export async function listExtraHoursRequests(req, res, next) {
  try {
    send(res, await runList(getDb(), req.query));
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/extra-hours-requests/:id
export async function getExtraHoursRequest(req, res, next) {
  try {
    send(res, await runDetails(getDb(), req.params.id));
  } catch (err) {
    next(err);
  }
}

// ───────────────────────────── REQ 87: approve or reject ─────────────────────────────
// PATCH /api/coordinator/extra-hours-requests/:id/decision
//   body { "decision": "approved" | "rejected", "note": "..." }   (a note is required to reject)
//
// APPROVING first CONFIRMS the request again, from the data stored on it:
//   * eligibility - not on probation (the student's CURRENT standing is used when the user exists),
//     total hours (standard allowance + requested) not above 34, and for a student not graduating
//     within one year at most 3 hours above the standard allowance;
//   * itemized cost - every course priced at EGP 1,000 (repeated) or EGP 800 (new) per hour, and the
//     stored items and total must equal that.
// If anything fails the request is NOT approved and the problems are returned (422); the
// Coordinator can reject it instead. If everything holds, the request becomes
//   decision "approved", settlementStatus "awaiting-choice", settlementOption null
// which opens it for the student to choose how to settle the cost.
//
// It changes NOTHING else: no hours are activated or added, and the student's schedule,
// registrations, wallet and user document are not touched. Settling is a later step.
// A request can only be decided once (409 afterwards).

export function verifyForApproval(doc, liveStudent) {
  const problems = [];
  const courses = Array.isArray(doc.courses) ? doc.courses : [];

  if (!courses.length) problems.push('The request has no courses.');
  for (const c of courses) {
    if (!Object.hasOwn(RATE_PER_HOUR_EGP, c.kind)) problems.push(`${c.code ?? 'A course'}: type must be new or repeated.`);
    if (!Number.isInteger(c.hours) || c.hours < 1) problems.push(`${c.code ?? 'A course'}: hours must be a whole number of at least 1.`);
  }

  const requested = courses.reduce((sum, c) => sum + (Number(c.hours) || 0), 0);

  // Itemized cost, recomputed from the courses and compared with what is stored.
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

  // Eligibility, recomputed.
  const input = doc.eligibility || {};
  const standing = liveStudent?.academicStanding ?? doc.studentInfo?.academicStanding ?? null;
  const standard = Number(input.standardAllowance ?? DEFAULT_STANDARD_ALLOWANCE);
  const total = standard + requested;
  const graduating = input.graduatingWithinOneYear;
  if (typeof graduating !== 'boolean') problems.push('It is not recorded whether the student graduates within one year.');

  const standingKnown = String(standing ?? '').trim() !== '';
  const probation = /probation/i.test(String(standing ?? ''));
  const checks = [
    {
      key: 'not-on-probation',
      label: 'Not on academic probation',
      passed: standingKnown && !probation,
      detail: !standingKnown ? 'Academic standing is not recorded' : `Academic standing is ${standing}`
    },
    {
      key: 'within-max-total-hours',
      label: `Total hours do not exceed ${MAX_TOTAL_HOURS}`,
      passed: total <= MAX_TOTAL_HOURS,
      detail: `${standard} standard + ${requested} requested = ${total} of ${MAX_TOTAL_HOURS} maximum`
    },
    graduating === true
      ? {
          key: 'within-allowed-extra-hours',
          label: 'Extra hours within the allowed limit',
          passed: total <= MAX_TOTAL_HOURS,
          detail: `Graduating within one year: limited only by the ${MAX_TOTAL_HOURS}-hour maximum`
        }
      : {
          key: 'within-allowed-extra-hours',
          label: `At most ${MAX_ABOVE_STANDARD_HOURS} hours above the standard allowance`,
          passed: graduating === false && requested <= MAX_ABOVE_STANDARD_HOURS,
          detail: `Not graduating within one year: ${requested} of ${MAX_ABOVE_STANDARD_HOURS} extra hours allowed`
        }
  ];
  for (const c of checks) if (!c.passed) problems.push(`${c.label}: ${c.detail}.`);

  // The figures stored on the request must agree with the courses.
  if (input.requestedHours !== requested || input.totalHoursAfter !== total) {
    problems.push('The stored eligibility figures do not match the requested courses.');
  }

  return { ok: problems.length === 0, problems, checks, cost, requestedHours: requested, totalHoursAfter: total, standing };
}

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
  if (!doc) return { status: 404, error: 'Extra-hours request not found' };
  const current = doc.decision ?? 'pending';
  if (current !== 'pending') return { status: 409, error: `This request was already ${current}.` };

  const now = new Date();
  const set = { decidedBy: new ObjectId(String(coordinatorRef)), decidedAt: now, decisionNote: note || null, updatedAt: now };

  if (decision === 'approved') {
    const student = (await loadUsers(db, [doc.student])).get(String(doc.student));
    const check = verifyForApproval(doc, student);
    if (!check.ok) {
      return {
        status: 422,
        error: `This request cannot be approved. ${check.problems.join(' ')}`,
        details: { problems: check.problems, checks: check.checks, cost: check.cost }
      };
    }
    Object.assign(set, {
      decision: 'approved',
      settlementOption: null,
      settlementStatus: 'awaiting-choice', // opens it for the student to settle
      approvalCheck: { verifiedAt: now, standingAtApproval: check.standing, totalHoursAfter: check.totalHoursAfter, costTotal: check.cost.total }
    });
  } else {
    Object.assign(set, { decision: 'rejected', settlementOption: null, settlementStatus: 'not-applicable' });
  }

  // Only a request that is still pending can be decided, even if two coordinators click at once.
  const result = await requests.updateOne({ _id: doc._id, decision: { $in: ['pending', null] } }, { $set: set });
  if (result.matchedCount === 0) return { status: 409, error: 'This request was just decided by someone else.' };

  const updated = await runDetails(db, id);
  const total = Number(doc.cost?.total ?? 0).toLocaleString('en-US');
  updated.body.message =
    decision === 'approved'
      ? `Request approved. The student can now choose how to settle EGP ${total}. No hours were added and the schedule was not changed.`
      : 'Request rejected. Nothing was charged and no hours were added.';
  return updated;
}

// PATCH /api/coordinator/extra-hours-requests/:id/decision
export async function decideExtraHoursRequest(req, res, next) {
  try {
    send(res, await runDecision(getDb(), req.params.id, req.body, req.user?.id ?? req.user?._id));
  } catch (err) {
    next(err);
  }
}
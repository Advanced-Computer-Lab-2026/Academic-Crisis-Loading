import mongoose from 'mongoose';
import { loadRemovalEligibility, checkRemovalReason, removalReasonType } from './mandatoryRemovalPolicy.js';
import { allExtraHoursCoursesSettled, confirmedSettlementStatus } from '../utils/extraHoursSettlement.js';
import { Course } from '../models/Course.js';
import { CourseOffering } from '../models/CourseOffering.js';
import { Registration } from '../models/Registration.js';
import { StudentCourse } from '../models/StudentCourse.js';
import { OfferingPublishRequest } from '../models/OfferingPublishRequest.js';
import { overlaps } from './offeringService.js';
import { loadExtraHoursFacts, maxTotalHours } from './extraHoursEligibility.js';

// =====================================================================================
// Constants and small helpers
// =====================================================================================

export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
export const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];

// Status labels (picked from ALL_STATUSES) and the stage of a stored status.
export { STATUS, phaseOf, isWorkflowStatus } from './scheduleStatus.js';
import { phaseOf } from './scheduleStatus.js';
import { bachelorProjectInTerm, bachelorLoadProblems, isProjectCourse, BACHELOR_MAX_COURSES, BACHELOR_MAX_CORE, BACHELOR_MAX_HUMANITIES } from './advisingRules.js';

// Course codes are compared without spaces or case ("CSEN 102" == "csen102").
export const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
// Offerings store the year as "2026/2027"; terms / templates use "2026-2027".
export const toOfferingYear = (year) => String(year ?? '').replace('-', '/');
export const parseSemester = (v) => {
  const m = String(v ?? '').match(/\d+/);
  return m ? Number(m[0]) : null;
};
// Students may store "CS", Courses use "CSEN" / "DMET".
export const normalizeMajor = (m) => {
  const s = String(m ?? '').trim().toUpperCase();
  if (!s) return null;
  if (s === 'CS' || s.startsWith('CSEN') || s.includes('COMPUTER')) return 'CSEN';
  if (s.startsWith('DMET') || s.includes('DIGITAL MEDIA')) return 'DMET';
  return s;
};
const sum = (list, fn) => list.reduce((total, x) => total + (Number(fn(x)) || 0), 0);

export const plain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc);

// =====================================================================================
// Course catalogue lookups
// =====================================================================================

// The catalogue is small (a couple of hundred courses), so it is loaded once per request.
export async function loadCatalog() {
  const all = await Course.find({}).lean();
  return {
    all,
    byId: new Map(all.map((c) => [String(c._id), c])),
    byCode: new Map(all.map((c) => [norm(c.code), c]))
  };
}

// Students keep course lists in different shapes (codes, {code}, {courseCode}, {course: id}...).
// Turns any of them into catalogue courses.
export function resolveCourses(items, catalog) {
  const found = new Map();
  for (const item of items ?? []) {
    let course = null;
    if (item instanceof mongoose.Types.ObjectId) {
      course = catalog.byId.get(String(item));
    } else if (typeof item === 'string') {
      course = catalog.byCode.get(norm(item)) ?? catalog.byId.get(item);
    } else if (item) {
      const code = item.code ?? item.courseCode ?? item.course?.code;
      course =
        (code && catalog.byCode.get(norm(code))) ||
        catalog.byId.get(String(item.course?._id ?? item.course ?? ''));
    }
    if (course) found.set(String(course._id), course);
  }
  return [...found.values()];
}

const itemCode = (item, catalog) => {
  if (typeof item === 'string') return norm(catalog.byId.get(item)?.code ?? item);
  const code = item?.code ?? item?.courseCode ?? item?.course?.code;
  if (code) return norm(code);
  const ref = catalog.byId.get(String(item?.course?._id ?? item?.course ?? ''));
  return ref ? norm(ref.code) : null;
};

const listField = (student, field) =>
  student.academicHistory && Array.isArray(student.academicHistory[field]) && student.academicHistory[field].length
    ? student.academicHistory[field]
    : Array.isArray(student[field])
      ? student[field]
      : [];

const FAILING_GRADES = new Set(['F', 'FF', 'FA', 'W']); // not a pass
const FAIL_GRADES = new Set(['F', 'FF', 'FA']); // a real failure (a withdrawal is not one)

// Normalized codes of the courses the student has already passed.
export function completedCodes(student, catalog) {
  const done = new Set();
  for (const item of listField(student, 'completedCourses')) {
    if (FAILING_GRADES.has(String(item?.grade ?? '').trim().toUpperCase())) continue;
    const code = itemCode(item, catalog);
    if (code) done.add(code);
  }
  return done;
}

// =====================================================================================
// Credit hours (allowance rules of requirement 59)
// =====================================================================================

export function isProbation(student) {
  const standing = String(student.academicStanding ?? '').trim().toLowerCase();
  if (standing) return standing.includes('probation');
  if (/probation/i.test(String(student.advisingReason ?? ''))) return true;
  return Number(student.gpa) >= 3.7; // GUC scale: 3.70 or above = probation
}

export function standardAllowance(semester) {
  if (semester == null || semester <= 4) return 34; // semesters 3-4 (and below) -> 34
  if (semester <= 6) return 30;
  if (semester === 7) return 28;
  return 24; // semester 8 onwards
}

// Probation students get 25% fewer hours (rounded up) and cannot receive extra hours.
export function allowedHoursFor(student) {
  const base = standardAllowance(parseSemester(student.currentSemester));
  return isProbation(student) ? Math.ceil(base * 0.75) : base;
}

export async function creditSummary(student, draft) {
  const entries = draft.entries ?? [];
  const probation = isProbation(student);
  const allowed = allowedHoursFor(student);
  const { hours: extra, codes: extraCodes } = probation ? { hours: 0, codes: new Set() } : await activeExtraHours(student, draft);
  const selected = sum(entries, (e) => e.creditHours);
  const mandatory = sum(entries.filter((e) => e.isMandatory), (e) => e.creditHours);
  // Extra hours are added to the student's other courses, not to the allowance, and stay within the limits of requirement 83.
  let ceiling = allowed;
  if (extra) {
    const others = sum(entries.filter((e) => !extraCodes.has(norm(e.courseCode))), (e) => e.creditHours);
    const highest = maxTotalHours(await loadExtraHoursFacts(student)) ?? allowed;
    ceiling = Math.max(allowed, Math.min(highest, Math.min(allowed, others) + extra));
  }
  return {
    allowedHours: allowed,
    extraHoursApproved: extra,
    totalAllowedHours: ceiling,
    selectedHours: selected,
    mandatoryHours: mandatory,
    nonMandatoryHours: selected - mandatory,
    extraHoursUsed: Math.max(0, selected - allowed),
    remainingHours: Math.max(0, ceiling - selected),
    overLimitBy: Math.max(0, selected - ceiling),
    mandatoryConsumesAllHours: mandatory >= ceiling,
    probation,
    canReceiveExtraHours: !probation
  };
}

// =====================================================================================
// Links to other features (extra-hours, slot-change and mandatory-removal requests).
// Those models belong to other requirements, so they are loaded lazily: when a model does
// not exist (yet) it simply contributes nothing. Adjust the paths / field names below to
// match your models.
// =====================================================================================

const EXTERNAL_MODELS = {
  extraHours: '../models/ExtraHoursRequest.js',
  extraHoursFinance: '../models/Extrahoursfinancialrecord.js',
  slotChange: '../models/SlotChangeRequest.js',
  removal: '../models/MandatoryCourseRemovalRequest.js',
  notification: '../models/Notification.js',
  user: '../models/User.js'
};
const externalCache = new Map();
function externalModel(key) {
  if (!externalCache.has(key)) {
    externalCache.set(
      key,
      import(EXTERNAL_MODELS[key])
        .then((m) => m.default ?? Object.values(m).find((v) => v?.modelName) ?? null)
        .catch(() => null)
    );
  }
  return externalCache.get(key);
}

// Hours that are really active: approved AND settled (paid, or deferred to the next installment).
// Approval alone does not activate extra hours (requirement 87). Only requests of the draft's term count.
export async function activeExtraHours(student, draft) {
  const [Finance, ExtraHours] = await Promise.all([externalModel('extraHoursFinance'), externalModel('extraHours')]);
  if (!Finance) return { hours: 0, codes: new Set() };
  const records = await Finance.find({
    student: student._id,
    status: { $in: ['Paid', 'Deferred to Next Installment'] }
  }).lean();
  const settled = records.filter((record) => confirmedSettlementStatus(record));
  const ids = [...new Set(settled.map((record) => String(record.requestId)))].filter((id) => mongoose.isValidObjectId(id));
  const requests = ExtraHours && ids.length ? await ExtraHours.find({ _id: { $in: ids } }).select('term').lean() : [];
  const terms = new Map(requests.map((request) => [String(request._id), request.term]));
  const courses = settled
    .filter((record) => {
      const term = terms.get(String(record.requestId));
      return !term?.season || !draft?.term ||
        (term.season === draft.term && toOfferingYear(term.academicYear) === toOfferingYear(draft.academicYear));
    })
    .flatMap((record) => record.courses ?? []);
  return { hours: sum(courses, (course) => course.hours), codes: new Set(courses.map((course) => norm(course.courseCode))) };
}

// Course references whose mandatory designation was removed by an approved removal request.
async function approvedRemovalItems(student) {
  const Model = await externalModel('removal');
  if (!Model) return [];
  const rows = await Model.find({ student: student._id, status: 'approved' }).lean();
  return rows.map((r) => r.course?.code).filter(Boolean);
}

// Things that must be resolved before a schedule can be processed.
export async function unresolvedApprovals(student) {
  const problems = [];
  const [SlotChange, Removal, ExtraHours, Finance] = await Promise.all([
    externalModel('slotChange'),
    externalModel('removal'),
    externalModel('extraHours'),
    externalModel('extraHoursFinance')
  ]);
  if (SlotChange) {
    const n = await SlotChange.countDocuments({ student: student._id, status: 'Pending' });
    if (n) problems.push(`${n} slot-change request(s) are still Pending`);
  }
  if (Removal) {
    const n = await Removal.countDocuments({ student: student._id, status: 'pending' });
    if (n) problems.push(`${n} mandatory-course removal request(s) are still Pending`);
  }
  if (ExtraHours) {
    const pending = await ExtraHours.countDocuments({ student: student._id, decision: 'pending' });
    let awaitingChoice = await ExtraHours.find({
      student: student._id,
      decision: 'approved',
      settlementStatus: { $in: ['awaiting-choice', 'Awaiting Payment Choice'] }
    }).select('_id cost').lean();
    if (Finance && awaitingChoice.length) {
      const requestIds = awaitingChoice.map((request) => String(request._id));
      const records = await Finance.find({
        requestId: { $in: requestIds },
        status: { $in: ['Paid', 'Deferred to Next Installment'] }
      }).select('requestId courseIndex courses status settlementOption paymentMethod transactionReference deferredChargeReference deferredChargePaidAt').lean();
      const recordsByRequest = new Map();
      for (const record of records) {
        const requestRecords = recordsByRequest.get(record.requestId) || [];
        requestRecords.push(record);
        recordsByRequest.set(record.requestId, requestRecords);
      }
      awaitingChoice = awaitingChoice.filter((request) => {
        const requestRecords = recordsByRequest.get(String(request._id)) || [];
        return !allExtraHoursCoursesSettled(request, requestRecords);
      });
    }
    const n = pending + awaitingChoice.length;
    if (n) problems.push(`${n} extra-hours request(s) still need a decision or a payment choice`);
  }
  return problems;
}

// =====================================================================================
// Mandatory courses (failed + unattended, unless an approved removal applies)
// =====================================================================================

// Shared, actionable wording for a mandatory course that cannot be scheduled because its
// offering is not published (used by validation and by the mandatory-course selection).
// The message says what is wrong; the hint says what to do about it.
export const unpublishedMandatoryMessage = (code, reason, draft) =>
  `${code} is mandatory (${reason}) but has no published offering for ${draft.term} ${draft.academicYear}.`;
export const UNPUBLISHED_MANDATORY_HINT =
  'Ask the Administrator to publish its offering, or request its removal from the mandatory list if it will not run this term.';

// =====================================================================================
// "Ask for help" requests for a mandatory course that has no published offering:
//   - ask the Administrator to publish the offering, or
//   - ask the Coordinator to remove the course from the mandatory list (removal request).
// =====================================================================================

// Best effort: an in-app notification for every user with one of the roles. The Notification and
// User models belong to another feature, so a missing model or a different field name never breaks
// the request itself (adjust the field names below to your Notification schema).
async function notifyRole(roles, { title, message, type }) {
  try {
    const [Notification, User] = await Promise.all([externalModel('notification'), externalModel('user')]);
    if (!Notification || !User) return 0;
    const users = await User.find({ role: { $in: roles }, isActive: { $ne: false } }, { _id: 1 }).lean();
    if (!users.length) return 0;
    await Notification.insertMany(
      users.map((u) => ({ user: u._id, recipient: u._id, type, title, message, read: false, isRead: false }))
    );
    return users.length;
  } catch (err) {
    console.warn('[advising schedule] Notification not sent:', err.message);
    return 0;
  }
}

const staffName = (actor) => actor.fullName || actor.name || actor.email || 'An advisor';

// Creates (or joins) the Pending "please publish" request for this course and term.
export async function createPublishRequest({ course, student, draft, actor, note }) {
  const filter = { course: course._id, academicYear: draft.academicYear, term: draft.term, status: 'Pending' };
  const update = {
    $setOnInsert: {
      courseCode: course.code,
      courseName: course.name,
      requestedBy: actor._id,
      requestedByName: actor.fullName || actor.name || null,
      requestedByEmail: actor.email || null,
      note: note || undefined
    },
    $addToSet: { students: student._id },
    $set: { lastRequestedAt: new Date() }
  };
  const run = () => OfferingPublishRequest.findOneAndUpdate(filter, update, { upsert: true, new: true });
  const existed = await OfferingPublishRequest.exists(filter);
  let request;
  try {
    request = await run();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    request = await run(); // two people asked at once: join the one that won
  }
  if (!existed) {
    await notifyRole(['administrator', 'admin'], {
      type: 'offering_publish_request',
      title: `Publish offering: ${course.code}`,
      message: `${staffName(actor)} needs the ${course.code} offering for ${draft.term} ${draft.academicYear} published so a mandatory course can be scheduled.`
    });
  }
  return { created: !existed, request };
}

// Files a mandatory-course removal request (requirement 64) for the Coordinator to decide.
export async function createRemovalRequest({ course, student, draft, actor, reason, reasonType }) {
  const eligibility = await loadRemovalEligibility(plain(student), { terms: [{ academicYear: draft.academicYear, season: draft.term }] });
  const invalid = checkRemovalReason(eligibility, course.code, null, reasonType, draft);
  if (invalid) return { error: { status: 400, message: invalid } };
  const Removal = await externalModel('removal');
  if (!Removal) {
    return { error: { status: 501, message: 'Mandatory-course removal requests are not available yet.' } };
  }
  const duplicate = await Removal.findOne({
    student: student._id,
    status: 'pending',
    'course.code': course.code
  }).lean();
  if (duplicate) {
    return { error: { status: 409, message: `A removal request for ${course.code} is already Pending.` } };
  }
  // failed | unattended, as the Coordinator sees it on the request
  const candidates = await mandatoryCandidates(plain(student), await loadCatalog());
  const courseStatus = candidates.get(String(course._id))?.reason;
  let request;
  try {
    request = await Removal.create({
      student: student._id,
      advisor: actor._id,
      course: { code: course.code, name: course.name, creditHours: course.creditHours ?? course.credits ?? 0 },
      ...(courseStatus ? { courseStatus } : {}),
      reason,
      reasonType: removalReasonType(reasonType),
      term: { academicYear: draft.academicYear, season: draft.term },
      status: 'pending',
      submittedAt: new Date()
    });
  } catch (err) {
    if (err?.name === 'ValidationError') {
      return { error: { status: 422, message: `The removal request could not be created: ${err.message}` } };
    }
    throw err;
  }
  await notifyRole(['coordinator'], {
    type: 'mandatory_removal_request',
    title: `Mandatory-course removal: ${course.code}`,
    message: `${staffName(actor)} asked to remove ${course.code} from a student's mandatory courses (${draft.term} ${draft.academicYear}). Reason: ${reason}`
  });
  return { request };
}

// Withdraws this student's part of a Pending "please publish" request. The request is shared by
// every student who needs the course, so it is only cancelled when nobody is left on it.
export async function withdrawPublishRequest({ course, student, draft, actor }) {
  const filter = {
    course: course._id,
    academicYear: draft.academicYear,
    term: draft.term,
    status: 'Pending',
    students: student._id
  };
  const request = await OfferingPublishRequest.findOneAndUpdate(
    filter,
    { $pull: { students: student._id } },
    { new: true }
  );
  if (!request) {
    return { error: { status: 404, message: `There is no pending publish request for ${course.code} to withdraw.` } };
  }
  let cancelled = false;
  if (!request.students?.length) {
    // The $size guard keeps the request if someone else joined it a moment ago.
    const res = await OfferingPublishRequest.deleteOne({ _id: request._id, status: 'Pending', students: { $size: 0 } });
    cancelled = res.deletedCount > 0;
  }
  if (cancelled) {
    await notifyRole(['administrator', 'admin'], {
      type: 'offering_publish_request_withdrawn',
      title: `Publish request withdrawn: ${course.code}`,
      message: `${staffName(actor)} withdrew the request to publish ${course.code} for ${draft.term} ${draft.academicYear}. No action is needed.`
    });
  }
  return { cancelled };
}

// Withdraws a removal request that the Coordinator has not decided yet.
export async function withdrawRemovalRequest({ course, student, draft, actor }) {
  const Removal = await externalModel('removal');
  if (!Removal) {
    return { error: { status: 501, message: 'Mandatory-course removal requests are not available yet.' } };
  }
  // Atomic: if the Coordinator decided in the meantime, nothing matches and nothing is deleted.
  const request = await Removal.findOneAndDelete({
    student: student._id,
    status: 'pending',
    'course.code': course.code
  });
  if (!request) {
    return {
      error: { status: 409, message: `There is no pending removal request for ${course.code}. It may already have been decided.` }
    };
  }
  await notifyRole(['coordinator'], {
    type: 'mandatory_removal_request_withdrawn',
    title: `Removal request withdrawn: ${course.code}`,
    message: `${staffName(actor)} withdrew the request to remove ${course.code} from a student's mandatory courses (${draft.term} ${draft.academicYear}). No action is needed.`
  });
  return { request };
}

// Pending requests per course code, so the UI can show "requested" instead of the button.
export async function requestStatuses(student, draft, catalog) {
  const [candidates, Removal] = await Promise.all([mandatoryCandidates(student, catalog), externalModel('removal')]);
  const codeById = new Map();
  for (const [id, { course }] of candidates) codeById.set(id, course.code);
  for (const e of draft.entries ?? []) codeById.set(String(e.course), e.courseCode);
  const ids = [...codeById.keys()];
  const [publish, removal] = await Promise.all([
    ids.length
      ? OfferingPublishRequest.find({
          course: { $in: ids },
          academicYear: draft.academicYear,
          term: draft.term,
          status: 'Pending',
          students: student._id // only this student's own request counts as "requested" (so it can be withdrawn)
        }).lean()
      : [],
    Removal ? Removal.find({ student: student._id, status: 'pending' }).lean() : []
  ]);
  const byCourse = {};
  const slot = (code) => (byCourse[norm(code)] ??= { publish: null, removal: null });
  for (const r of publish) {
    const code = codeById.get(String(r.course)) ?? r.courseCode;
    slot(code).publish = { requestedAt: r.lastRequestedAt ?? r.createdAt };
  }
  for (const r of removal) {
    const match = [...codeById].find(([, code]) => norm(code) === norm(r.course?.code));
    if (match) {
      slot(match[1]).removal = {
        status: String(r.status).replace(/^./, (c) => c.toUpperCase()), // "Pending"
        requestedAt: r.createdAt ?? r.submittedAt
      };
    }
  }
  return byCourse;
}

// Map(courseId -> { course, reason })
export async function mandatoryCandidates(student, catalog) {
  const removed = new Set(
    resolveCourses(await approvedRemovalItems(student), catalog).map((c) => String(c._id))
  );
  const done = completedCodes(student, catalog);
  const out = new Map();
  const add = (items, reason) => {
    for (const course of resolveCourses(items, catalog)) {
      const id = String(course._id);
      if (removed.has(id) || done.has(norm(course.code)) || out.has(id)) continue;
      out.set(id, { course, reason });
    }
  };
  // The student's StudentCourse records are the source of truth (the Coordinator's approval sets
  // hasApprovedRemoval on them). Only a student with no records at all falls back to the fields below.
  const records = await StudentCourse.find({
    student: student._id,
    status: { $in: ['failed', 'unattended'] },
    hasApprovedRemoval: { $ne: true }
  }).lean();
  if (records.length || (await StudentCourse.exists({ student: student._id }))) {
    add(records.filter((r) => r.status === 'failed').map((r) => r.course), 'failed');
    add(records.filter((r) => r.status === 'unattended').map((r) => r.course), 'unattended');
    return out;
  }

  // Failed: listed in failedCourses, or a completed-course row with a failing grade (e.g. F).
  const failedByGrade = listField(student, 'completedCourses').filter((item) =>
    FAIL_GRADES.has(String(item?.grade ?? '').trim().toUpperCase())
  );
  // Unattended: listed in unattendedCourses, or a remaining course whose recommended semester
  // is before the student's current one (it was skipped).
  const semester = parseSemester(student.currentSemester);
  const major = normalizeMajor(student.major);
  const skipped = resolveCourses(listField(student, 'remainingCourses'), catalog).filter((c) => {
    const courseSemester = c.recommendedSemesterByMajor?.[major] ?? c.recommendedSemester;
    return semester != null && courseSemester != null && courseSemester < semester;
  });
  add([...(student.failedCourses ?? []), ...failedByGrade], 'failed');
  add([...(student.unattendedCourses ?? []), ...skipped], 'unattended');
  return out;
}

// =====================================================================================
// Offerings, slots and eligibility
// =====================================================================================

export async function publishedOfferingsByCourse(draft) {
  const list = await CourseOffering.find({
    academicYear: toOfferingYear(draft.academicYear),
    term: draft.term,
    status: 'published'
  }).lean();
  return new Map(list.map((o) => [String(o.course), o]));
}

async function loadOfferingsFor(draft) {
  const ids = [...new Set((draft.entries ?? []).map((e) => String(e.offering)).filter(Boolean))];
  const list = ids.length ? await CourseOffering.find({ _id: { $in: ids } }).lean() : [];
  return new Map(list.map((o) => [String(o._id), o]));
}

export const slotsOfGroup = (offering, type, groupNumber) =>
  (offering?.slots ?? []).filter(
    (s) => s.type === type && Number(s.groupNumber) === Number(groupNumber)
  );

// Types a course needs a group for (same rule as weeklyScheduleController).
export function requiredTypes(offering, course) {
  return SLOT_TYPES.filter(
    (t) =>
      Number(offering?.[`${t}Hours`] ?? course?.[`${t}Hours`] ?? 0) > 0 ||
      (offering?.slots ?? []).some((s) => s.type === t)
  );
}

// A course runs in a season when its catalogue offering seasons include it (no seasons recorded = any season).
export const offeredInSeason = (course, season) =>
  !(course?.offeringSeasons ?? []).length || course.offeringSeasons.includes(season);

// Mandatory courses split by the draft's season: a failed / unattended course is mandatory in the terms
// whose season offers it. One that only runs in another season (e.g. a Spring course during Winter) stays
// mandatory, but for that season's schedule, so it does not block this term.
export function splitMandatoryBySeason(candidates, season) {
  const now = new Map();
  const later = new Map();
  for (const [id, item] of candidates) (offeredInSeason(item.course, season) ? now : later).set(id, item);
  return { now, later };
}

export const outOfSeasonMandatoryMessage = (course, reason, draft) =>
  `${course.code} is mandatory (${reason}) but is only offered in ${(course.offeringSeasons ?? []).join(' / ')}, ` +
  `not in ${draft.term}. It is not required in this schedule; schedule it in a ${(course.offeringSeasons ?? []).join(' or ')} term.`;

export async function buildEligibilityContext({ student, draft, catalog }) {
  const [allCandidates, offeringByCourse] = await Promise.all([
    mandatoryCandidates(student, catalog),
    publishedOfferingsByCourse(draft)
  ]);
  const { now, later } = splitMandatoryBySeason(allCandidates, draft.term);
  return {
    semester: parseSemester(student.currentSemester),
    major: normalizeMajor(student.major),
    season: draft.term,
    done: completedCodes(student, catalog),
    candidates: now,
    laterMandatory: later,
    offeringByCourse,
    inDraft: new Set((draft.entries ?? []).map((e) => String(e.course)))
  };
}

const DECLARED_MAJORS = ['CSEN', 'DMET'];

// Why a course cannot be added as a non-mandatory course (empty list = eligible).
export function ineligibilityReasons(course, ctx) {
  const id = String(course._id);
  const reasons = [];
  // Requirement 60: the project is added with its own action (eligibility check, Winter or Spring, the
  // limit on the courses taken with it, and the extra-hours flow), never as an ordinary course.
  if (isProjectCourse(course)) reasons.push('the bachelor project is added from the Bachelor project page, not as a course');
  if (ctx.done.has(norm(course.code))) reasons.push('it is already completed');
  if (ctx.inDraft.has(id)) reasons.push('it is already in the draft schedule');
  if (ctx.candidates.has(id)) reasons.push('it is a mandatory course');
  if (!(course.offeringSeasons ?? []).includes(ctx.season)) reasons.push(`it is not offered in ${ctx.season}`);
  if (!ctx.offeringByCourse.has(id)) reasons.push('it has no published offering in this term');
  const unmet = (course.prerequisites ?? []).filter((p) => !ctx.done.has(norm(p)));
  if (unmet.length) reasons.push(`prerequisites are not met (${unmet.join(', ')})`);
  if (course.majors?.length && ctx.major) {
    if (DECLARED_MAJORS.includes(ctx.major)) {
      if (!course.majors.includes(ctx.major)) reasons.push(`it does not belong to ${ctx.major}`);
    } else if (!DECLARED_MAJORS.every((m) => course.majors.includes(m))) {
      // Undeclared CS / DMET major: only the courses both majors share.
      reasons.push('it is not common to CSEN and DMET (the student has not declared a major)');
    }
  }
  // Semester progression: courses of the student's semester or earlier, plus the next semester
  // (e.g. a semester-6 student in a Winter term may take the semester-7 Winter courses).
  const courseSemester = course.recommendedSemesterByMajor?.[ctx.major] ?? course.recommendedSemester;
  if (courseSemester != null && ctx.semester != null && courseSemester > ctx.semester + 1) {
    reasons.push(`it is recommended for semester ${courseSemester}, more than one semester ahead of the student's semester ${ctx.semester}`);
  }
  return reasons;
}

export function eligibleCourseList(ctx, catalog) {
  return catalog.all
    .filter((c) => ineligibilityReasons(c, ctx).length === 0)
    .map((c) => ({
      id: String(c._id),
      code: c.code,
      name: c.name,
      creditHours: c.creditHours ?? c.credits ?? 0,
      courseType: c.courseType,
      recommendedSemester: c.recommendedSemester ?? null,
      prerequisites: c.prerequisites ?? [],
      offeringId: String(ctx.offeringByCourse.get(String(c._id))._id)
    }))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

// Hours still missing from the student's standard allowance (0 = the allowance is filled).
// The allowance is filled when the selected hours reach it, or when no course the student could
// still add (an eligible course or an unselected mandatory course of this term) fits in the hours
// left — e.g. a probation allowance of 23 h when every remaining course is 4 h or more.
export async function unfilledAllowanceHours(student, draft, catalog, hours) {
  const left = (hours.allowedHours ?? 0) - (hours.selectedHours ?? 0);
  if (left <= 0) return 0;
  // In the bachelor-project term the project is the student's load; the (at most four) other courses are
  // extra hours, so the standard allowance does not have to be filled.
  if (await bachelorProjectInTerm(mongoose.connection.db, student._id, draft)) return 0;
  const ctx = await buildEligibilityContext({ student, draft, catalog });
  const addable = [
    ...eligibleCourseList(ctx, catalog).map((c) => Number(c.creditHours) || 0),
    ...[...ctx.candidates.entries()]
      .filter(([id]) => !ctx.inDraft.has(id) && ctx.offeringByCourse.has(id))
      .map(([, { course }]) => Number(course.creditHours ?? course.credits) || 0)
  ];
  return addable.some((h) => h > 0 && h <= left) ? left : 0;
}

// Mandatory courses that are not selected yet but could be (they have a published offering).
export function unselectedSelectableMandatory(ctx) {
  return [...ctx.candidates.entries()]
    .filter(([id]) => !ctx.inDraft.has(id) && ctx.offeringByCourse.has(id))
    .map(([, { course }]) => course.code);
}

// =====================================================================================
// Clashes
// =====================================================================================

const slotLabel = (x) => `${x.courseCode} ${x.type} group ${x.groupNumber} (${x.day} ${x.startTime}-${x.endTime})`;

function toPlacedSlot(entry, type, slot) {
  return {
    courseCode: entry.courseCode,
    type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room
  };
}

// Every meeting of every group already assigned in the draft.
export function assignedSlotsOf(draft, offeringsById, { excludeCourse = null, excludeType = null } = {}) {
  const placed = [];
  for (const entry of draft.entries ?? []) {
    const offering = offeringsById.get(String(entry.offering));
    if (!offering) continue;
    for (const type of SLOT_TYPES) {
      const group = entry[GROUP_FIELD[type]];
      if (group == null) continue;
      if (excludeCourse && String(entry.course) === String(excludeCourse) && type === excludeType) continue;
      for (const slot of slotsOfGroup(offering, type, group)) placed.push(toPlacedSlot(entry, type, slot));
    }
  }
  return placed;
}

export function findClashes(candidates, occupied) {
  const clashes = [];
  for (const a of candidates) {
    for (const b of occupied) {
      if (overlaps(a, b)) clashes.push(`${slotLabel(a)} overlaps ${slotLabel(b)}`);
    }
  }
  return [...new Set(clashes)];
}

// =====================================================================================
// Atomic seat handling (same technique as scheduleassignmentController)
// =====================================================================================

// +1 to a slot's assignedCount, only if it is still below maxCapacity.
const takeSeat = (offeringId, slot) =>
  CourseOffering.updateOne(
    { _id: offeringId, slots: { $elemMatch: { _id: slot._id, assignedCount: { $not: { $gte: slot.maxCapacity } } } } },
    { $inc: { 'slots.$.assignedCount': 1 } }
  );
// -1 to a slot's assignedCount, never below zero.
const freeSeat = (offeringId, slot) =>
  CourseOffering.updateOne(
    { _id: offeringId, slots: { $elemMatch: { _id: slot._id, assignedCount: { $gt: 0 } } } },
    { $inc: { 'slots.$.assignedCount': -1 } }
  );

// Takes one seat in every meeting of a group. All or nothing.
async function takeGroupSeats(offeringId, slots) {
  const taken = [];
  for (const slot of slots) {
    const done = await takeSeat(offeringId, slot);
    if (done.modifiedCount !== 1) {
      for (const t of taken) await freeSeat(offeringId, t);
      return false;
    }
    taken.push(slot);
  }
  return true;
}
async function freeGroupSeats(offeringId, slots) {
  for (const slot of slots) await freeSeat(offeringId, slot);
}
const retakeGroupSeats = async (offeringId, slots) => {
  for (const slot of slots) await takeSeat(offeringId, { _id: slot._id, maxCapacity: Number.MAX_SAFE_INTEGER });
};

// Keeps Registration in line with the draft, because weeklyScheduleController builds an
// advising student's calendar from the student's registrations.
export const mirrorRegistration = (studentId, entry) =>
  Registration.updateOne(
    { student: studentId, course: entry.course },
    {
      $set: {
        lectureGroup: entry.lectureGroup ?? null,
        tutorialGroup: entry.tutorialGroup ?? null,
        labGroup: entry.labGroup ?? null
      }
    },
    { upsert: true }
  );
export const removeRegistration = (studentId, courseId) =>
  Registration.deleteOne({ student: studentId, course: courseId });

// Releases every seat held by one draft entry.
export async function releaseEntrySeats(entry) {
  const offering = await CourseOffering.findById(entry.offering).lean();
  if (!offering) return;
  for (const type of SLOT_TYPES) {
    const group = entry[GROUP_FIELD[type]];
    if (group != null) await freeGroupSeats(offering._id, slotsOfGroup(offering, type, group));
  }
}

// Used by other features (e.g. an approved mandatory-course removal) to drop a course from a
// draft schedule cleanly: frees its seats, removes the entry and the registration.
export async function dropEntry(draft, courseId) {
  const entry = draft.entries.find((e) => String(e.course) === String(courseId));
  if (!entry) return false;
  draft.entries = draft.entries.filter((e) => String(e.course) !== String(courseId));
  await draft.save();
  await releaseEntrySeats(entry);
  await removeRegistration(draft.student, entry.course);
  return true;
}

// Assigns (group = number), changes (group = number) or removes (group = null) one group of a
// course in the draft. Seats and the draft stay consistent even if something fails in between.
// Returns { ok: true } or { ok: false, status, message, errors? }.
export async function changeGroup(draft, entry, type, newGroup) {
  const offering = await CourseOffering.findOne({ _id: entry.offering, status: 'published' }).lean();
  if (!offering) {
    return { ok: false, status: 409, message: `${entry.courseCode} no longer has a published offering` };
  }

  const field = GROUP_FIELD[type];
  const oldGroup = entry[field] ?? null;
  const oldSlots = oldGroup != null ? slotsOfGroup(offering, type, oldGroup) : [];
  let newSlots = [];

  if (newGroup != null) {
    newSlots = slotsOfGroup(offering, type, newGroup);
    if (!newSlots.length) {
      return { ok: false, status: 404, message: `${entry.courseCode} has no ${type} group ${newGroup} in this term` };
    }
    if (offering.slots.some((slot) => slot.type === 'lecture')) {
      if (type === 'lecture') {
        for (const childType of ['tutorial', 'lab']) {
          const childGroup = entry[GROUP_FIELD[childType]];
          if (childGroup == null) continue;
          const childSlots = slotsOfGroup(offering, childType, childGroup);
          const parentGroup = childSlots[0]?.parentGroup ?? null;
          if (childSlots.length && String(parentGroup) !== String(newGroup)) {
            return {
              ok: false,
              status: 409,
              message: `${entry.courseCode} ${childType} group ${childGroup} belongs to lecture group ${parentGroup ?? 'none'}. Remove it before selecting lecture group ${newGroup}.`
            };
          }
        }
      } else if (entry.lectureGroup != null) {
        const parentGroup = newSlots[0].parentGroup ?? null;
        if (String(parentGroup) !== String(entry.lectureGroup)) {
          return {
            ok: false,
            status: 409,
            message: `${entry.courseCode} ${type} group ${newGroup} belongs to lecture group ${parentGroup ?? 'none'}, not the selected lecture group ${entry.lectureGroup}.`
          };
        }
      }
    }
    const offerings = await loadOfferingsFor(draft);
    const occupied = assignedSlotsOf(draft, offerings, { excludeCourse: entry.course, excludeType: type });
    const clashes = findClashes(newSlots.map((s) => toPlacedSlot(entry, type, s)), occupied);
    if (clashes.length) {
      return { ok: false, status: 409, message: `Overlapping slots: ${clashes.join('; ')}`, errors: clashes };
    }
    if (!(await takeGroupSeats(offering._id, newSlots))) {
      return {
        ok: false,
        status: 409,
        message: `No capacity left in ${entry.courseCode} ${type} group ${newGroup}`
      };
    }
  }

  entry[field] = newGroup;
  try {
    await draft.save();
  } catch (err) {
    entry[field] = oldGroup;
    if (newSlots.length) await freeGroupSeats(offering._id, newSlots).catch(() => {});
    throw err;
  }

  // The draft now points at the new group, so the old group's seats can go back.
  try {
    if (oldSlots.length) await freeGroupSeats(offering._id, oldSlots);
    await mirrorRegistration(draft.student, entry);
  } catch (err) {
    console.error('Seat release / registration sync failed after a slot change:', err);
  }
  return { ok: true };
}

// Several type changes of one course in one request. If one fails, the earlier ones are undone.
export async function applyGroupChanges(draft, entry, changes) {
  const applied = [];
  for (const change of changes) {
    const old = entry[GROUP_FIELD[change.type]] ?? null;
    const result = await changeGroup(draft, entry, change.type, change.group);
    if (!result.ok) {
      for (const a of applied.reverse()) await changeGroup(draft, entry, a.type, a.old).catch(() => {});
      return result;
    }
    applied.push({ type: change.type, old });
  }
  return { ok: true };
}

// Groups of one course with remaining capacities and clashes, for the slot picker (requirement 75).
export async function describeCourseSlots(draft, entry) {
  const offering = await CourseOffering.findById(entry.offering).lean();
  if (!offering) return null;
  const offerings = await loadOfferingsFor(draft);
  const groups = {};
  for (const type of SLOT_TYPES) {
    const numbers = [...new Set(offering.slots.filter((s) => s.type === type).map((s) => Number(s.groupNumber)))].sort(
      (a, b) => a - b
    );
    const assigned = entry[GROUP_FIELD[type]] ?? null;
    const occupied = assignedSlotsOf(draft, offerings, { excludeCourse: entry.course, excludeType: type });
    groups[type] = numbers.map((n) => {
      const slots = slotsOfGroup(offering, type, n);
      const remaining = Math.min(...slots.map((s) => (s.maxCapacity ?? 0) - (s.assignedCount ?? 0)));
      return {
        groupNumber: n,
        parentGroup: slots[0].parentGroup ?? null,
        assigned: assigned === n,
        remainingCapacity: remaining,
        full: remaining <= 0,
        meetings: slots.map((s) => ({
          slotId: String(s._id),
          day: s.day,
          startTime: s.startTime,
          endTime: s.endTime,
          room: s.room,
          maxCapacity: s.maxCapacity,
          assignedCount: s.assignedCount ?? 0,
          remainingCapacity: (s.maxCapacity ?? 0) - (s.assignedCount ?? 0)
        })),
        clashes: assigned === n ? [] : findClashes(slots.map((s) => toPlacedSlot(entry, type, s)), occupied)
      };
    });
  }
  return {
    offeringId: String(offering._id),
    courseCode: entry.courseCode,
    courseName: entry.courseName,
    requiredTypes: requiredTypes(offering, entry),
    assigned: Object.fromEntries(SLOT_TYPES.map((t) => [t, entry[GROUP_FIELD[t]] ?? null])),
    groups
  };
}

// =====================================================================================
// Validation (requirement 79)
// =====================================================================================

export async function validateDraft({ student, draft, catalog }) {
  const issues = [];
  const add = (code, message, courseCode = null, severity = 'blocking', extra = {}) =>
    issues.push({ code, severity, courseCode, message, ...extra });

  const entries = draft.entries ?? [];
  if (!entries.length) add('EMPTY_SCHEDULE', 'The schedule has no courses');

  const [allCandidates, publishedByCourse, offerings] = await Promise.all([
    mandatoryCandidates(student, catalog),
    publishedOfferingsByCourse(draft),
    loadOfferingsFor(draft)
  ]);
  const { now: candidates, later } = splitMandatoryBySeason(allCandidates, draft.term);
  const selected = new Set(entries.map((e) => String(e.course)));
  const done = completedCodes(student, catalog);

  // Mandatory courses of another season: shown for information, never blocking this term.
  for (const [, { course, reason }] of later) {
    add('MANDATORY_OTHER_SEASON', outOfSeasonMandatoryMessage(course, reason, draft), course.code, 'warning');
  }

  // Missing mandatory courses
  for (const [id, { course, reason }] of candidates) {
    if (selected.has(id)) continue;
    if (publishedByCourse.has(id)) {
      add('MISSING_MANDATORY_COURSE', `${course.code} is mandatory (${reason}) but is not in the schedule`, course.code);
    } else {
      add('UNPUBLISHED_OFFERING', unpublishedMandatoryMessage(course.code, reason, draft), course.code, 'blocking', {
        mandatory: true,
        hint: UNPUBLISHED_MANDATORY_HINT
      });
    }
  }

  // Per course: offering, prerequisites, required slots, capacity
  for (const entry of entries) {
    const course = catalog.byId.get(String(entry.course));
    const offering = offerings.get(String(entry.offering));
    if (!offering || offering.status !== 'published') {
      add(
        'UNPUBLISHED_OFFERING',
        `${entry.courseCode} no longer has a published offering.`,
        entry.courseCode,
        'blocking',
        {
          mandatory: !!entry.isMandatory,
          hint: entry.isMandatory
            ? 'Ask the Administrator to publish it again, or request its removal from the mandatory list if it will not run this term.'
            : 'Ask the Administrator to publish it again, or remove the course from the schedule.'
        }
      );
      continue;
    }
    const unmet = (course?.prerequisites ?? []).filter((p) => !done.has(norm(p)));
    if (unmet.length) {
      add('PREREQUISITE_NOT_MET', `${entry.courseCode} has unmet prerequisites: ${unmet.join(', ')}`, entry.courseCode);
    }
    for (const type of requiredTypes(offering, course ?? entry)) {
      const group = entry[GROUP_FIELD[type]];
      if (group == null) {
        add('MISSING_SLOT', `${entry.courseCode} is missing a ${type} group`, entry.courseCode);
        continue;
      }
      const slots = slotsOfGroup(offering, type, group);
      if (!slots.length) {
        add('MISSING_SLOT', `${entry.courseCode} ${type} group ${group} has no scheduled slot`, entry.courseCode);
      } else if (slots.some((s) => (s.assignedCount ?? 0) > (s.maxCapacity ?? 0))) {
        add('CAPACITY_EXCEEDED', `${entry.courseCode} ${type} group ${group} is over capacity`, entry.courseCode);
      }
    }
    if (entry.lectureGroup != null && offering.slots.some((slot) => slot.type === 'lecture')) {
      for (const childType of ['tutorial', 'lab']) {
        const childGroup = entry[GROUP_FIELD[childType]];
        if (childGroup == null) continue;
        const childSlots = slotsOfGroup(offering, childType, childGroup);
        const parentGroup = childSlots[0]?.parentGroup ?? null;
        if (childSlots.length && String(parentGroup) !== String(entry.lectureGroup)) {
          add(
            'GROUP_PARENT_MISMATCH',
            `${entry.courseCode} ${childType} group ${childGroup} belongs to lecture group ${parentGroup ?? 'none'}, not the selected lecture group ${entry.lectureGroup}`,
            entry.courseCode
          );
        }
      }
    }
  }

  // Timetable clashes across the whole schedule (each pair reported once)
  const placed = assignedSlotsOf(draft, offerings);
  const reported = new Set();
  placed.forEach((a, i) =>
    placed.slice(i + 1).forEach((b) => {
      if (!overlaps(a, b)) return;
      const message = `${slotLabel(a)} overlaps ${slotLabel(b)}`;
      if (!reported.has(message)) {
        reported.add(message);
        add('TIMETABLE_CLASH', message, a.courseCode);
      }
    })
  );

  // Credit hours
  const hours = await creditSummary(student, draft);
  if (hours.overLimitBy > 0) {
    add(
      'CREDIT_HOURS_EXCEEDED',
      `${hours.selectedHours} credit hours are selected but only ${hours.totalAllowedHours} are allowed` +
        (hours.probation ? ' (probation students cannot receive extra hours)' : ' (standard allowance plus approved extra hours)')
    );
  }

  // The project in the schedule must be the one assigned with the bachelor-project action for this very term.
  const projectEntry = entries.find((entry) => entry.isBachelorProject || isProjectCourse(entry));
  if (projectEntry) {
    const year = toOfferingYear(draft.academicYear);
    const assigned = await mongoose.connection.db.collection('bachelorprojects').findOne({ student: student._id });
    const sameTerm = assigned && assigned.term === draft.term && toOfferingYear(assigned.academicYear) === year;
    if (!sameTerm) {
      add('BACHELOR_PROJECT_NOT_ASSIGNED', assigned
        ? `${projectEntry.courseCode} is assigned to this student for ${assigned.term} ${assigned.academicYear}, not ${draft.term} ${draft.academicYear}`
        : `${projectEntry.courseCode} was added as an ordinary course; the bachelor project must be added from the Bachelor project page`,
      projectEntry.courseCode, 'blocking', {
        hint: 'Remove it from this schedule. The bachelor project is added from the Bachelor project page, which checks eligibility and the Winter or Spring choice.'
      });
    }
  }

  // Requirement 60: with the bachelor project, at most four other courses (two core, two humanities), and each of
  // them is extra hours: it needs an approved extra-hours request that is settled (paid or deferred) for this term.
  if (await bachelorProjectInTerm(mongoose.connection.db, student._id, draft)) {
    const others = entries.map((entry) => catalog.byId.get(String(entry.course)) || { code: entry.courseCode, name: entry.courseName })
      .filter((course) => !isProjectCourse(course));
    const load = bachelorLoadProblems(others);
    if (load.problems.length) {
      add('BACHELOR_COURSE_LIMIT', `With the bachelor project a student may take at most ${BACHELOR_MAX_COURSES} courses (${BACHELOR_MAX_CORE} core and ${BACHELOR_MAX_HUMANITIES} humanities); this schedule has ${load.problems.join(' and ')}`);
    }
    const settled = await activeExtraHours(student, draft);
    for (const course of others) {
      if (!settled.codes.has(norm(course.code))) {
        add('BACHELOR_EXTRA_HOURS', `${course.code} is taken with the bachelor project, so it counts as extra hours: it needs an approved extra-hours request that the student has paid or deferred`, course.code, 'blocking', {
          hint: 'Submit an extra-hours request for it; once the Coordinator approves it and the student pays or defers it, this issue clears.'
        });
      }
    }
  }

  return { issues, hours };
}

// =====================================================================================
// Presentation
// =====================================================================================

export async function presentDraft(draft, student) {
  const offerings = await loadOfferingsFor(draft);
  const hours = await creditSummary(student, draft);
  return {
    id: String(draft._id),
    student: {
      id: String(student._id),
      studentId: student.studentId ?? null,
      name: student.fullName || student.name || null
    },
    academicYear: draft.academicYear,
    term: draft.term,
    status: draft.status,
    phase: phaseOf(draft.status),
    version: draft.version,
    courses: (draft.entries ?? []).map((e) => {
      const offering = offerings.get(String(e.offering));
      const required = offering ? requiredTypes(offering, e) : [];
      const groups = Object.fromEntries(SLOT_TYPES.map((t) => [t, e[GROUP_FIELD[t]] ?? null]));
      return {
        courseId: String(e.course),
        courseCode: e.courseCode,
        courseName: e.courseName,
        creditHours: e.creditHours,
        isMandatory: e.isMandatory,
        groups,
        requiredTypes: required,
        missingTypes: required.filter((t) => groups[t] == null),
        // When and where each chosen group meets (for the advisor's week preview).
        meetings: Object.fromEntries(SLOT_TYPES.filter((t) => offering && groups[t] != null).map((t) => [t,
          slotsOfGroup(offering, t, groups[t]).map((slot) => ({ day: slot.day, startTime: slot.startTime, endTime: slot.endTime, room: slot.room ?? null }))]))
      };
    }),
    creditHours: hours,
    lastSavedAt: draft.lastSavedAt ?? null,
    readyAt: draft.readyAt ?? null,
    processedAt: draft.processedAt ?? null,
    reopenReason: draft.reopenReason ?? null,
    updatedAt: draft.updatedAt,
    // Latest activity first (status changes and who made them).
    history: (draft.history ?? []).slice(-10).reverse().map((h) => ({ action: h.action, version: h.version ?? null, reason: h.reason ?? null, byName: h.byName ?? null, byRole: h.byRole ?? null, at: h.at ?? null }))
  };
}

// Flat copy of the assigned sessions in the shape of the legacy `schedule` array on the user
// (read by scheduleController.getProcessedSchedule and weeklyScheduleController).
export async function buildScheduleSnapshot(draft) {
  const offerings = await loadOfferingsFor(draft);
  const rows = [];
  for (const entry of draft.entries ?? []) {
    const offering = offerings.get(String(entry.offering));
    if (!offering) continue;
    for (const type of SLOT_TYPES) {
      const group = entry[GROUP_FIELD[type]];
      if (group == null) continue;
      for (const slot of slotsOfGroup(offering, type, group)) {
        rows.push({
          courseCode: entry.courseCode,
          courseName: entry.courseName,
          activityType: type,
          groupNumber: slot.groupNumber,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room
        });
      }
    }
  }
  return rows;
}

import Joi from 'joi';
import mongoose from 'mongoose';
import { bachelorProjectInTerm, bachelorLoadProblems, isProjectCourse, BACHELOR_MAX_COURSES, BACHELOR_MAX_CORE, BACHELOR_MAX_HUMANITIES } from '../services/advisingRules.js';
import { syncBachelorExtraHours } from '../services/bachelorExtraHours.js';

// Requirement 60: when a bachelor student's courses of the project term change, their extra-hours request follows.
async function syncBachelorCourses(student, draft, actor) {
  if (!(await bachelorProjectInTerm(mongoose.connection.db, student._id, draft))) return;
  await syncBachelorExtraHours({ studentId: student._id, season: draft.term, academicYear: draft.academicYear, courseIds: (draft.entries || []).map((entry) => entry.course), actorId: actor._id });
}
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import { loadRemovalEligibility } from '../services/mandatoryRemovalPolicy.js';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';
import * as StudentModule from '../models/Student.js';
import { Term } from '../models/Term.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import { recordWorkflowAction } from './workflowController.js';
import { buildPreferencesView } from './scheduleDraftController.js';
import { findUserByRef, userFilter, termFilter } from '../utils/resolveRef.js';
import {
  GROUP_FIELD,
  SEASONS,
  SLOT_TYPES,
  STATUS,
  phaseOf,
  isWorkflowStatus,
  applyGroupChanges,
  buildEligibilityContext,
  buildScheduleSnapshot,
  changeGroup,
  creditSummary,
  describeCourseSlots,
  eligibleCourseList,
  ineligibilityReasons,
  loadCatalog,
  mirrorRegistration,
  norm,
  plain,
  presentDraft,
  releaseEntrySeats,
  removeRegistration,
  toOfferingYear,
  unresolvedApprovals,
  unselectedSelectableMandatory,
  unpublishedMandatoryMessage,
  UNPUBLISHED_MANDATORY_HINT,
  createPublishRequest,
  createRemovalRequest,
  withdrawPublishRequest,
  withdrawRemovalRequest,
  requestStatuses,
  validateDraft
} from '../services/advisingScheduleService.js';

const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const STUDENT_ROLES = ['normal_student', 'advising_student'];
const STAFF_ROLES = ['advisor', 'coordinator'];
const normalizeRole = (role) => String(role ?? '').replace(/_/g, '-');

// An Advisor builds and changes only the schedules of the students assigned to them;
// a Coordinator can work on every advising student.
const RESTRICT_TO_ASSIGNED_ADVISOR = true;

// ---------------------------------------------------------------------------------
// Request plumbing
// ---------------------------------------------------------------------------------

const YEAR_RE = /^(\d{4})\s*[-/]\s*(\d{4})$/;
const normalizeYear = (v) => {
  const m = YEAR_RE.exec(String(v ?? '').trim());
  return m && Number(m[2]) === Number(m[1]) + 1 ? `${m[1]}/${m[2]}` : null;
};

// The signed-in Advisor / Coordinator (same identity sources as the other controllers).
async function loadActor(req, res) {
  const ref = req.user?.id || req.user?._id || req.get('x-user-id') || req.query.viewerId;
  if (!ref) {
    res.status(401).json({ message: 'Authentication required' });
    return null;
  }
  const actor = await findUserByRef(ref, {}, { role: 1, name: 1, fullName: 1, email: 1 });
  if (!actor) {
    res.status(401).json({ message: 'Requester not found' });
    return null;
  }
  if (!STAFF_ROLES.includes(normalizeRole(actor.role))) {
    res.status(403).json({ message: 'Only Advisors and Coordinators can manage advising schedules' });
    return null;
  }
  return actor;
}

async function loadStudent(req, res, actor) {
  const filter = userFilter(req.params.studentId);
  if (!filter) {
    res.status(400).json({ message: 'Invalid student id' });
    return null;
  }
  const student = await Student.findOne({
    ...filter,
    role: { $in: STUDENT_ROLES },
    studentType: 'advising'
  });
  if (!student) {
    res.status(404).json({ message: 'Advising student not found' });
    return null;
  }
  if (
    RESTRICT_TO_ASSIGNED_ADVISOR &&
    normalizeRole(actor.role) === 'advisor' &&
    String(student.assignedAdvisor ?? '') !== String(actor._id)
  ) {
    res.status(403).json({ message: 'You can only build the schedules of the students assigned to you.' });
    return null;
  }
  return student;
}

// Chooses the term from { termId } (id or "2027-2028-Fall"), from { academicYear, term }, or
// falls back to the term in progress / the next upcoming one.
async function resolveTerm(source = {}) {
  const fail = (status, message) => ({ error: { status, message } });
  if (source.termId) {
    const ref = String(source.termId).trim().replace(/^(\d{4})\s*\/\s*(\d{4})/, '$1-$2');
    const filter = termFilter(ref);
    if (!filter) return fail(400, 'Use a term id or the form 2027-2028-Fall');
    const doc = await Term.findOne(filter).lean();
    if (!doc) return fail(404, 'Academic Term not found');
    return { academicYear: toOfferingYear(doc.academicYear), term: doc.season };
  }
  if (source.academicYear || source.term) {
    const year = normalizeYear(source.academicYear);
    if (!year) return fail(400, 'academicYear must look like 2027-2028 (or 2027/2028)');
    if (!SEASONS.includes(source.term)) return fail(400, `term must be one of ${SEASONS.join(', ')}`);
    return { academicYear: year, term: source.term };
  }
  const now = new Date();
  const doc =
    (await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 }).lean()) ??
    (await Term.findOne({ termStart: { $gt: now } }).sort({ termStart: 1 }).lean());
  if (!doc) return fail(400, 'Choose a term: send termId, or academicYear and term');
  return { academicYear: toOfferingYear(doc.academicYear), term: doc.season };
}

// The student's schedule draft: ?draftId=, else the one for ?termId= (or ?academicYear=&term=), else the latest.
async function loadDraft(req, res, student) {
  // The page sends draftId for every action, so it always works on the schedule being viewed,
  // not on the student's newest one.
  if (req.query.draftId) {
    const draftId = String(req.query.draftId);
    const found = /^[a-f\d]{24}$/i.test(draftId)
      ? await ScheduleDraft.findOne({ _id: draftId, student: student._id })
      : null;
    if (!found) {
      res.status(404).json({ message: 'That schedule was not found for this student.' });
      return null;
    }
    return found;
  }
  const filter = { student: student._id };
  if (req.query.termId || req.query.academicYear || req.query.term) {
    const chosen = await resolveTerm(req.query);
    if (chosen.error) {
      res.status(chosen.error.status).json({ message: chosen.error.message });
      return null;
    }
    filter.academicYear = chosen.academicYear;
    filter.term = chosen.term;
  }
  const draft = await ScheduleDraft.findOne(filter).sort({ createdAt: -1 });
  if (!draft) {
    res.status(404).json({ message: 'This student has no schedule draft yet. Create one first.' });
    return null;
  }
  return draft;
}

// Wraps a handler: signed-in staff -> advising student -> draft (-> must still be a Draft when editing).
const route =
  (handler, { needDraft = true, edit = false } = {}) =>
  async (req, res, next) => {
    try {
      const actor = await loadActor(req, res);
      if (!actor) return;
      const student = await loadStudent(req, res, actor);
      if (!student) return;
      let draft = null;
      if (needDraft) {
        draft = await loadDraft(req, res, student);
        if (!draft) return;
        if (edit && phaseOf(draft.status) !== 'draft') {
          return res.status(409).json({
            message:
              phaseOf(draft.status) === 'processed'
                ? 'This schedule is processed. Reopen it (with a reason) before changing it.'
                : 'This schedule is Ready for Student Review and can no longer be edited.',
            status: draft.status
          });
        }
      }
      await handler({ req, res, actor, student, draft });
    } catch (err) {
      if (err?.name === 'VersionError') {
        return res.status(409).json({ message: 'The schedule was changed by someone else. Reload it and try again.' });
      }
      if (err?.code === 11000) {
        return res.status(409).json({ message: 'A schedule already exists for this student and term' });
      }
      next(err);
    }
  };

const bad = (res, error) => res.status(400).json({ message: error.message });
const findEntry = (draft, code) => draft.entries.find((e) => norm(e.courseCode) === norm(code));
const staffSnapshot = (actor) => ({
  by: actor._id,
  byName: actor.fullName || actor.name || null,
  byEmail: actor.email || null,
  byRole: actor.role || null
});

async function respond(res, status, draft, student, extra = {}) {
  res.status(status).json({ draft: await presentDraft(draft, plain(student)), ...extra });
}

// Moves the draft to a new status and records it everywhere the status is read from.
export async function transition({ student, draft, actor, action, toStatus, reason }) {
  const auditAction = action === 'Schedule Processed' || action === 'Schedule Reopened';
  if (auditAction && (!student.studentId || !(actor.fullName || actor.name) ||
      !/^[^@\s]+@guc\.edu\.eg$/i.test(actor.email || '') || !actor.role)) {
    const error = new Error('A student ID and the staff member’s name, GUC email, and role are required to record schedule history.');
    error.status = 409;
    throw error;
  }
  draft.status = toStatus;
  draft.updatedBy = actor._id;
  const activityKey = auditAction ? new mongoose.Types.ObjectId() : null;
  draft.history.push({ action, version: draft.version, reason: reason ?? undefined, ...staffSnapshot(actor),
    ...(auditAction ? { activityKey, studentId: student.studentId, studentName: student.fullName || student.name || null } : {}) });
  // The action and its audit snapshot are committed in one schedule document.
  // The history page can recover a missed activity copy using activityKey.
  await draft.save();
  if (isWorkflowStatus(toStatus)) {
        await recordWorkflowAction({ student, action, toStatus, performedBy: actor._id, reason,
          scheduleVersion: draft.version > 0 ? draft.version : null, scheduleActivityKey: activityKey,
          scheduleStaffSnapshot: auditAction ? { name: actor.fullName || actor.name, email: actor.email, role: actor.role } : null });
  }
  await Student.updateOne({ _id: student._id }, { $set: { scheduleStatus: toStatus } });
}

// ---------------------------------------------------------------------------------
// Req 62: create an open draft schedule (shows the student's scheduling preferences)
// POST /api/advising-schedules/students/:studentId
// body (all optional): { termId } or { academicYear, term }
// ---------------------------------------------------------------------------------
export const createDraft = route(
  async ({ req, res, actor, student }) => {
    const chosen = await resolveTerm(req.body ?? {});
    if (chosen.error) return res.status(chosen.error.status).json({ message: chosen.error.message });

    const existing = await ScheduleDraft.findOne({
      student: student._id,
      academicYear: chosen.academicYear,
      term: chosen.term
    });
    if (existing) {
      return res.status(409).json({
        message: `A schedule already exists for ${chosen.term} ${chosen.academicYear} (status: ${existing.status})`,
        draftId: String(existing._id),
        status: existing.status
      });
    }

    const draft = await ScheduleDraft.create({
      student: student._id,
      academicYear: chosen.academicYear,
      term: chosen.term,
      status: STATUS.DRAFT,
      createdBy: actor._id,
      updatedBy: actor._id,
      history: [{ action: 'Draft Created', version: 0, ...staffSnapshot(actor) }]
    });
    await Student.updateOne({ _id: student._id }, { $set: { scheduleStatus: STATUS.DRAFT } });
    if (isWorkflowStatus(STATUS.DRAFT)) {
      await recordWorkflowAction({
        student,
        action: 'Draft Created',
        toStatus: STATUS.DRAFT,
        performedBy: actor._id
      });
    }

    // Preferences are optional: a student who submitted none still gets a draft.
    const { preferences, hasSubmitted } = buildPreferencesView(plain(student));
    await respond(res, 201, draft, student, { preferences, hasSubmitted });
  },
  { needDraft: false }
);

// GET /api/advising-schedules/students/:studentId   -> open the current draft (continue editing, req 74)
export const getDraft = route(async ({ res, student, draft }) => {
  const { preferences, hasSubmitted } = buildPreferencesView(plain(student));
  await respond(res, 200, draft, student, { preferences, hasSubmitted });
});

// GET /api/advising-schedules/students/:studentId/drafts   -> every schedule of the student (all terms)
export const listDrafts = route(
  async ({ res, student }) => {
    const drafts = await ScheduleDraft.find({ student: student._id }).sort({ createdAt: -1 }).lean();
    res.json({
      drafts: drafts.map((d) => ({
        id: String(d._id),
        academicYear: d.academicYear,
        term: d.term,
        status: d.status,
        version: d.version,
        courseCount: d.entries.length,
        lastSavedAt: d.lastSavedAt ?? null,
        updatedAt: d.updatedAt
      }))
    });
  },
  { needDraft: false }
);

// ---------------------------------------------------------------------------------
// Req 63: select the mandatory courses
// GET  .../mandatory-courses   candidates (failed / unattended, minus approved removals)
// POST .../mandatory-courses   body { courseCodes: [...] } or { all: true }
// ---------------------------------------------------------------------------------
export const getMandatoryCourses = route(async ({ res, actor, student, draft }) => {
  const catalog = await loadCatalog();
  const ctx = await buildEligibilityContext({ student: plain(student), draft, catalog });
  const hours = await creditSummary(plain(student), draft);
  res.json({
    mandatoryCourses: [...ctx.candidates.entries()].map(([id, { course, reason }]) => ({
      courseId: id,
      code: course.code,
      name: course.name,
      creditHours: course.creditHours ?? course.credits ?? 0,
      reason,
      selected: ctx.inDraft.has(id),
      offeredInTerm: ctx.offeringByCourse.has(id)
    })),
    creditHours: hours,
    removalEligibility: await loadRemovalEligibility(plain(student), { terms: [{ academicYear: draft.academicYear, season: draft.term }] }),
    requests: {
      viewerRole: normalizeRole(actor.role),
      byCourse: await requestStatuses(plain(student), draft, catalog)
    }
  });
});

// ---------------------------------------------------------------------------------
// Help requests for a mandatory course that has no published offering
// POST .../request-publish   body { courseCode, note? }    -> Administrator
// POST .../request-removal   body { courseCode, reason }   -> Coordinator (Advisors only, req 64)
// ---------------------------------------------------------------------------------
const publishRequestSchema = Joi.object({
  courseCode: Joi.string().trim().min(1).required(),
  note: Joi.string().trim().max(500).allow('')
});
const removalRequestSchema = Joi.object({
  courseCode: Joi.string().trim().min(1).required(),
  reason: Joi.string().trim().min(5).max(500).required(),
  reasonType: Joi.string().valid('first-makeup', 'second-makeup', 'deferral-157-hours', 'deferral-restricted-courses').required()
});

// The course must be one of the student's mandatory courses (or already in the draft) and must
// really lack a published offering in the draft's term.
async function findCourseWithoutOffering({ student, draft, code }) {
  const catalog = await loadCatalog();
  const ctx = await buildEligibilityContext({ student: plain(student), draft, catalog });
  const candidate = [...ctx.candidates.entries()].find(([, c]) => norm(c.course.code) === norm(code));
  const entry = findEntry(draft, code);
  const course = candidate?.[1].course ?? (entry ? catalog.byId.get(String(entry.course)) : null);
  if (!course) {
    return { error: { status: 400, message: `${code} is not a mandatory course for this student or part of the schedule` } };
  }
  if (ctx.offeringByCourse.has(String(course._id))) {
    return { error: { status: 409, message: `${course.code} already has a published offering for ${draft.term} ${draft.academicYear}. Reload the page.` } };
  }
  return { course, mandatory: !!candidate || !!entry?.isMandatory };
}

export const requestOfferingPublish = route(async ({ req, res, actor, student, draft }) => {
  const { value, error } = publishRequestSchema.validate(req.body);
  if (error) return bad(res, error);
  const found = await findCourseWithoutOffering({ student, draft, code: value.courseCode });
  if (found.error) return res.status(found.error.status).json({ message: found.error.message });
  const { created, request } = await createPublishRequest({
    course: found.course,
    student,
    draft,
    actor,
    note: value.note
  });
  res.status(created ? 201 : 200).json({
    message: created
      ? `The Administrator has been asked to publish ${found.course.code} for ${draft.term} ${draft.academicYear}.`
      : `A request to publish ${found.course.code} for ${draft.term} ${draft.academicYear} is already pending.`,
    created,
    requestId: String(request._id)
  });
});

export const requestMandatoryRemoval = route(async ({ req, res, actor, student, draft }) => {
  if (normalizeRole(actor.role) !== 'advisor') {
    return res.status(403).json({ message: 'Only an Advisor can request the removal of a mandatory course.' });
  }
  const { value, error } = removalRequestSchema.validate(req.body);
  if (error) return bad(res, error);
  const found = await findCourseWithoutOffering({ student, draft, code: value.courseCode });
  if (found.error) return res.status(found.error.status).json({ message: found.error.message });
  if (!found.mandatory) {
    return res.status(400).json({ message: `${found.course.code} is not a mandatory course. Remove it from the schedule instead.` });
  }
  const result = await createRemovalRequest({ course: found.course, student, draft, actor, reason: value.reason, reasonType: value.reasonType });
  if (result.error) return res.status(result.error.status).json({ message: result.error.message });
  res.status(201).json({
    message: `The Coordinator has been asked to remove ${found.course.code} from the mandatory courses.`,
    requestId: String(result.request._id)
  });
});

// Withdraw a request that has not been decided yet. These do not need the course to still lack an
// offering (it may have been published since), so the course is looked up by code only.
// POST .../withdraw-publish   body { courseCode }   -> Administrator request
// POST .../withdraw-removal   body { courseCode }   -> Coordinator request (Advisors only)
const withdrawSchema = Joi.object({ courseCode: Joi.string().trim().min(1).required() });

async function courseByCode(code) {
  const catalog = await loadCatalog();
  return catalog.byCode.get(norm(code)) ?? null;
}

export const withdrawOfferingPublish = route(async ({ req, res, actor, student, draft }) => {
  const { value, error } = withdrawSchema.validate(req.body);
  if (error) return bad(res, error);
  const course = await courseByCode(value.courseCode);
  if (!course) return res.status(404).json({ message: `${value.courseCode} was not found` });
  const result = await withdrawPublishRequest({ course, student, draft, actor });
  if (result.error) return res.status(result.error.status).json({ message: result.error.message });
  res.json({
    message: `Your request to publish ${course.code} was withdrawn.`,
    cancelled: result.cancelled
  });
});

export const withdrawMandatoryRemoval = route(async ({ req, res, actor, student, draft }) => {
  if (normalizeRole(actor.role) !== 'advisor') {
    return res.status(403).json({ message: 'Only an Advisor can withdraw a removal request.' });
  }
  const { value, error } = withdrawSchema.validate(req.body);
  if (error) return bad(res, error);
  const course = await courseByCode(value.courseCode);
  if (!course) return res.status(404).json({ message: `${value.courseCode} was not found` });
  const result = await withdrawRemovalRequest({ course, student, draft, actor });
  if (result.error) return res.status(result.error.status).json({ message: result.error.message });
  res.json({ message: `Your request to remove ${course.code} was withdrawn.` });
});

const selectMandatorySchema = Joi.object({
  courseCodes: Joi.array().items(Joi.string().trim().min(1)).min(1),
  all: Joi.boolean()
}).or('courseCodes', 'all');

export const selectMandatoryCourses = route(
  async ({ req, res, actor, student, draft }) => {
    const { value, error } = selectMandatorySchema.validate(req.body, { abortEarly: false });
    if (error) return bad(res, error);

    const catalog = await loadCatalog();
    const ctx = await buildEligibilityContext({ student: plain(student), draft, catalog });
    const byCode = new Map([...ctx.candidates.entries()].map(([id, c]) => [norm(c.course.code), { id, ...c }]));

    const wanted = value.all ? [...byCode.keys()] : value.courseCodes.map(norm);
    const errors = []; // invalid request: the course is not mandatory for this student
    const skipped = []; // valid request, but the course cannot be scheduled yet (no published offering)
    const toAdd = [];
    for (const code of [...new Set(wanted)]) {
      const candidate = byCode.get(code);
      if (!candidate) {
        errors.push(`${code} is not a mandatory course for this student`);
        continue;
      }
      if (ctx.inDraft.has(candidate.id)) continue; // already selected
      const offering = ctx.offeringByCourse.get(candidate.id);
      if (!offering) {
        skipped.push({
          code: candidate.course.code,
          reason: 'NO_PUBLISHED_OFFERING',
          message: `${unpublishedMandatoryMessage(candidate.course.code, candidate.reason, draft)} ${UNPUBLISHED_MANDATORY_HINT}`
        });
        continue;
      }
      toAdd.push({ candidate, offering });
    }
    if (errors.length) {
      return res.status(400).json({ message: errors.join('; '), errors });
    }
    // Requirement 60: with the bachelor project, at most four other courses (two core and two humanities).
    if (toAdd.length && await bachelorProjectInTerm(mongoose.connection.db, student._id, draft)) {
      const current = (draft.entries || []).map((entry) => catalog.byId.get(String(entry.course))).filter(Boolean);
      const load = bachelorLoadProblems([...current, ...toAdd.map((x) => x.candidate.course)]);
      if (load.problems.length) {
        return res.status(409).json({
          message: `With the bachelor project a student may take at most ${BACHELOR_MAX_COURSES} courses (${BACHELOR_MAX_CORE} core and ${BACHELOR_MAX_HUMANITIES} humanities). Adding ${toAdd.map((x) => x.candidate.course.code).join(', ')} would make ${load.problems.join(' and ')}.`
        });
      }
    }
    // Nothing could be added and something was skipped: report it instead of a silent 200.
    if (!toAdd.length && skipped.length) {
      return res.status(409).json({
        message: `No course was added: ${skipped.length} mandatory course(s) have no published offering`,
        errors: skipped.map((s) => s.message),
        skipped
      });
    }

    for (const { candidate, offering } of toAdd) {
      draft.entries.push({
        course: candidate.course._id,
        courseCode: candidate.course.code,
        courseName: candidate.course.name,
        creditHours: candidate.course.creditHours ?? candidate.course.credits ?? 0,
        offering: offering._id,
        isMandatory: true,
        addedBy: actor._id
      });
    }
    draft.updatedBy = actor._id;
    await draft.save();
    for (const { candidate } of toAdd) {
      await mirrorRegistration(student._id, findEntry(draft, candidate.course.code));
    }

    const remaining = [...ctx.candidates.entries()]
      .filter(([id]) => !draft.entries.some((e) => String(e.course) === id))
      .map(([, c]) => c.course.code);
    await syncBachelorCourses(student, draft, actor);
    await respond(res, 200, draft, student, {
      added: toAdd.map((x) => x.candidate.course.code),
      skipped,
      remainingMandatory: remaining
    });
  },
  { edit: true }
);

// ---------------------------------------------------------------------------------
// Req 70: other courses the student is eligible to take in the selected term
// GET .../eligible-courses?q=&courseType=
// ---------------------------------------------------------------------------------
export const getEligibleCourses = route(async ({ req, res, student, draft }) => {
  const catalog = await loadCatalog();
  const ctx = await buildEligibilityContext({ student: plain(student), draft, catalog });
  const q = req.query.q ? String(req.query.q).toLowerCase() : '';
  const matches = (c) => !q || `${c.code} ${c.name}`.toLowerCase().includes(q);

  let courses = eligibleCourseList(ctx, catalog);
  if (req.query.courseType) courses = courses.filter((c) => c.courseType === req.query.courseType);
  courses = courses.filter(matches);

  // Why every other course is left out (skips courses already completed or already in the draft).
  const notEligible = catalog.all
    .map((c) => ({ code: c.code, name: c.name, reasons: ineligibilityReasons(c, ctx) }))
    .filter((c) => c.reasons.length)
    .filter((c) => !c.reasons.includes('it is already completed') && !c.reasons.includes('it is already in the draft schedule'))
    .filter(matches)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));

  res.json({
    academicYear: draft.academicYear,
    term: draft.term,
    count: courses.length,
    courses,
    publishedOfferingCount: ctx.offeringByCourse.size,
    notEligible,
    unselectedMandatory: unselectedSelectableMandatory(ctx),
    creditHours: await creditSummary(plain(student), draft)
  });
});

// ---------------------------------------------------------------------------------
// Req 71: add an eligible non-mandatory course
// POST .../courses   body { courseCode }
// ---------------------------------------------------------------------------------
const addCourseSchema = Joi.object({ courseCode: Joi.string().trim().min(1).max(20).required() });

export const addCourse = route(
  async ({ req, res, actor, student, draft }) => {
    const { value, error } = addCourseSchema.validate(req.body, { abortEarly: false });
    if (error) return bad(res, error);

    const catalog = await loadCatalog();
    const course = catalog.byCode.get(norm(value.courseCode));
    if (!course) return res.status(404).json({ message: 'Course not found in the catalogue' });

    const s = plain(student);
    const ctx = await buildEligibilityContext({ student: s, draft, catalog });

    if (ctx.candidates.has(String(course._id))) {
      return res.status(400).json({
        message: `${course.code} is a mandatory course. Select it with the mandatory-courses endpoint.`
      });
    }
    // Mandatory courses are selected first.
    const pending = unselectedSelectableMandatory(ctx);
    if (pending.length) {
      return res.status(409).json({
        message: `Select the mandatory courses first: ${pending.join(', ')}`,
        unselectedMandatory: pending
      });
    }
    const reasons = ineligibilityReasons(course, ctx);
    if (reasons.length) {
      return res.status(400).json({ message: `${course.code} cannot be added: ${reasons.join('; ')}`, errors: reasons });
    }

    // Requirement 60: with the bachelor project, at most four other courses (two core and two humanities).
    if (!isProjectCourse(course) && await bachelorProjectInTerm(mongoose.connection.db, student._id, draft)) {
      const current = (draft.entries || []).map((entry) => catalog.byId.get(String(entry.course))).filter(Boolean);
      const load = bachelorLoadProblems([...current, course]);
      if (load.problems.length) {
        return res.status(409).json({
          message: `${course.code} cannot be added: with the bachelor project a student may take at most ${BACHELOR_MAX_COURSES} courses (${BACHELOR_MAX_CORE} core and ${BACHELOR_MAX_HUMANITIES} humanities). Adding it would make ${load.problems.join(' and ')}.`
        });
      }
    }

    // Mandatory courses consume the allowed hours; anything beyond needs approved extra hours.
    const hours = await creditSummary(s, draft);
    const courseHours = course.creditHours ?? course.credits ?? 0;
    if (hours.selectedHours + courseHours > hours.totalAllowedHours) {
      const why = hours.probation
        ? 'Probation students cannot receive extra hours.'
        : hours.mandatoryConsumesAllHours
          ? 'The mandatory courses already use all allowed hours; approved extra hours are required.'
          : 'Approved extra hours are required.';
      return res.status(409).json({
        message:
          `${course.code} (${courseHours} h) does not fit: ${hours.selectedHours} of ${hours.totalAllowedHours} ` +
          `allowed hours are already selected. ${why}`,
        creditHours: hours
      });
    }

    // Link an addition only when a single settled request in this term names the course.
    const requests = await ExtraHoursRequest.find({ student: student._id, decision: 'approved',
      'term.season': draft.term, 'term.academicYear': { $in: [draft.academicYear, String(draft.academicYear).replace('/', '-')] } }).lean();
    const requestIds = requests.filter(request => (request.courses || []).some(item => norm(item.code) === norm(course.code)))
      .map(request => String(request._id));
    const charges = requestIds.length ? await ExtraHoursFinancialRecord.find({ student: student._id, requestId: { $in: requestIds },
      status: { $in: ['Paid', 'Deferred to Next Installment'] } }).lean() : [];
    const linkedIds = [...new Set(charges.filter(charge => (charge.courses || []).some(item => norm(item.courseCode) === norm(course.code))).map(charge => charge.requestId))];

    draft.entries.push({
      extraHoursRequestId: linkedIds.length === 1 ? linkedIds[0] : null,
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: courseHours,
      offering: ctx.offeringByCourse.get(String(course._id))._id,
      isMandatory: false,
      addedBy: actor._id
    });
    draft.updatedBy = actor._id;
    await draft.save();
    await mirrorRegistration(student._id, findEntry(draft, course.code));
    await syncBachelorCourses(student, draft, actor);
    await respond(res, 201, draft, student);
  },
  { edit: true }
);

// ---------------------------------------------------------------------------------
// Req 72: remove a non-mandatory course (frees every seat it holds)
// DELETE .../courses/:courseCode
// ---------------------------------------------------------------------------------
export const removeCourse = route(
  async ({ req, res, actor, student, draft }) => {
    const entry = findEntry(draft, req.params.courseCode);
    if (!entry) return res.status(404).json({ message: 'That course is not in the draft schedule' });
    if (entry.isMandatory) {
      return res.status(409).json({
        message: `${entry.courseCode} is mandatory and cannot be removed. Request its removal and wait for the Coordinator's approval.`
      });
    }
    const removed = plain(entry);
    draft.entries = draft.entries.filter((e) => norm(e.courseCode) !== norm(removed.courseCode));
    draft.updatedBy = actor._id;
    await draft.save();
    await releaseEntrySeats(removed);
    await removeRegistration(student._id, removed.course);
    await syncBachelorCourses(student, draft, actor);
    await respond(res, 200, draft, student, { removed: removed.courseCode });
  },
  { edit: true }
);

// ---------------------------------------------------------------------------------
// Req 73: selected / allowed / extra / remaining credit hours
// GET .../credit-hours
// ---------------------------------------------------------------------------------
export const getCreditHours = route(async ({ res, student, draft }) => {
  res.json({
    creditHours: await creditSummary(plain(student), draft),
    courses: draft.entries.map((e) => ({
      courseCode: e.courseCode,
      courseName: e.courseName,
      creditHours: e.creditHours,
      isMandatory: e.isMandatory
    }))
  });
});

// ---------------------------------------------------------------------------------
// Req 74: save an incomplete schedule as a draft and continue later
// POST .../save   (every edit is already stored; this stamps the save and reports what is left)
// ---------------------------------------------------------------------------------
export const saveDraft = route(
  async ({ res, actor, student, draft }) => {
    draft.lastSavedAt = new Date();
    draft.updatedBy = actor._id;
    await draft.save();
    const { issues } = await validateDraft({ student: plain(student), draft, catalog: await loadCatalog() });
    await respond(res, 200, draft, student, {
      message: 'Draft saved. You can continue editing it later.',
      complete: issues.length === 0,
      outstandingIssues: issues.length
    });
  },
  { edit: true }
);

// ---------------------------------------------------------------------------------
// Req 75: available lecture / tutorial / lab slots of a chosen course, with remaining capacity
// GET .../courses/:courseCode/slots
// ---------------------------------------------------------------------------------
export const getCourseSlots = route(async ({ req, res, student, draft }) => {
  let entry = findEntry(draft, req.params.courseCode);
  if (!entry && req.query.preview === 'true') {
    const catalog = await loadCatalog();
    const course = catalog.byCode.get(norm(req.params.courseCode));
    if (!course) return res.status(404).json({ message: 'Course not found in the catalogue' });

    const eligibility = await buildEligibilityContext({ student: plain(student), draft, catalog });
    const eligible = eligibleCourseList(eligibility, catalog)
      .some((candidate) => candidate.id === String(course._id));
    if (!eligible) {
      return res.status(409).json({ message: `${course.code} is no longer eligible for this schedule` });
    }

    const offering = eligibility.offeringByCourse.get(String(course._id));
    if (!offering) return res.status(404).json({ message: 'The course offering no longer exists' });
    entry = {
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      offering: offering._id,
      lectureGroup: null,
      tutorialGroup: null,
      labGroup: null
    };
  }
  if (!entry) return res.status(404).json({ message: 'Add the course to the draft schedule first' });
  const slots = await describeCourseSlots(draft, entry);
  if (!slots) return res.status(404).json({ message: 'The course offering no longer exists' });
  res.json(slots);
});

// ---------------------------------------------------------------------------------
// Req 76 / 77 / 78: assign, change and remove a slot group
//   PUT    .../courses/:courseCode/slots   body { lectureGroup?, tutorialGroup?, labGroup? }  (assign)
//   PATCH  .../courses/:courseCode/slots   same body                                           (change)
//   DELETE .../courses/:courseCode/slots/:type                                                 (remove)
// A group can meet several times a week; every meeting is assigned together. Overlaps are
// refused and seats are taken / returned atomically per meeting.
// ---------------------------------------------------------------------------------
const groupNumber = () => Joi.number().integer().min(1);
const slotsBodySchema = Joi.object({
  lectureGroup: groupNumber(),
  tutorialGroup: groupNumber(),
  labGroup: groupNumber()
}).min(1);

const changesFrom = (body) =>
  SLOT_TYPES.filter((t) => body[GROUP_FIELD[t]] !== undefined).map((t) => ({ type: t, group: body[GROUP_FIELD[t]] }));

function slotHandler(mode) {
  return route(
    async ({ req, res, actor, student, draft }) => {
      const { value, error } = slotsBodySchema.validate(req.body, { abortEarly: false });
      if (error) return bad(res, error);

      const entry = findEntry(draft, req.params.courseCode);
      if (!entry) return res.status(404).json({ message: 'Add the course to the draft schedule first' });

      const changes = changesFrom(value);
      const errors = [];
      for (const { type, group } of changes) {
        const current = entry[GROUP_FIELD[type]] ?? null;
        if (mode === 'assign' && current != null) {
          errors.push(`${type} is already assigned (group ${current}). Use the change endpoint (PATCH) instead`);
        }
        if (mode === 'change') {
          if (current == null) errors.push(`No ${type} group is assigned yet. Use the assign endpoint (PUT) first`);
          else if (current === group) errors.push(`${type} group ${group} is already assigned`);
        }
      }
      if (errors.length) return res.status(409).json({ message: errors.join('; '), errors });

      const result = await applyGroupChanges(draft, entry, changes);
      if (!result.ok) {
        return res.status(result.status).json({ message: result.message, ...(result.errors ? { errors: result.errors } : {}) });
      }
      draft.updatedBy = actor._id;
      await draft.save();
      await respond(res, 200, draft, student, { slots: await describeCourseSlots(draft, entry) });
    },
    { edit: true }
  );
}
export const assignSlots = slotHandler('assign');
export const changeSlots = slotHandler('change');

export const removeSlot = route(
  async ({ req, res, actor, student, draft }) => {
    const type = String(req.params.type ?? '').toLowerCase();
    if (!SLOT_TYPES.includes(type)) {
      return res.status(400).json({ message: `type must be one of ${SLOT_TYPES.join(', ')}` });
    }
    const entry = findEntry(draft, req.params.courseCode);
    if (!entry) return res.status(404).json({ message: 'That course is not in the draft schedule' });
    if (entry[GROUP_FIELD[type]] == null) {
      return res.status(409).json({ message: `No ${type} group is assigned for ${entry.courseCode}` });
    }
    const result = await changeGroup(draft, entry, type, null);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    draft.updatedBy = actor._id;
    await draft.save();
    await respond(res, 200, draft, student, { slots: await describeCourseSlots(draft, entry) });
  },
  { edit: true }
);

// ---------------------------------------------------------------------------------
// Req 79: every validation issue of the draft
// GET .../validation
// ---------------------------------------------------------------------------------
export const getValidation = route(async ({ res, actor, student, draft }) => {
  const catalog = await loadCatalog();
  const { issues, hours } = await validateDraft({ student: plain(student), draft, catalog });
  const blocking = issues.filter((i) => i.severity === 'blocking');
  res.json({
    status: draft.status,
    valid: blocking.length === 0,
    issueCount: issues.length,
    issues,
    creditHours: hours,
    requests: {
      viewerRole: normalizeRole(actor.role),
      byCourse: await requestStatuses(plain(student), draft, catalog)
    }
  });
});

// ---------------------------------------------------------------------------------
// Req 80: mark a completed, valid schedule as Ready for Student Review
// POST .../ready
// ---------------------------------------------------------------------------------
export const markReady = route(async ({ res, actor, student, draft }) => {
  if (phaseOf(draft.status) !== 'draft') {
    return res.status(409).json({ message: `The schedule is already ${draft.status}`, status: draft.status });
  }
  const { issues } = await validateDraft({ student: plain(student), draft, catalog: await loadCatalog() });
  const blocking = issues.filter((i) => i.severity === 'blocking');
  if (blocking.length) {
    return res.status(409).json({
      message: `The schedule is not complete: ${blocking.length} blocking issue(s) remain`,
      issues: blocking
    });
  }
  draft.readyAt = new Date();
  await transition({ student, draft, actor, action: 'Marked Ready for Student Review', toStatus: STATUS.READY });
  // Read-only copy for the legacy schedule endpoint the student uses.
  await Student.updateOne({ _id: student._id }, { $set: { schedule: await buildScheduleSnapshot(draft) } });
  await notifyAdvisingStudent(student._id, {
    type: NT.SCHEDULE_REVIEW,
    title: 'Your schedule is ready for review',
    message: 'Your advisor has finished your schedule and marked it ready for your review. You can now view it.'
  });
  await respond(res, 200, draft, student, { message: 'The schedule is now visible to the student for review' });
});

// ---------------------------------------------------------------------------------
// Req 81: process a valid schedule
// POST .../process
// ---------------------------------------------------------------------------------
export const processSchedule = route(async ({ res, actor, student, draft }) => {
  if (phaseOf(draft.status) === 'processed') {
    return res.status(409).json({ message: 'The schedule is already processed', status: draft.status });
  }
  const s = plain(student);
  const { issues } = await validateDraft({ student: s, draft, catalog: await loadCatalog() });
  const blocking = issues.filter((i) => i.severity === 'blocking');
  if (blocking.length) {
    return res.status(409).json({ message: `The schedule is not valid: ${blocking.length} blocking issue(s)`, issues: blocking });
  }
  // Requirement 81: processing is blocked only by blocking validation issues (above), pending slot-change
  // requests and unresolved approvals or payment choices. The allowance does not have to be filled.
  const problems = await unresolvedApprovals(s);
  if (problems.length) {
    // Short headline; each reason is listed once in `errors` (clients show them under the headline).
    return res.status(409).json({
      message: `The schedule cannot be processed yet. ${problems.length === 1 ? '1 item needs' : `${problems.length} items need`} attention:`,
      errors: problems
    });
  }

  draft.version += 1;
  draft.processedAt = new Date();
  draft.processedBy = actor._id;
  await transition({ student, draft, actor, action: 'Schedule Processed', toStatus: STATUS.PROCESSED });
  await Student.updateOne({ _id: student._id }, { $set: { schedule: await buildScheduleSnapshot(draft) } });
  await notifyAdvisingStudent(student._id, {
    type: NT.SCHEDULE_PROCESSED,
    title: 'Your schedule has been processed',
    message: 'Your schedule has been processed. You can now view and download it.'
  });
  await respond(res, 200, draft, student, { message: 'The schedule is processed. The student can view and download it.' });
});

// ---------------------------------------------------------------------------------
// Req 82: reopen a processed schedule (reason required)
// POST .../reopen   body { reason }
// ---------------------------------------------------------------------------------
const reopenSchema = Joi.object({ reason: Joi.string().trim().min(3).max(500).required() });

export const reopenSchedule = route(async ({ req, res, actor, student, draft }) => {
  const { value, error } = reopenSchema.validate(req.body, { abortEarly: false });
  if (error) return res.status(400).json({ message: `A reason is required to reopen a schedule (${error.message})` });
  if (phaseOf(draft.status) !== 'processed') {
    return res.status(409).json({ message: 'Only a processed schedule can be reopened', status: draft.status });
  }

  draft.reopenedAt = new Date();
  draft.reopenReason = value.reason;
  draft.readyAt = undefined;
  await transition({
    student,
    draft,
    actor,
    action: 'Schedule Reopened',
    toStatus: STATUS.DRAFT,
    reason: value.reason
  });
  // Hidden from the student again until it is completed, validated and marked Ready.
  await Student.updateOne({ _id: student._id }, { $set: { schedule: [] } });
  await notifyAdvisingStudent(student._id, {
    type: NT.SCHEDULE_REOPENED,
    title: 'Your schedule has been reopened',
    message: `Your processed schedule was reopened for changes. Reason: ${value.reason}. It will be hidden until it is ready for review again.`
  });
  await respond(res, 200, draft, student, { message: 'The schedule is back in Draft and hidden from the student' });
});
// ---------------------------------------------------------------------------------
// Back to draft: a schedule Ready for Student Review can no longer be edited, so when it needs a fix
// (e.g. a course that breaks a rule) the advisor sends it back to Draft with a reason. Like reopening,
// it is hidden from the student until it is completed, validated and marked Ready again.
// POST .../return-to-draft   body { reason }
// ---------------------------------------------------------------------------------
export const returnToDraft = route(async ({ req, res, actor, student, draft }) => {
  const { value, error } = reopenSchema.validate(req.body, { abortEarly: false });
  if (error) return res.status(400).json({ message: `A reason is required to send the schedule back to draft (${error.message})` });
  if (phaseOf(draft.status) !== 'ready') {
    return res.status(409).json({ message: 'Only a schedule that is Ready for Student Review can be sent back to draft', status: draft.status });
  }
  // Slot-change requests are made against the review-ready schedule: settle them first.
  const pending = await mongoose.connection.db.collection('advisingslotchangerequests')
    .countDocuments({ student: student._id, status: { $in: ['pending', 'Pending'] } });
  if (pending) {
    return res.status(409).json({ message: `Approve or reject the student's ${pending} pending slot-change request${pending === 1 ? '' : 's'} first, then send the schedule back to draft.` });
  }

  draft.readyAt = undefined;
  await transition({ student, draft, actor, action: 'Returned to Draft', toStatus: STATUS.DRAFT, reason: value.reason });
  await Student.updateOne({ _id: student._id }, { $set: { schedule: [] } });
  await notifyAdvisingStudent(student._id, {
    type: NT.SCHEDULE_REOPENED,
    title: 'Your schedule is being changed',
    message: `Your advisor sent your schedule back to draft to make changes. Reason: ${value.reason}. It will be hidden until it is ready for review again.`
  });
  await respond(res, 200, draft, student, { message: 'The schedule is back in Draft and hidden from the student' });
});

// Student-specific history: advisor ownership is enforced in the database query.
export const getStudentRemovalRequests = route(async ({ res, actor, student }) => {
  const filter = { student: student._id };
  if (normalizeRole(actor.role) === 'advisor') filter.advisor = actor._id;
  const docs = await MandatoryCourseRemovalRequest.find(filter).sort({ submittedAt: -1, _id: -1 })
    .populate('advisor', 'name fullName').lean();
  res.json({ requests: docs.map(doc => ({
    id: String(doc._id), course: doc.course, term: doc.term, status: doc.status,
    reasonType: doc.reasonType, reason: doc.reason, submittedAt: doc.submittedAt,
    advisor: { id: String(doc.advisor?._id || doc.advisor || ''), name: doc.advisor?.fullName || doc.advisor?.name || 'Advisor' },
    decisionNote: doc.decisionNote, decidedAt: doc.decidedAt
  })) });
}, { needDraft: false });

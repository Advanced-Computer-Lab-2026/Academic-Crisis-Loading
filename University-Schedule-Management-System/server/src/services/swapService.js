import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { Term } from '../models/Term.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';
import { SwapRequest } from '../models/SwapRequest.js';
import { findUserByRef } from '../utils/resolveRef.js';
import { recordWorkflowAction } from '../controllers/workflowController.js';
import { notifyUser } from './notificationService.js';

export class SwapError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const codeKey = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase();
const yearVariants = (y) => {
  const t = String(y);
  return [...new Set([t.replace('/', '-'), t.replace('-', '/')])];
};
const sOpt = (session) => (session ? { session } : {});

/* ---------------------------------------------------------------- students & term */

// Loads the signed-in user and makes sure it is a normal student.
export async function getNormalStudent(req) {
  const ref = req.user?.id || req.user?._id;
  if (!ref) throw new SwapError(401, 'Authentication required');
  const user = await findUserByRef(ref);
  if (!user) throw new SwapError(404, 'User not found');
  const role = String(user.role || '').replace(/_/g, '-');
  const isNormal = user.studentType ? user.studentType === 'normal' : role === 'normal-student';
  if (!isNormal || user.studentType === 'advising') {
    throw new SwapError(403, 'Whole-schedule swap is only for normal students');
  }
  return user;
}

// The term in progress right now, and its swap deadline must not have passed.
export async function getSwapTerm() {
  const now = new Date();
  const termDoc = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
    .sort({ termStart: -1 })
    .lean();
  if (!termDoc) throw new SwapError(403, 'No term is currently in progress');
  if (!termDoc.swapDeadline) throw new SwapError(503, 'swapDeadline is not set for this term');
  if (now >= new Date(termDoc.swapDeadline)) {
    throw new SwapError(403, 'The swap deadline for this term has passed', {
      deadline: termDoc.swapDeadline
    });
  }
  return termDoc;
}

export async function loadStudyGroupTemplate(user, termDoc, studyGroup = user.studyGroup, session) {
  return StandardScheduleTemplate.findOne(
    {
      academicYear: { $in: yearVariants(termDoc.academicYear) },
      term: termDoc.season,
      major: String(user.major ?? '').trim().toUpperCase(),
      semester: Number(user.currentSemester),
      studyGroup: String(studyGroup ?? '').trim()
    },
    null,
    sOpt(session)
  )
    .sort({ createdAt: -1 })
    .lean();
}

export function registrationGroupsForTemplate(template) {
  const fields = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
  const groups = new Map();
  for (const session of template.sessions || []) {
    const code = codeKey(session.courseCode);
    if (!groups.has(code)) {
      groups.set(code, { lectureGroup: null, tutorialGroup: null, labGroup: null });
    }
    const field = fields[session.activityType];
    if (!field) continue;
    const group = Number(session.groupNumber);
    if (!Number.isFinite(group)) continue;
    const current = groups.get(code)[field];
    groups.get(code)[field] = current === null ? group : Math.min(current, group);
  }
  return groups;
}

/* ---------------------------------------------------------------- processed schedule */

// A normal student's processed schedule: their study group's standard template (lectures),
// plus the tutorial / lab slots of the groups stored on their registrations.
// Returns { ok:false, reason } when the schedule is not processed yet.
export async function loadProcessedSchedule(user, termDoc, session) {
  const db = mongoose.connection.db;

  if (!user.studyGroup) return { ok: false, reason: 'No study group has been assigned yet' };

  const registrations = await Registration.find({ student: user._id }, null, sOpt(session)).lean();
  if (!registrations.length) return { ok: false, reason: 'No registered courses' };

  const courseIds = registrations.map((r) => r.course);
  const courses = await db
    .collection('courses')
    .find({ _id: { $in: courseIds } }, { projection: { code: 1, name: 1 }, ...sOpt(session) })
    .toArray();
  const courseById = new Map(courses.map((c) => [String(c._id), c]));

  const years = yearVariants(termDoc.academicYear);
  const template = await loadStudyGroupTemplate(user, termDoc, user.studyGroup, session);
  if (!template) {
    return { ok: false, reason: `No standard schedule template found for group ${user.studyGroup}` };
  }

  const offerings = await db
    .collection('courseofferings')
    .find(
      { course: { $in: courseIds }, academicYear: { $in: years }, term: termDoc.season, status: 'published' },
      { ...sOpt(session) }
    )
    .sort({ createdAt: -1 })
    .toArray();
  const slotsByCourse = new Map();
  for (const o of offerings) {
    if (!slotsByCourse.has(String(o.course))) slotsByCourse.set(String(o.course), o.slots || []);
  }

  const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
  const problems = [];
  const out = [];

  for (const r of registrations) {
    const c = courseById.get(String(r.course));
    if (!c) {
      problems.push('A registered course no longer exists');
      continue;
    }
    const k = codeKey(c.code);
    const tSessions = (template.sessions || []).filter((s) => codeKey(s.courseCode) === k);
    const slots = slotsByCourse.get(String(r.course)) || [];
    const entry = { code: c.code, name: c.name, lecture: [], tutorial: [], lab: [] };

    for (const type of ['lecture', 'tutorial', 'lab']) {
      const templateOfType = tSessions.filter((s) => s.activityType === type);
      const group = r[GROUP_FIELD[type]];
      if (templateOfType.length && (group === null || group === undefined)) {
        problems.push(`${c.code} has no ${type} group assigned`);
        continue;
      }
      let meetings;
      if (type === 'lecture') {
        meetings = templateOfType;
      } else {
        const fromOffering = slots.filter(
          (s) => s.type === type && Number(s.groupNumber) === Number(group)
        );
        meetings = fromOffering.length
          ? fromOffering
          : templateOfType.filter((s) => Number(s.groupNumber) === Number(group));
      }
      entry[type] = meetings.map((m) => ({
        groupNumber: m.groupNumber,
        day: m.day,
        startTime: m.startTime,
        endTime: m.endTime,
        room: m.room
      }));
    }
    out.push(entry);
  }

  if (problems.length) return { ok: false, reason: problems[0], problems };

  out.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const codes = out.map((c) => codeKey(c.code)).sort();

  return {
    ok: true,
    studyGroup: String(user.studyGroup).trim(),
    major: template.major,
    semester: template.semester,
    academicYear: termDoc.academicYear,
    term: termDoc.season,
    codes,
    courseKey: codes.join('|'),
    courses: out
  };
}

// Groups the student may ask to move to: same term/major/semester templates that contain
// exactly the student's registered subjects (nothing extra, nothing missing), except their own group.
export async function listEligibleGroupTemplates(user, termDoc, schedule, session) {
  const templates = await StandardScheduleTemplate.find(
    {
      academicYear: { $in: yearVariants(termDoc.academicYear) },
      term: termDoc.season,
      major: String(user.major ?? '').trim().toUpperCase(),
      semester: Number(user.currentSemester)
    },
    null,
    sOpt(session)
  )
    .sort({ studyGroup: 1 })
    .lean();

  const mine = new Set(schedule.codes);
  return templates
    .filter((t) => {
      const codes = new Set((t.sessions || []).map((s) => codeKey(s.courseCode)));
      return (
        codes.size === mine.size &&
        [...codes].every((c) => mine.has(c)) &&
        String(t.studyGroup).trim() !== schedule.studyGroup
      );
    });
}

export async function listEligibleGroups(user, termDoc, schedule, session) {
  const templates = await listEligibleGroupTemplates(user, termDoc, schedule, session);
  return templates.map((template) => String(template.studyGroup).trim());
}

/* ---------------------------------------------------------------- workflow / notifications */

async function logWorkflow(userId, action, toStatus, performedBy = null) {
  try {
    const doc = await mongoose.connection.db
      .collection('users')
      .findOne({ _id: userId }, { projection: { _id: 1, workflowStatus: 1, studentType: 1, updatedAt: 1 } });
    if (doc) await recordWorkflowAction({ student: doc, action, toStatus, performedBy });
  } catch (err) {
    console.error('Swap workflow log failed:', err.message);
  }
}

async function tell(userId, title, message) {
  try {
    await notifyUser(userId, { type: 'schedule-swap', title, message });
  } catch (err) {
    console.error('Swap notification failed:', err.message);
  }
}

export const swapEvents = {
  submitted: (userId, groups) => logWorkflow(userId, 'Swap Request Submitted', 'Swap Request Open', userId),
  withdrawn: (userId) => logWorkflow(userId, 'Swap Request Withdrawn', 'Swap Withdrawn', userId),
  async completed(requesterId, viewerId, requesterNewGroup, viewerNewGroup) {
    await logWorkflow(requesterId, 'Swap Completed', 'Swap Completed', viewerId);
    await logWorkflow(viewerId, 'Swap Completed', 'Swap Completed', viewerId);
    await tell(
      requesterId,
      'Schedule swap completed',
      `Your whole-schedule swap request was completed. You are now in group ${requesterNewGroup}.`
    );
    await tell(
      viewerId,
      'Schedule swap completed',
      `You completed a whole-schedule swap. You are now in group ${viewerNewGroup}.`
    );
  }
};

/* ---------------------------------------------------------------- expiry */

// Open requests whose term is over or whose swap deadline has passed become Expired.
// Called before every swap read/write, so no background job is needed.
export async function expireStaleRequests() {
  try {
    const now = new Date();
    const open = await SwapRequest.find({ status: 'Open' }).lean();
    if (!open.length) return;
    const terms = await Term.find({ _id: { $in: [...new Set(open.map((r) => String(r.term)))] } }).lean();
    const termById = new Map(terms.map((t) => [String(t._id), t]));

    for (const r of open) {
      const t = termById.get(String(r.term));
      if (t && now < new Date(t.swapDeadline) && now <= new Date(t.termEnd)) continue;
      const done = await SwapRequest.findOneAndUpdate(
        { _id: r._id, status: 'Open' },
        { $set: { status: 'Expired', expiredAt: now } }
      );
      if (done) {
        await logWorkflow(r.requester, 'Swap Request Expired', 'Swap Expired');
        await tell(r.requester, 'Swap request expired', 'Your whole-schedule swap request expired before it was completed.');
      }
    }
  } catch (err) {
    console.error('Swap expiry check failed:', err.message);
  }
}

// Closes (as Expired) any Open request a student still has. Used when something else makes the
// request meaningless, e.g. the student's schedule/group was reassigned by an administrator.
// With { log: false } the caller records the student's next workflow status itself.
export async function closeOpenRequestsOf(userId, { log = true, reason = 'Your schedule changed, so your swap request was closed.' } = {}) {
  const closed = await SwapRequest.findOneAndUpdate(
    { requester: userId, status: 'Open' },
    { $set: { status: 'Expired', expiredAt: new Date() } }
  );
  if (!closed) return false;
  if (log) await logWorkflow(userId, 'Swap Request Expired', 'Swap Expired');
  await tell(userId, 'Swap request closed', reason);
  return true;
}

// Keeps statuses current without waiting for someone to open a swap page.
export function startSwapMaintenance(everyMs = 60_000) {
  const timer = setInterval(() => { expireStaleRequests(); }, everyMs);
  timer.unref?.();
  expireStaleRequests();
  return timer;
}

/* ---------------------------------------------------------------- atomic execution */

const noTransactions = (err) =>
  /replica set|Transaction numbers|transactions are not supported|not supported/i.test(String(err?.message)) ||
  err?.code === 20;

// Runs work(session, undo) inside a MongoDB transaction. On a standalone server without
// transactions it runs the work once and rolls back by hand if anything fails.
export async function runAtomically(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session, []);
    });
    return result;
  } catch (err) {
    if (!(err instanceof SwapError) && noTransactions(err)) {
      const undo = [];
      try {
        return await work(null, undo);
      } catch (inner) {
        for (const fn of undo.reverse()) {
          try { await fn(); } catch (e) { console.error('Swap rollback step failed:', e.message); }
        }
        throw inner;
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export { sOpt };

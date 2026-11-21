import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { User } from '../models/User.js';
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

// Order of the seasons inside one academic year (used only to pick the latest offering).
const SEASON_ORDER = { Fall: 1, Winter: 2, Spring: 3, Summer: 4 };
const yearStart = (y) => Number(String(y ?? '').match(/\d{4}/)?.[0]) || 0;

export async function latestTermOfCourses(courseIds, session) {
  if (!courseIds?.length) return undefined;
  const offerings = await mongoose.connection.db
    .collection('courseofferings')
    .find(
      { course: { $in: courseIds }, status: 'published' },
      { projection: { academicYear: 1, term: 1 }, ...sOpt(session) }
    )
    .toArray();
  return offerings
    .filter((o) => o.academicYear && o.term)
    .sort((a, b) =>
      yearStart(b.academicYear) - yearStart(a.academicYear) ||
      (SEASON_ORDER[b.term] ?? 0) - (SEASON_ORDER[a.term] ?? 0)
    )[0];
}

async function latestRegisteredOffering(studentFilter, session) {
  const registrations = await Registration.find({ student: studentFilter }, null, sOpt(session)).lean();
  const latest = await latestTermOfCourses(registrations.map((r) => r.course), session);
  return { registrations, latest };
}


export async function registeredTermMismatch(studentIds, academicYear, term, session) {
  const ids = [...new Set([].concat(studentIds).filter(Boolean).map(String))];
  const { latest } = await latestRegisteredOffering({ $in: ids }, session);
  if (!latest) return null;
  const sameYear = yearStart(latest.academicYear) === yearStart(academicYear);
  if (sameYear && String(latest.term).toLowerCase() === String(term).toLowerCase()) return null;
  const registered = `${String(latest.academicYear).replace('/', '-')} ${latest.term}`;
  const chosen = `${String(academicYear).replace('/', '-')} ${term}`;
  return `This student's registered courses are for ${registered}, not ${chosen}. Choose the academic year and term the student is registered in.`;
}

export async function getSwapTerm(user, session) {
  const { registrations, latest } = await latestRegisteredOffering(user._id, session);
  if (!registrations.length) {
    throw new SwapError(409, 'Your schedule is not processed yet: No registered courses');
  }
  if (!latest) {
    throw new SwapError(409, 'Your schedule is not processed yet: none of your registered courses has a published offering');
  }

  const termDoc = await Term.findOne(
    { academicYear: { $in: yearVariants(latest.academicYear) }, season: latest.term },
    null,
    sOpt(session)
  ).lean();
  if (!termDoc) {
    throw new SwapError(503, `No term is configured for ${latest.academicYear} ${latest.term}`);
  }

  const now = new Date();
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

function registrationGroupsForTemplate(template) {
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

// Describes a study group the way coordinators build it: "Group 2" = lecture group 2, and under
// it one or more tutorial (and lab) group numbers per course.
const byNumber = (a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b));
const uniqueNumbers = (sessions, type) =>
  [...new Set(sessions.filter((s) => s.activityType === type).map((s) => String(s.groupNumber).trim()))].sort(byNumber);

export function describeGroupTemplate(template) {
  const sessions = template.sessions || [];
  const studyGroup = String(template.studyGroup).trim();
  const lectureGroups = uniqueNumbers(sessions, 'lecture');
  const byCode = new Map();
  for (const s of sessions) {
    const code = codeKey(s.courseCode);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(s);
  }
  const slotsOf = (list, type) => list
    .filter((s) => s.activityType === type)
    .map(({ groupNumber, day, startTime, endTime, room }) => ({ groupNumber, day, startTime, endTime, room }));

  return {
    groupNumber: studyGroup,
    label: `Group ${studyGroup}`,
    lectureGroup: lectureGroups[0] ?? studyGroup,
    lectureGroups,
    tutorialGroups: uniqueNumbers(sessions, 'tutorial'),
    labGroups: uniqueNumbers(sessions, 'lab'),
    major: template.major,
    semester: template.semester,
    courses: [...byCode.values()]
      .map((list) => ({
        code: list[0].courseCode,
        name: list[0].courseName,
        lectureGroups: uniqueNumbers(list, 'lecture'),
        tutorialGroups: uniqueNumbers(list, 'tutorial'),
        labGroups: uniqueNumbers(list, 'lab'),
        lecture: slotsOf(list, 'lecture'),
        tutorial: slotsOf(list, 'tutorial'),
        lab: slotsOf(list, 'lab')
      }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code)))
  };
}

export function describeSection(template, tutorialGroup) {
  const lecture = String(template.studyGroup).trim();
  const key = sectionKey(lecture, tutorialGroup);
  const detail = describeGroupTemplate({ ...template, sessions: sectionSessions(template, tutorialGroup) });
  return { ...detail, groupNumber: key, key, label: key, lectureGroup: lecture, tutorialGroup: tutorialGroup === null ? null : String(tutorialGroup) };
}

export const sectionKey = (lecture, tutorial) =>
  `L${String(lecture).trim()}${tutorial === null || tutorial === undefined ? '' : ` G${String(tutorial).trim()}`}`;

// "l1  g2" -> "L1 G2"; anything that is not a section -> ''
export function normalizeSection(raw) {
  const m = String(raw ?? '').trim().toUpperCase().match(/^L\s*(\d+)(?:\s*[-,]?\s*G\s*(\d+))?$/);
  return m ? sectionKey(m[1], m[2] ?? null) : '';
}

const sessionsByCode = (sessions) => {
  const byCode = new Map();
  for (const s of sessions || []) {
    const code = codeKey(s.courseCode);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(s);
  }
  return byCode;
};

export function templateTutorialOptions(template) {
  let common = null;
  for (const list of sessionsByCode(template.sessions).values()) {
    const numbers = uniqueNumbers(list, 'tutorial');
    if (!numbers.length) continue;
    common = common === null ? numbers : common.filter((n) => numbers.includes(n));
  }
  return common === null ? [null] : common;
}

export function sectionSessions(template, tutorialGroup) {
  const out = [];
  for (const list of sessionsByCode(template.sessions).values()) {
    const labs = uniqueNumbers(list, 'lab');
    const lab = tutorialGroup !== null && labs.includes(String(tutorialGroup)) ? String(tutorialGroup) : labs[0];
    for (const s of list) {
      if (s.activityType === 'lecture') out.push(s);
      else if (s.activityType === 'tutorial') {
        if (tutorialGroup !== null && String(s.groupNumber).trim() === String(tutorialGroup)) out.push(s);
      } else if (s.activityType === 'lab' && String(s.groupNumber).trim() === lab) out.push(s);
    }
  }
  return out;
}

export function registrationGroupsForSection(template, tutorialGroup) {
  return registrationGroupsForTemplate({ sessions: sectionSessions(template, tutorialGroup) });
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
  const tutorialNumbers = new Set();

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
      if (type === 'tutorial' && templateOfType.length) tutorialNumbers.add(String(Number(group)));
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
  if (tutorialNumbers.size > 1) {
    return {
      ok: false,
      reason: `Your tutorial groups differ between courses (${[...tutorialNumbers].sort(byNumber).join(', ')}), so the schedule cannot be swapped as a whole`
    };
  }

  out.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const codes = out.map((c) => codeKey(c.code)).sort();

  return {
    ok: true,
    studyGroup: String(user.studyGroup).trim(),
    // the student's section: lecture group + tutorial group, e.g. "L1 G2"
    tutorialGroup: tutorialNumbers.size ? [...tutorialNumbers][0] : null,
    sectionKey: sectionKey(user.studyGroup, tutorialNumbers.size ? [...tutorialNumbers][0] : null),
    groupDetail: describeSection(template, tutorialNumbers.size ? [...tutorialNumbers][0] : null),
    major: template.major,
    semester: template.semester,
    academicYear: termDoc.academicYear,
    term: termDoc.season,
    codes,
    courseKey: codes.join('|'),
    courses: out
  };
}
export async function listEligibleSections(user, termDoc, schedule, session) {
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
  const sections = [];
  for (const template of templates) {
    const codes = new Set((template.sessions || []).map((s) => codeKey(s.courseCode)));
    if (codes.size !== mine.size || ![...codes].every((c) => mine.has(c))) continue;
    for (const tutorialGroup of templateTutorialOptions(template)) {
      const key = sectionKey(template.studyGroup, tutorialGroup);
      if (key === schedule.sectionKey) continue;
      sections.push({ key, lectureGroup: String(template.studyGroup).trim(), tutorialGroup, template });
    }
  }
  return sections.sort(
    (a, b) => byNumber(a.lectureGroup, b.lectureGroup) || byNumber(a.tutorialGroup ?? 0, b.tutorialGroup ?? 0)
  );
}

export async function listEligibleGroups(user, termDoc, schedule, session) {
  return (await listEligibleSections(user, termDoc, schedule, session)).map((section) => section.key);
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

// Notify only students who could see this exact request in the open-swap list.
export async function matchingOpenSwapRecipients(request, termDoc, candidates, loadSchedule = loadProcessedSchedule, resolveTerm = getSwapTerm) {
  const matches = [];
  for (const student of candidates) {
    const role = String(student.role || '').replace(/_/g, '-');
    if (String(student._id) === String(request.requester) || student.isActive === false || role !== 'normal-student' || student.studentType === 'advising') continue;
    if (String(student.major || '').trim().toUpperCase() !== String(request.major || '').trim().toUpperCase() || Number(student.currentSemester) !== Number(request.semester)) continue;
    try {
      const candidateTerm = await resolveTerm(student);
      if (String(candidateTerm._id) !== String(termDoc._id)) continue;
      const schedule = await loadSchedule(student, termDoc);
      if (schedule.ok && schedule.courseKey === request.courseKey && request.desiredGroups.includes(schedule.sectionKey)) matches.push(student._id);
    } catch (error) {
      if (!(error instanceof SwapError)) console.error('Could not check swap recipient:', error.message);
    }
  }
  return matches;
}

export async function notifyOpenSwap(request, termDoc, { loadSchedule = loadProcessedSchedule, resolveTerm = getSwapTerm } = {}) {
  const candidates = await User.find({ role: { $in: ['normal-student', 'normal_student'] }, isActive: { $ne: false }, _id: { $ne: request.requester } }).lean();
  for (const id of await matchingOpenSwapRecipients(request, termDoc, candidates, loadSchedule, resolveTerm)) {
    await tell(id, 'A schedule swap is available', 'A compatible group-based schedule swap is open. View open swaps to review it.');
  }
}

export const swapEvents = {
  async submitted(userId, request, termDoc) {
    await logWorkflow(userId, 'Swap Request Submitted', 'Swap Request Open', userId);
    await tell(userId, 'Your schedule swap is open', 'Your group-based schedule swap request is open.');
    try { await notifyOpenSwap(request, termDoc); } catch (error) { console.error('Open swap notification failed:', error.message); }
  },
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
import mongoose from 'mongoose';
import { CourseOffering, SLOT_TYPES } from '../models/CourseOffering.js';

// ---- Room naming rules (edit these two lines if your campus changes) ----
export const HALLS = { min: 1, max: 19 }; // lecture halls: H1 ... H19
export const BUILDINGS = { C: 5, D: 2 }; // tutorial/lab buildings: C1..C5 and D1..D2

export const ROOM_HELP =
  'room must be a hall H1-H19 (lectures) or a building C/D room like C5.201 or D1.203 (tutorials and labs)';

// Turns what the admin typed ("h3", "c5 201", "C5201", "d1.203") into the standard
// form ("H3", "C5.201", "D1.203"). Returns null when it is not a valid room.
export function normalizeRoom(input) {
  const s = String(input ?? '').trim().toUpperCase().replace(/[\s._-]/g, '');

  let m = s.match(/^H0?(\d{1,2})$/);
  if (m) {
    const n = Number(m[1]);
    return n >= HALLS.min && n <= HALLS.max ? `H${n}` : null;
  }

  m = s.match(/^([A-Z])([1-9])(\d{3})$/);
  if (m && BUILDINGS[m[1]] && Number(m[2]) <= BUILDINGS[m[1]]) {
    return `${m[1]}${m[2]}.${m[3]}`;
  }
  return null;
}

// Lectures use halls; tutorials and labs use building rooms. Expects a normalized room.
export function roomProblem(type, room) {
  const isHall = /^H\d+$/.test(room);
  if (type === 'lecture' && !isHall) {
    return `lecture rooms must be halls H${HALLS.min}-H${HALLS.max} (got ${room})`;
  }
  if (type !== 'lecture' && isHall) {
    return `${type} rooms must be in building C or D, like C5.201 (got ${room})`;
  }
  return null;
}

const HOURS_FIELD = {
  lecture: 'lectureHours',
  tutorial: 'tutorialHours',
  lab: 'labHours'
};

// Every lecture, tutorial and lab session lasts 1.5 hours (change this one line if that changes).
export const SESSION_MINUTES = 90;

// The hours in the curriculum are per week and 2 hours = 1 session
// (lecture 4 hours -> 2 lectures a week; lecture 2 hours -> 1 lecture a week).
// A leftover hour counts as a session (3 hours -> 2 sessions).
export const sessionsFor = (hours) => Math.ceil((hours || 0) / 2);

// "lecture group 1" -> how many weekly meetings (slots) it has, per type + group number.
function meetingsPerGroup(slots) {
  const groups = new Map();
  for (const s of slots) {
    const key = `${s.type}:${s.groupNumber}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return groups;
}

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function overlaps(a, b) {
  return (
    a.day === b.day &&
    toMinutes(a.startTime) < toMinutes(b.endTime) &&
    toMinutes(b.startTime) < toMinutes(a.endTime)
  );
}

const sameRoom = (a, b) => a.room.trim().toLowerCase() === b.room.trim().toLowerCase();

// Slot types the offering allows: with 0 lab hours there are no lab slots.
// `course` here is the course merged with the offering's hours (see withHours in the controller).
export function allowedSlotTypes(course) {
  return SLOT_TYPES.filter((t) => (course[HOURS_FIELD[t]] || 0) > 0);
}

// Electives may be lecture-only, so they are the only courses that can skip tutorials and labs.
export const isElective = (course) => course.courseType === 'elective';

// Slot types the curriculum requires but the offering does not have yet.
// An elective only has to have its lecture; every other course needs a slot of each type it has hours for.
export function missingSlotTypes(course, slots) {
  const required = isElective(course) ? allowedSlotTypes(course).filter((t) => t === 'lecture') : allowedSlotTypes(course);
  return required.filter((t) => !slots.some((s) => s.type === t));
}

// A non-elective course must keep at least one tutorial. A course with no tutorial hours has labs
// instead, so it must keep at least one lab. Electives can be lecture-only (null = nothing required).
export function requiredSupportType(course) {
  if (isElective(course)) return null;
  if ((course.tutorialHours || 0) > 0) return 'tutorial';
  if ((course.labHours || 0) > 0) return 'lab';
  return null;
}

export function lacksRequiredSupport(course, slots) {
  const type = requiredSupportType(course);
  return Boolean(type) && !slots.some((s) => s.type === type);
}

// Used when publishing. Every group must have all of its weekly sessions, and every
// lecture group needs at least one tutorial and one lab group under it for each of
// those types the course has hours for.
export function incompleteGroups(course, slots) {
  const problems = [];

  for (const [key, meetings] of meetingsPerGroup(slots)) {
    const [type, group] = key.split(':');
    const needed = sessionsFor(course[HOURS_FIELD[type]]);
    if (meetings.length < needed) {
      problems.push(
        `${type} group ${group} has ${meetings.length} of ${needed} weekly ${type} sessions ` +
          `(${course.code} has ${course[HOURS_FIELD[type]]} ${type} hours)`
      );
    }
  }

  // Tutorials and labs must belong to a lecture group that exists, but only when the course
  // has lectures. With 0 lecture hours, parentGroup is just a pairing number and no lecture
  // slot is needed for it.
  if ((course.lectureHours || 0) > 0) {
    for (const child of slots.filter((x) => x.type !== 'lecture' && x.parentGroup != null)) {
      const msg = `Lecture group ${child.parentGroup} needs to be added`;
      if (!slots.some((x) => x.type === 'lecture' && x.groupNumber === child.parentGroup) && !problems.includes(msg)) {
        problems.push(msg);
      }
    }
  }

  if ((course.lectureHours || 0) <= 0) return problems;
  // Electives can be lectures only: their lecture groups do not need tutorial or lab groups.
  if (isElective(course)) return problems;

  for (const lecture of slots.filter((s) => s.type === 'lecture')) {
    for (const child of ['tutorial', 'lab']) {
      if ((course[HOURS_FIELD[child]] || 0) <= 0) continue;
      const found = slots.some((s) => s.type === child && s.parentGroup === lecture.groupNumber);
      const msg = `Lecture group ${lecture.groupNumber} has no ${child} group`;
      if (!found && !problems.includes(msg)) problems.push(msg);
    }
  }
  return problems;
}

// Checks that depend on the course's weekly hours: slot types the course has no hours for,
// and groups with more meetings than the hours allow. They are NOT run while an offering is
// being created or edited (so slots can be added, changed and deleted in any order); they run
// when the offering is published, together with incompleteGroups / missingSlotTypes.
export function hoursProblems(course, slots) {
  const problems = [];
  const allowed = allowedSlotTypes(course);
  for (const [key, meetings] of meetingsPerGroup(slots)) {
    const [type, group] = key.split(':');
    if (!allowed.includes(type)) {
      problems.push(`${type} group ${group}: ${course.code} has no ${type} hours`);
      continue;
    }
    const hours = course[HOURS_FIELD[type]] || 0;
    const allowedMeetings = sessionsFor(hours);
    if (meetings.length > allowedMeetings) {
      problems.push(
        `${type} group ${group} has ${meetings.length} meetings, but ${course.code} has ` +
          `${hours} ${type} hours a week (${allowedMeetings} session${allowedMeetings === 1 ? '' : 's'})`
      );
    }
  }
  return problems;
}

// Pure validation, no DB. Returns a list of human-readable errors.
// It does not look at how many sessions the hours require: see hoursProblems / incompleteGroups.
// allowMissingLecture: slot edits are still allowed while a tutorial's / lab's lecture group
// has been deleted. Publishing is what insists that the lecture is added again.
export function validateOfferingRules({
  course,
  term,
  slots,
  eligibleGroups,
  allowMissingLecture = false
}) {
  const errors = [];

  if (course.offeringSeasons?.length && !course.offeringSeasons.includes(term)) {
    errors.push(
      `${course.code} is only offered in ${course.offeringSeasons.join('/')}, not ${term}`
    );
  }

  for (const g of eligibleGroups || []) {
    if (!course.majors.includes(g.major)) {
      errors.push(`${course.code} is not part of the ${g.major} curriculum`);
    }
  }

  slots.forEach((s, i) => {
    const label = `Slot ${i + 1} (${s.type} group ${s.groupNumber})`;

    if (toMinutes(s.startTime) >= toMinutes(s.endTime)) {
      errors.push(`${label}: start time must be before end time`);
    } else if (toMinutes(s.endTime) - toMinutes(s.startTime) !== SESSION_MINUTES) {
      errors.push(`${label}: a session lasts ${SESSION_MINUTES} minutes (like 08:30-10:00)`);
    }

    // Group hierarchy: tutorials and labs belong to a lecture group...
    // ...BUT ONLY IF the course actually has lectures.
    const courseHasLectures = (course.lectureHours || 0) > 0;
    const hasLecturesInOffering = slots.some(s => s.type === 'lecture');

    if (s.type === 'lecture') {
      if (s.parentGroup != null) errors.push(`${label}: a lecture group cannot have a parent group`);
    } else if (courseHasLectures) {
      // The curriculum says this course has lectures, so tutorials and labs link to a lecture group.
      // Whether that lecture group exists yet is only enforced when publishing (allowMissingLecture).
      if (s.parentGroup == null) {
        errors.push(`${label}: must belong to a lecture group (set parentGroup)`);
      } else {
        const parent = slots.find((x) => x.type === 'lecture' && x.groupNumber === s.parentGroup);
        if (!parent) {
          if (!allowMissingLecture) {
            errors.push(
              hasLecturesInOffering
                ? `${label}: lecture group ${s.parentGroup} does not exist in this offering`
                : `${label}: this course requires lectures, but no lecture group is defined in this offering`
            );
          }
        } else if (s.maxCapacity > parent.maxCapacity) {
          errors.push(
            `${label}: capacity ${s.maxCapacity} exceeds lecture group ${parent.groupNumber} capacity (${parent.maxCapacity})`
          );
        }
      }
    }
    // No lecture hours: parentGroup is optional and is just a group number used to pair
    // tutorials/labs together. No lecture slot has to exist for it.
  });

  // A group meets once per session of its weekly hours: 2 hours = 1 meeting, 4 hours = 2.
  for (const [key, meetings] of meetingsPerGroup(slots)) {
    const [type, group] = key.split(':');
    // Two meetings of one group may be on the same day, but not at overlapping times.
    for (let i = 0; i < meetings.length; i++) {
      for (let j = i + 1; j < meetings.length; j++) {
        if (overlaps(meetings[i], meetings[j])) {
          errors.push(
            `${type} group ${group} has two meetings that overlap on ${meetings[i].day} ` +
              `(${meetings[i].startTime}-${meetings[i].endTime} and ${meetings[j].startTime}-${meetings[j].endTime})`
          );
        }
      }
    }
    if (new Set(meetings.map((m) => m.maxCapacity)).size > 1) {
      errors.push(`${type} group ${group}: all its meetings need the same maxCapacity`);
    }
    if (new Set(meetings.map((m) => m.parentGroup ?? null)).size > 1) {
      errors.push(`${type} group ${group}: all its meetings need the same parentGroup`);
    }
  }

  // Same room used twice at overlapping times inside this offering.
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      if (overlaps(slots[i], slots[j]) && sameRoom(slots[i], slots[j])) {
        errors.push(
          `Slots ${i + 1} and ${j + 1} use room ${slots[i].room} at overlapping times on ${slots[i].day}`
        );
      }
    }
  }

  // Students in a lecture group attend the lecture and their tutorial/lab under it, so a lecture
  // must not overlap its tutorials/labs. A tutorial and a lab under the same parent only clash
  // when they have the same group number (tutorial 1 + lab 1 are the same students); tutorial 2
  // and lab 4 are for different students, so they may overlap.
  const family = (x) => (x.type === 'lecture' ? x.groupNumber : x.parentGroup);
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (family(a) == null || family(a) !== family(b) || a.type === b.type) continue;
      if (a.type !== 'lecture' && b.type !== 'lecture' && a.groupNumber !== b.groupNumber) continue;
      if (overlaps(a, b)) {
        errors.push(
          `${a.type} group ${a.groupNumber} and ${b.type} group ${b.groupNumber} overlap on ${a.day}, ` +
            `but students of lecture group ${family(a)} attend both`
        );
      }
    }
  }

  return errors;
}

// Rooms already taken by OTHER offerings in the same academic year + term.
export async function findRoomConflicts({ academicYear, term, slots, excludeId }) {
  const rooms = [...new Set(slots.map((s) => s.room.trim().toUpperCase()))];
  const filter = { academicYear, term, 'slots.room': { $in: rooms } };
  if (excludeId) filter._id = { $ne: excludeId };

  const others = await CourseOffering.find(filter).populate('course', 'code');
  const conflicts = [];

  for (const other of others) {
    for (const theirs of other.slots) {
      for (const mine of slots) {
        if (overlaps(mine, theirs) && sameRoom(mine, theirs)) {
          conflicts.push(
            `Room ${mine.room} on ${mine.day} ${mine.startTime}-${mine.endTime} clashes with ` +
              `${other.course?.code ?? 'another offering'} (${theirs.type} group ${theirs.groupNumber}, ` +
              `${theirs.startTime}-${theirs.endTime})`
          );
        }
      }
    }
  }
  return conflicts;
}

// ---- Same major + semester: students take these courses together ----

// A "family" is what one student attends for a course: a lecture group together with the
// tutorials and labs under it. (Without lectures, every tutorial / lab group is alone.)
function familiesOf(slots) {
  const families = new Map();
  for (const s of slots) {
    const key =
      s.type === 'lecture'
        ? `g${s.groupNumber}`
        : s.parentGroup != null
          ? `g${s.parentGroup}`
          : `${s.type}${s.groupNumber}`;
    families.set(key, [...(families.get(key) ?? []), s]);
  }
  return [...families.values()];
}

// Returns null when a student can pick one group of each course without a time overlap,
// or an example of the overlap when EVERY choice overlaps (the courses cannot be taken together).
export function unavoidableOverlap(slotsA, slotsB) {
  const famsA = familiesOf(slotsA);
  const famsB = familiesOf(slotsB);
  if (!famsA.length || !famsB.length) return null;

  let example = null;
  for (const a of famsA) {
    for (const b of famsB) {
      let hit = null;
      for (const x of a) {
        for (const y of b) {
          if (!hit && overlaps(x, y)) hit = [x, y];
        }
      }
      if (!hit) return null; // this pair of groups works, so the courses can be taken together
      example ??= hit;
    }
  }
  return example;
}

// Other offerings (same academic year + term) that are for the same major AND semester must
// leave students a way to attend both. Two electives are skipped: students only take some of them.
export async function findSemesterConflicts({
  course,
  academicYear,
  term,
  slots,
  eligibleGroups,
  excludeId
}) {
  if (!eligibleGroups?.length || !slots?.length) return [];

  const filter = {
    academicYear,
    term,
    eligibleGroups: {
      $elemMatch: { $or: eligibleGroups.map((g) => ({ major: g.major, semester: g.semester })) }
    }
  };
  if (excludeId) filter._id = { $ne: excludeId };

  const others = await CourseOffering.find(filter).populate('course', 'code courseType');
  const conflicts = [];

  for (const other of others) {
    if (course.courseType === 'elective' && other.course?.courseType === 'elective') continue;

    const shared = eligibleGroups.filter((g) =>
      other.eligibleGroups.some((o) => o.major === g.major && o.semester === g.semester)
    );
    const theirs = other.slots.map((x) => (x.toObject ? x.toObject() : x));
    const hit = unavoidableOverlap(slots, theirs);
    if (!hit) continue;

    const [mine, their] = hit;
    const where = shared.map((g) => `${g.major} semester ${g.semester}`).join(', ');
    conflicts.push(
      `${course.code} and ${other.courseCode ?? other.course?.code} are both for ${where} students, ` +
        `and every group of one overlaps every group of the other ` +
        `(for example ${mine.type} group ${mine.groupNumber} and ${their.type} group ${their.groupNumber} ` +
        `on ${mine.day} ${mine.startTime}-${mine.endTime})`
    );
  }
  return conflicts;
}

// For the scheduling feature: a course without a published offering in the
// selected term cannot be scheduled. Throws a 409 if there isn't one.
export async function assertPublishedOffering({ course, academicYear, term }) {
  const offering = await CourseOffering.findOne({
    course,
    academicYear,
    term,
    status: 'published'
  });
  if (!offering) {
    const err = new Error('This course has no published offering in the selected term');
    err.status = 409;
    throw err;
  }
  return offering;
}

// For the scheduling, graduation-planning and slot-change features: only published
// offerings may be shown there, so read offerings through this function.
export function findPublishedOfferings(filter = {}) {
  return CourseOffering.find({ ...filter, status: 'published' });
}

// Unpublishing must not invalidate an active or processed schedule (requirement 27).
// Both the single and the whole-term unpublish call this; one short message per kind of schedule.
//  - Advising students: a schedule (Draft, Ready for Student Review or Processed) with an entry on this offering.
//  - Normal students: a processed standard schedule, built from the template of the student's major, semester
//    and study group for this year and term, that contains this course the student is registered in.
const codeKey = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const yearForms = (year) => { const y = String(year ?? ''); return [...new Set([y, y.replace('-', '/'), y.replace('/', '-')])]; };
const names = (list) => list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');

export async function schedulesBlockingUnpublish(offering) {
  const db = mongoose.connection.db;
  const blockers = [];

  // Advising schedules that use this offering.
  const drafts = await db.collection('scheduledrafts').find({ 'entries.offering': offering._id }).project({ student: 1, status: 1 }).toArray();
  if (drafts.length) {
    const users = await db.collection('users').find({ _id: { $in: drafts.map((d) => d.student) } }).project({ fullName: 1, name: 1, studentId: 1 }).toArray();
    const who = new Map(users.map((u) => [String(u._id), `${u.fullName || u.name || 'a student'}${u.studentId ? ` (${u.studentId})` : ''}`]));
    const label = drafts.map((d) => `${who.get(String(d.student)) || 'a student'} – ${d.status}`);
    blockers.push(`${drafts.length} advising student schedule${drafts.length === 1 ? ' uses' : 's use'} it: ${names(label)}`);
  }

  // Processed standard schedules of normal students that include this course in this term.
  const templates = await db.collection('standardscheduletemplates').find({
    academicYear: { $in: yearForms(offering.academicYear) },
    term: offering.term,
    'sessions.courseCode': { $exists: true }
  }).project({ major: 1, semester: 1, studyGroup: 1, sessions: 1 }).toArray();
  const withCourse = templates.filter((t) => (t.sessions || []).some((s) => codeKey(s.courseCode) === codeKey(offering.courseCode)));
  if (withCourse.length) {
    const registered = await db.collection('registered_courses').find({ course: offering.course }).project({ student: 1 }).toArray();
    const students = registered.length ? await db.collection('users').find({
      _id: { $in: registered.map((r) => r.student) },
      role: { $in: ['normal_student', 'normal-student'] }
    }).project({ fullName: 1, name: 1, studentId: 1, major: 1, currentSemester: 1, studyGroup: 1 }).toArray() : [];
    const affected = students.filter((s) => withCourse.some((t) =>
      String(t.major).toUpperCase() === String(s.major ?? '').toUpperCase() &&
      Number(t.semester) === Number(s.currentSemester) &&
      String(t.studyGroup).trim() === String(s.studyGroup ?? '').trim()));
    if (affected.length) {
      const label = affected.map((s) => `${s.fullName || s.name || 'a student'}${s.studentId ? ` (${s.studentId})` : ''}`);
      blockers.push(`${affected.length} normal student processed schedule${affected.length === 1 ? ' uses' : 's use'} it: ${names(label)}`);
    }
  }
  return blockers;
}
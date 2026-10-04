import { CourseOffering, SLOT_TYPES } from '../models/CourseOffering.js';

const HOURS_FIELD = {
  lecture: 'lectureHours',
  tutorial: 'tutorialHours',
  lab: 'labHours'
};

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

// Slot types the curriculum allows: a course with 0 lab hours has no lab slots.
export function allowedSlotTypes(course) {
  return SLOT_TYPES.filter((t) => (course[HOURS_FIELD[t]] || 0) > 0);
}

// Slot types the curriculum requires but the offering does not have yet.
export function missingSlotTypes(course, slots) {
  return allowedSlotTypes(course).filter((t) => !slots.some((s) => s.type === t));
}

// Every lecture group needs at least one tutorial and one lab group under it,
// for each of those types the course has hours for. Used when publishing.
export function incompleteGroups(course, slots) {
  const problems = [];
  if ((course.lectureHours || 0) <= 0) return problems;

  for (const lecture of slots.filter((s) => s.type === 'lecture')) {
    for (const child of ['tutorial', 'lab']) {
      if ((course[HOURS_FIELD[child]] || 0) <= 0) continue;
      const found = slots.some((s) => s.type === child && s.parentGroup === lecture.groupNumber);
      if (!found) problems.push(`Lecture group ${lecture.groupNumber} has no ${child} group`);
    }
  }
  return problems;
}

// Pure validation, no DB. Returns a list of human-readable errors.
export function validateOfferingRules({ course, term, slots, eligibleGroups }) {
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

  const allowed = allowedSlotTypes(course);
  const seen = new Set();

  slots.forEach((s, i) => {
    const label = `Slot ${i + 1} (${s.type} group ${s.groupNumber})`;

    if (!allowed.includes(s.type)) {
      errors.push(`${label}: ${course.code} has no ${s.type} hours`);
    }

    const key = `${s.type}:${s.groupNumber}`;
    if (seen.has(key)) errors.push(`${label}: duplicate ${s.type} group number`);
    seen.add(key);

    if (toMinutes(s.startTime) >= toMinutes(s.endTime)) {
      errors.push(`${label}: start time must be before end time`);
    }

    // Group hierarchy: tutorials and labs belong to a lecture group.
    const hasLectures = (course.lectureHours || 0) > 0;
    if (s.type === 'lecture') {
      if (s.parentGroup != null) errors.push(`${label}: a lecture group cannot have a parent group`);
    } else if (hasLectures) {
      if (s.parentGroup == null) {
        errors.push(`${label}: must belong to a lecture group (set parentGroup)`);
      } else {
        const parent = slots.find((x) => x.type === 'lecture' && x.groupNumber === s.parentGroup);
        if (!parent) {
          errors.push(`${label}: lecture group ${s.parentGroup} does not exist in this offering`);
        } else if (s.maxCapacity > parent.maxCapacity) {
          errors.push(
            `${label}: capacity ${s.maxCapacity} exceeds lecture group ${parent.groupNumber} capacity (${parent.maxCapacity})`
          );
        }
      }
    } else if (s.parentGroup != null) {
      errors.push(`${label}: ${course.code} has no lectures, so it cannot have a parent group`);
    }
  });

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
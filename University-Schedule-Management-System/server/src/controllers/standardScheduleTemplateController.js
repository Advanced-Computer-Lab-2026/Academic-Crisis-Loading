import Joi from 'joi';
import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { latestTermOfCourses } from '../services/swapService.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';
import { CourseOffering } from '../models/CourseOffering.js';
import { overlaps } from '../services/offeringService.js';
import { currentAcademicYear, isCurrentOrFutureYear } from '../services/academicYear.js';

// Templates can only be created or edited for the current academic year or a later one.
async function pastYearError(academicYear) {
  const current = await currentAcademicYear();
  return isCurrentOrFutureYear(academicYear, current)
    ? null
    : `Schedule templates can only be created or edited for the current or a future academic year (${current} onward). ${academicYear} has already passed.`;
}

// A session is a REFERENCE to a slot of a published course offering. Only
// courseCode, activityType and groupNumber are required; day, times, room and the
// course name are always taken from the offering. If the caller sends them anyway,
// they must match the offering (so nothing can be typed in by hand).
const sessionSchema = Joi.object({
  courseCode: Joi.string().trim().uppercase().min(1).max(20).required(),
  activityType: Joi.string().valid('lecture', 'tutorial', 'lab').required(),
  groupNumber: Joi.alternatives(Joi.string().trim().min(1).max(20), Joi.number().integer().min(1)).required(),
  courseName: Joi.string().trim().max(160),
  day: Joi.string().valid('Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'),
  startTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
  room: Joi.string().trim().min(1).max(80)
}).unknown(false);

// Fields that identify a template (matches the unique index)
const identityFields = {
  academicYear: Joi.string().trim().pattern(/^\d{4}-\d{4}$/).required(),
  term: Joi.string().valid('Winter', 'Spring', 'Summer').required(),
  major: Joi.string().trim().uppercase().min(1).max(60).required(),
  semester: Joi.number().integer().min(1).max(20).required(),
  studyGroup: Joi.string().trim().min(1).max(30).required()
};

const identitySchema = Joi.object(identityFields).unknown(false);

// Sessions are optional when a template is created (they can be added later by an
// update) but at least one is required when a template is updated.
const createSchema = Joi.object({
  ...identityFields,
  sessions: Joi.array().items(sessionSchema).default([])
}).unknown(false);

const updateSchema = Joi.object({
  sessions: Joi.array().items(sessionSchema).min(1),
  major: identityFields.major.optional(),
  semester: identityFields.semester.optional(),
  studyGroup: identityFields.studyGroup.optional()
}).or('sessions', 'major', 'semester', 'studyGroup').unknown(false);

// Offerings store the year as "2026/2027"; templates use "2026-2027".
const toOfferingYear = (year) => year.replace('-', '/');

// Course codes are compared without spaces or case ("CSEN 102" == "csen102"), and the
// code is read from the offering or, when the offering has no copy of it, from its course.
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const codeOf = (offering) => offering.courseCode ?? offering.course?.code ?? '';
const nameOf = (offering) => offering.courseName ?? offering.course?.name ?? '';

// Rules of a study-group schedule. Returns a list of messages (empty = valid):
//  - a course has only ONE lecture group (all its meetings, each with its own from-till time)
//  - a course may have several tutorial / lab groups, each with a different group number
//  - no two sessions of the schedule may overlap in time, EXCEPT sessions for different students:
//    tutorial / lab groups with different group numbers (tutorial 2 and lab 1, tutorial 1 and tutorial 2, ...)
//    are alternatives for different students, so they may overlap. A lecture is attended by everyone in the
//    study group, so it can never overlap anything. (Assigning a student picks one group per course and
//    activity type, and skips groups that would clash with what the student already attends.)
export function findScheduleProblems(sessions) {
  const label = (x) => `${x.courseCode} ${x.activityType} group ${x.groupNumber} (${x.day} ${x.startTime}-${x.endTime})`;
  const problems = [];
  const lectures = new Map(); // courseCode -> Set of lecture group numbers
  for (const x of sessions) {
    if (x.activityType === 'lecture') lectures.set(x.courseCode, (lectures.get(x.courseCode) ?? new Set()).add(String(x.groupNumber)));
  }
  for (const [code, groups] of lectures) {
    if (groups.size > 1) problems.push(`${code} can only have one lecture in a schedule (lecture groups ${[...groups].join(', ')} were added)`);
  }
  const alternatives = (a, b) =>
    a.activityType !== 'lecture' &&
    b.activityType !== 'lecture' &&
    String(a.groupNumber) !== String(b.groupNumber);

  sessions.forEach((a, i) => sessions.slice(i + 1).forEach((b) => {
    if (alternatives(a, b)) return;
    if (overlaps(a, b)) problems.push(`${label(a)} clashes with ${label(b)}`);
  }));
  return problems;
}

// Turns the requested sessions into full sessions copied from published offerings.
// Returns { sessions } or { error }.
async function resolveSessionsFromOfferings(requested, { academicYear, term, major, semester, studyGroup }) {
  const offerings = await CourseOffering.find({
    academicYear: toOfferingYear(academicYear),
    term,
    status: 'published'
  }).populate('course', 'code name');
  const byCode = new Map(offerings.map(offering => [norm(codeOf(offering)), offering]));
  const errors = [];
  const sessions = [];
  const seen = new Set();

  for (const item of requested) {
    const label = `${item.courseCode} ${item.activityType} group ${item.groupNumber}`;
    const offering = byCode.get(norm(item.courseCode));
    if (!offering) {
      errors.push(`${item.courseCode} has no published course offering for ${academicYear} ${term}`);
      continue;
    }
    if (!offering.eligibleGroups.some(group => group.major === major && group.semester === semester)) {
      errors.push(`${item.courseCode} is not offered to ${major} semester ${semester}`);
      continue;
    }
    // A group can meet more than once a week (several slots with the same type and group
    // number). Without day/time/room in the request, all meetings of the group are added.
    const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
    const groupSlots = offering.slots.filter(
      candidate => candidate.type === item.activityType && String(candidate.groupNumber) === String(item.groupNumber)
    );
    if (!groupSlots.length) {
      errors.push(`${label} does not exist in the course offering`);
      continue;
    }
    // Study group N takes lecture group N, and only tutorials / labs under that lecture group.
    // A null parentGroup (a course without lectures) cannot be checked and is allowed.
    const sg = String(studyGroup).trim();
    if (item.activityType === 'lecture') {
      if (String(item.groupNumber) !== sg) {
        errors.push(`${label}: the lecture group must be the study group (${studyGroup})`);
        continue;
      }
    } else {
      const parent = groupSlots[0].parentGroup;
      if (parent != null && String(parent) !== sg) {
        errors.push(`${label} belongs to lecture group ${parent}, not study group ${studyGroup}`);
        continue;
      }
    }
    const slots = groupSlots.filter(slot =>
      ['day', 'startTime', 'endTime', 'room'].every(key => item[key] === undefined || same(item[key], slot[key]))
    );
    if (!slots.length || (item.courseName !== undefined && !same(item.courseName, nameOf(offering)))) {
      errors.push(`${label} does not match the course offering; templates can only use offering data`);
      continue;
    }
    for (const slot of slots) {
      const key = [codeOf(offering), slot.type, slot.groupNumber, slot.day, slot.startTime, slot.endTime].join('|');
      if (seen.has(key)) continue; // same meeting requested twice (e.g. one form row per meeting)
      seen.add(key);
      sessions.push({
        courseCode: codeOf(offering),
        courseName: nameOf(offering),
        activityType: slot.type,
        groupNumber: String(slot.groupNumber),
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room
      });
    }
  }
  if (!errors.length) errors.push(...findScheduleProblems(sessions));
  return errors.length ? { error: errors.join('; ') } : { sessions };
}

export async function createStandardScheduleTemplate(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false, convert: true });
    if (error) return res.status(400).json({ message: error.message });
    const pastYear = await pastYearError(value.academicYear);
    if (pastYear) return res.status(400).json({ message: pastYear });
    const resolved = value.sessions.length
      ? await resolveSessionsFromOfferings(value.sessions, value)
      : { sessions: [] };
    if (resolved.error) return res.status(400).json({ message: resolved.error });
    const template = await StandardScheduleTemplate.create({
      ...value,
      sessions: resolved.sessions,
      createdBy: req.user?.id ?? req.user?._id ?? null
    });
    res.status(201).json({ template });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'A standard schedule template already exists for this academic year, term, major, semester, and study group' });
    }
    next(err);
  }
}

async function assignedSessionsBeingRemoved(existingSessions, newSessions, identity) {
  const same = (a, b) => norm(a) === norm(b);
  const kept = new Set(newSessions.map(item => `${norm(item.courseCode)}|${item.activityType}|${String(item.groupNumber)}`));
  const removed = (existingSessions || []).filter(item =>
    !kept.has(`${norm(item.courseCode)}|${item.activityType}|${String(item.groupNumber)}`));
  if (!removed.length) return [];

  const db = mongoose.connection.db;
  // Students of this study group. Be tolerant about how the profile stores its fields:
  // currentSemester can be a number or a string, major may differ in case.
  const candidates = await db.collection('users').find(
    { studyGroup: String(identity.studyGroup).trim() },
    { projection: { _id: 1, user: 1, major: 1, currentSemester: 1, studentType: 1, role: 1 } }
  ).toArray();
  const students = candidates.filter(student =>
    String(student.major ?? '').trim().toUpperCase() === String(identity.major).trim().toUpperCase() &&
    Number(student.currentSemester) === Number(identity.semester) &&
    (student.studentType === 'normal' || student.role === 'normal_student'));
  if (!students.length) return [];

  // Course codes are compared without spaces / case ("CSEN 101" == "CSEN101").
  const wanted = new Set(removed.map(item => norm(item.courseCode)));
  const allCourses = await db.collection('courses').find({}, { projection: { code: 1 } }).toArray();
  const courses = allCourses.filter(course => wanted.has(norm(course.code)));
  const codeOfCourse = new Map(courses.map(course => [String(course._id), course.code]));
  const courseStays = code => newSessions.some(item => same(item.courseCode, code));

  const academicYear = toOfferingYear(identity.academicYear);
  const holders = new Map(); // message key -> student ids
  const note = (key, student) => holders.set(key, new Set([...(holders.get(key) ?? []), String(student)]));

  for (const student of students) {
    // registrations can be stored under the profile id or under the linked user id
    const ownerIds = [student._id, student.user].filter(Boolean);
    const mine = await Registration.find({ student: { $in: ownerIds } }).lean();
    // only students whose registered courses belong to this template's academic year and term
    const term = await latestTermOfCourses(mine.map(registration => registration.course));
    if (!term || term.academicYear !== academicYear || term.term !== identity.term) continue;
    for (const registration of mine) {
      const code = codeOfCourse.get(String(registration.course));
      if (!code) continue;
      const held = { lecture: registration.lectureGroup, tutorial: registration.tutorialGroup, lab: registration.labGroup };
      if (!courseStays(code)) {
        if (Object.values(held).some(group => group != null)) note(`${code} cannot be removed because it is assigned to`, student._id);
        continue;
      }
      for (const item of removed.filter(entry => same(entry.courseCode, code))) {
        if (held[item.activityType] != null && String(held[item.activityType]) === String(item.groupNumber)) {
          note(`${code} ${item.activityType} group ${item.groupNumber} cannot be removed because it is assigned to`, student._id);
        }
      }
    }
  }
  return [...holders].map(([message, ids]) => `${message} ${ids.size} student${ids.size === 1 ? '' : 's'}`);
}

export async function updateStandardScheduleTemplate(req, res, next) {
  try {
    const { value: identity, error: idError } = identitySchema.validate(req.params, {
      abortEarly: false,
      convert: true
    });
    if (idError) return res.status(400).json({ message: idError.message });
    const pastYear = await pastYearError(identity.academicYear);
    if (pastYear) return res.status(400).json({ message: pastYear });

    const { value: body, error: bodyError } = updateSchema.validate(req.body, {
      abortEarly: false,
      convert: true
    });
    if (bodyError) return res.status(400).json({ message: bodyError.message });

    const existing = await StandardScheduleTemplate.findOne(identity).lean();
    if (!existing) {
      return res.status(404).json({
        message: 'No standard schedule template found for this academic year, term, major, semester, and study group'
      });
    }

    const targetIdentity = {
      academicYear: identity.academicYear,
      term: identity.term,
      major: body.major ?? identity.major,
      semester: body.semester ?? identity.semester,
      studyGroup: body.studyGroup ?? identity.studyGroup
    };
    const collision = await StandardScheduleTemplate.findOne({
      ...targetIdentity,
      _id: { $ne: existing._id }
    }).lean();
    if (collision) {
      return res.status(409).json({
        message: 'A standard schedule template already exists for the selected academic year, term, major, semester, and study group'
      });
    }

    const requestedSessions = body.sessions ?? existing.sessions ?? [];
    const resolved = await resolveSessionsFromOfferings(requestedSessions, targetIdentity);
    if (resolved.error) return res.status(400).json({ message: resolved.error });
    
    const assigned = await assignedSessionsBeingRemoved(existing.sessions, resolved.sessions, identity);
    if (assigned.length) return res.status(409).json({ message: `${assigned.join('; ')}.` });

    const template = await StandardScheduleTemplate.findOneAndUpdate(
      identity,
      {
        $set: {
          major: targetIdentity.major,
          semester: targetIdentity.semester,
          studyGroup: targetIdentity.studyGroup,
          sessions: resolved.sessions,
          updatedBy: req.user?.id ?? req.user?._id ?? null
        }
      },
      { new: true, runValidators: true }
    );

    if (!template) {
      return res.status(404).json({
        message: 'No standard schedule template found for this academic year, term, major, semester, and study group'
      });
    }

    res.json({ template });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: 'A standard schedule template already exists for the selected academic year, term, major, semester, and study group'
      });
    }
    next(err);
  }
}

// GET /api/schedule-templates/available-offerings?academicYear=&term=&major=&semester=
// Lists the published offering slots a template for this cohort may use.
export async function listAvailableOfferingSlots(req, res, next) {
  try {
    const { value, error } = Joi.object({
      academicYear: identityFields.academicYear,
      term: identityFields.term,
      major: identityFields.major,
      semester: identityFields.semester
    }).unknown(false).validate(req.query, { abortEarly: false, convert: true });
    if (error) return res.status(400).json({ message: error.message });

    const offerings = await CourseOffering.find({
      academicYear: toOfferingYear(value.academicYear),
      term: value.term,
      status: 'published',
      eligibleGroups: { $elemMatch: { major: value.major, semester: value.semester } }
    }).populate('course', 'code name').sort({ courseCode: 1 });

    res.json({
      offerings: offerings.map(offering => ({
        offeringId: offering._id,
        courseCode: codeOf(offering),
        courseName: nameOf(offering),
        slots: offering.slots.map(slot => ({
          activityType: slot.type,
          groupNumber: String(slot.groupNumber),
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room
        }))
      }))
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/schedule-templates
// Lists existing templates (used by the update form to pick the cohort and show its sessions).
export async function listStandardScheduleTemplates(req, res, next) {
  try {
    const templates = await StandardScheduleTemplate.find({})
      .sort({ academicYear: -1, term: 1, major: 1, semester: 1, studyGroup: 1 })
      .lean();
    res.json({
      currentAcademicYear: await currentAcademicYear(),
      templates: templates.map(t => ({
        academicYear: t.academicYear,
        term: t.term,
        major: t.major,
        semester: t.semester,
        studyGroup: t.studyGroup,
        sessions: t.sessions
      }))
    });
  } catch (err) {
    next(err);
  }
}
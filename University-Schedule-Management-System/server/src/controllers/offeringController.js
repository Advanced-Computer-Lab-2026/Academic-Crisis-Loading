import Joi from 'joi';
import mongoose from 'mongoose';
import { Course } from '../models/Course.js';
import { User } from '../models/User.js';
import { Term } from '../models/Term.js';
import {
  CourseOffering,
  SLOT_TYPES,
  DAYS,
  TERMS,
  MAJORS,
  STATUSES
} from '../models/CourseOffering.js';
import {
  validateOfferingRules,
  findRoomConflicts,
  findSemesterConflicts,
  missingSlotTypes,
  incompleteGroups,
  sessionsFor,
  normalizeRoom,
  roomProblem,
  ROOM_HELP
} from '../services/offeringService.js';
import { CurriculumHours, hoursKey } from '../models/CurriculumHours.js';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const objectId = () => Joi.string().hex().length(24);

const academicYear = Joi.string()
  .pattern(/^\d{4}\/\d{4}$/)
  .custom((v, helpers) => {
    const [a, b] = v.split('/').map(Number);
    return b === a + 1 ? v : helpers.message('academicYear must look like 2026/2027');
  });

// Accepts "h3", "c5 201", "C5201", "d1.203" and stores the standard form (H3, C5.201, D1.203).
const roomField = () =>
  Joi.string()
    .trim()
    .custom((v, helpers) => normalizeRoom(v) ?? helpers.message(ROOM_HELP));

const slotSchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  parentGroup: Joi.number().integer().min(1), // lecture group a tutorial/lab belongs to
  day: Joi.string().valid(...DAYS).required(),
  startTime: Joi.string().pattern(TIME_RE).required(),
  endTime: Joi.string().pattern(TIME_RE).required(),
  room: roomField().required(),
  maxCapacity: Joi.number().integer().min(1).required()
  // assignedCount is intentionally NOT accepted: it is system-managed.
});

const groupSchema = Joi.object({
  major: Joi.string().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required()
});

const hoursField = () => Joi.number().integer().min(0);

const createSchema = Joi.object({
  course: objectId(),
  courseCode: Joi.string().trim(), // e.g. "CSEN 102"
  academicYear: academicYear.required(),
  term: Joi.string().valid(...TERMS).required(),
  // Contact hours are chosen per offering (the course only has credit hours).
  // Optional: when left out they are read from the curriculum sheet by course code.
  lectureHours: hoursField(),
  tutorialHours: hoursField(),
  labHours: hoursField(),
  instructors: Joi.array().items(Joi.string()).unique().default([]),
  eligibleGroups: Joi.array().items(groupSchema).min(1).required(),
  slots: Joi.array().items(slotSchema).min(1).required()
}).xor('course', 'courseCode');

// academicYear / term / course are fixed once created (delete and recreate instead).
const updateSchema = Joi.object({
  lectureHours: hoursField(),
  tutorialHours: hoursField(),
  labHours: hoursField(),
  instructors: Joi.array().items(Joi.string()).unique(),
  eligibleGroups: Joi.array().items(groupSchema).min(1),
  slots: Joi.array().items(slotSchema).min(1)
});

// The course (credit hours only) merged with the contact hours of one offering.
// For each of lecture / tutorial / lab the value is, in this order:
//   1. the one stored on / sent for the offering,
//   2. the one in the "curriculum_hours" collection for this course code,
//   3. the one on the course document (older data), else 0.
const withHours = async (course, hours) => {
  const row = await CurriculumHours.findOne({ key: hoursKey(course.code) }).lean();
  const out = { ...course, hoursSource: {} };
  for (const [type, f] of [['lecture', 'lectureHours'], ['tutorial', 'tutorialHours'], ['lab', 'labHours']]) {
    if (hours[f] != null) {
      out[f] = hours[f];
      out.hoursSource[type] = hours.hoursSource?.[type] ?? 'request';
    } else if (row && row[f] != null) {
      out[f] = row[f];
      out.hoursSource[type] = 'curriculum_hours';
    } else {
      out[f] = course[f] ?? 0;
      out.hoursSource[type] = 'course';
    }
  }
  return out;
};

function publicOffering(o) {
  const course = o.course && o.course.code
    ? { id: o.course._id.toString(), code: o.course.code, name: o.course.name }
    : o.course?.toString() ?? null;

  return {
    id: o._id.toString(),
    course,
    courseCode: o.courseCode ?? (o.course?.code || null),
    courseName: o.courseName ?? (o.course?.name || null),
    academicYear: o.academicYear,
    term: o.term,
    hoursSource: o.hoursSource?.lecture
      ? { lecture: o.hoursSource.lecture, tutorial: o.hoursSource.tutorial, lab: o.hoursSource.lab }
      : null,
    lectureHours: o.lectureHours ?? null,
    tutorialHours: o.tutorialHours ?? null,
    labHours: o.labHours ?? null,
    // Meetings per week for each group (2 hours = 1 session).
    sessionsPerWeek: {
      lecture: sessionsFor(o.lectureHours),
      tutorial: sessionsFor(o.tutorialHours),
      lab: sessionsFor(o.labHours)
    },
    instructors: o.instructors || [],
    eligibleGroups: o.eligibleGroups.map((g) => ({ major: g.major, semester: g.semester })),
    status: o.status,
    publishedAt: o.publishedAt ?? null,
    slots: o.slots.map((s) => ({
      id: s._id.toString(),
      type: s.type,
      groupNumber: s.groupNumber,
      parentGroup: s.parentGroup ?? null,
      day: s.day,
      startTime: s.startTime,
      endTime: s.endTime,
      room: s.room,
      maxCapacity: s.maxCapacity,
      assignedCount: s.assignedCount,
      remainingCapacity: s.maxCapacity - s.assignedCount
    })),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

// Room rule per slot type: lectures in halls, tutorials and labs in buildings C/D.
const roomErrorsFor = (slots) =>
  slots
    .map((x, i) => {
      const problem = roomProblem(x.type, x.room);
      return problem ? `Slot ${i + 1} (${x.type} group ${x.groupNumber}): ${problem}` : null;
    })
    .filter(Boolean);

const POPULATE = [
  { path: 'course', select: 'code name' }
];

const notFound = (res) => res.status(404).json({ message: 'Offering not found' });
const hasStudents = (o) => o.slots.some((s) => s.assignedCount > 0);

// Every id must be an existing user whose role is "instructor".
async function allInstructorsExist(ids) {
  if (!ids || ids.length === 0) return true;
  return (await User.countDocuments({ _id: { $in: ids }, role: 'instructor' })) === ids.length;
}

// Keeps the readable copies of the course code/name on the offering up to date.
const syncCourseInfo = (offering, course) => {
  offering.courseCode = course.code;
  offering.courseName = course.name;
};

// GET /api/offerings/term/:termId
export async function getOfferingsByTerm(req, res, next) {
  try {
    const { termId } = req.params;
    if (!mongoose.isValidObjectId(termId)) {
      return res.status(400).json({ message: 'Invalid Term ID' });
    }

    const term = await Term.findById(termId);
    if (!term) {
      return res.status(404).json({ message: 'Academic Term not found' });
    }

    // Normalize academicYear: replace '-' with '/' to match CourseOffering format (e.g. "2026-2027" -> "2026/2027")
    const normalizedYear = term.academicYear.replace('-', '/');

    const offerings = await CourseOffering.find({
      academicYear: normalizedYear,
      term: term.season
    })
    .sort({ createdAt: -1 })
    .populate(POPULATE);

    res.json({
      term: {
        id: term._id,
        academicYear: term.academicYear,
        season: term.season
      },
      offerings: offerings.map(publicOffering)
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/offerings?academicYear=&term=&status=&courseCode=
export async function getAllOfferings(req, res, next) {
  try {
    const filter = {};
    if (req.query.academicYear) filter.academicYear = req.query.academicYear;
    if (TERMS.includes(req.query.term)) filter.term = req.query.term;
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status;

    if (req.query.courseCode) {
      const course = await Course.findOne({ code: req.query.courseCode });
      if (!course) return res.json({ offerings: [] });
      filter.course = course._id;
    }

    const offerings = await CourseOffering.find(filter)
      .sort({ createdAt: -1 })
      .populate(POPULATE);
    res.json({ offerings: offerings.map(publicOffering) });
  } catch (err) {
    next(err);
  }
}

// GET /api/offerings/:id
export async function getOffering(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const offering = await CourseOffering.findById(req.params.id).populate(POPULATE);
    if (!offering) return notFound(res);
    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// POST /api/offerings  (administrator)
export async function createOffering(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const course = value.course
      ? await Course.findById(value.course).lean()
      : await Course.findOne({ code: value.courseCode }).lean();
    if (!course) return res.status(404).json({ message: 'Course not found in the curriculum' });

    const planned = await withHours(course, value);
    if (planned.lectureHours + planned.tutorialHours + planned.labHours <= 0) {
      return res.status(400).json({
        message:
          `No lecture/tutorial/lab hours found for ${course.code} in the curriculum_hours collection. ` +
          'Send lectureHours, tutorialHours and labHours with the offering (at least one above 0).'
      });
    }

    const errors = [
      ...roomErrorsFor(value.slots),
      ...validateOfferingRules({
        course: planned,
        term: value.term,
        slots: value.slots,
        eligibleGroups: value.eligibleGroups
      })
    ];
    if (errors.length) return res.status(400).json({ message: errors.join('; '), errors });

    const duplicate = await CourseOffering.findOne({
      course: course._id,
      academicYear: value.academicYear,
      term: value.term
    });
    if (duplicate) {
      return res
        .status(409)
        .json({ message: `${course.code} already has an offering for ${value.term} ${value.academicYear}` });
    }

    const conflicts = [
      ...(await findRoomConflicts(value)),
      ...(await findSemesterConflicts({
        course: planned,
        academicYear: value.academicYear,
        term: value.term,
        slots: value.slots,
        eligibleGroups: value.eligibleGroups
      }))
    ];
    if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });

    const offering = await CourseOffering.create({
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      academicYear: value.academicYear,
      term: value.term,
      lectureHours: planned.lectureHours,
      tutorialHours: planned.tutorialHours,
      labHours: planned.labHours,
      hoursSource: planned.hoursSource,
      instructors: value.instructors,
      eligibleGroups: value.eligibleGroups,
      slots: value.slots // status defaults to "draft", assignedCount to 0
    });

    await offering.populate(POPULATE);
    res.status(201).json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/:id  (administrator)
export async function updateOffering(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

    const { value, error } = updateSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true
    });
    if (error) return res.status(400).json({ message: error.message });

    const offering = await CourseOffering.findById(req.params.id);
    if (!offering) return notFound(res);

    const baseCourse = await Course.findById(offering.course).lean();
    if (!baseCourse) return res.status(404).json({ message: 'Course not found in the curriculum' });
    const current = await withHours(baseCourse, offering);
    const course = await withHours(baseCourse, {
      lectureHours: current.lectureHours,
      tutorialHours: current.tutorialHours,
      labHours: current.labHours,
      hoursSource: current.hoursSource,
      ...value
    });

    if (value.instructors && !(await allInstructorsExist(value.instructors))) {
      return res.status(400).json({ message: 'One or more instructors do not exist or are not users with the role "instructor"' });
    }

    if (value.slots && hasStudents(offering)) {
      return res
        .status(409)
        .json({
        message:
          'Slots cannot be replaced while students are assigned to them. ' +
          'Edit them one at a time with PATCH /api/offerings/:id/slots/:slotId'
      });
    }

    const slots = value.slots ?? offering.slots.map((s) => s.toObject());
    const eligibleGroups = value.eligibleGroups ?? offering.eligibleGroups.map((g) => g.toObject());

    const errors = [
      ...(value.slots ? roomErrorsFor(value.slots) : []),
      ...validateOfferingRules({ course, term: offering.term, slots, eligibleGroups })
    ];
    if (offering.status === 'published') {
      const missing = missingSlotTypes(course, slots);
      if (missing.length) errors.push(`A published offering must keep its ${missing.join(', ')} slot(s)`);
      errors.push(...incompleteGroups(course, slots));
    }
    if (errors.length) return res.status(400).json({ message: errors.join('; '), errors });

    if (value.slots || value.eligibleGroups) {
      const conflicts = [
        ...(value.slots
          ? await findRoomConflicts({
              academicYear: offering.academicYear,
              term: offering.term,
              slots,
              excludeId: offering._id
            })
          : []),
        ...(await findSemesterConflicts({
          course,
          academicYear: offering.academicYear,
          term: offering.term,
          slots,
          eligibleGroups,
          excludeId: offering._id
        }))
      ];
      if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });
    }

    Object.assign(offering, value);
    offering.hoursSource = {
      lecture: value.lectureHours != null ? 'request' : course.hoursSource.lecture,
      tutorial: value.tutorialHours != null ? 'request' : course.hoursSource.tutorial,
      lab: value.labHours != null ? 'request' : course.hoursSource.lab
    };
    syncCourseInfo(offering, baseCourse);
    await offering.save();
    await offering.populate(POPULATE);

    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/:id/publish  (administrator)
export async function publishOffering(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const offering = await CourseOffering.findById(req.params.id);
    if (!offering) return notFound(res);
    if (offering.status === 'published') {
      return res.status(409).json({ message: 'Offering is already published' });
    }

    const baseCourse = await Course.findById(offering.course).lean();
    const course = await withHours(baseCourse, offering);
    const missing = missingSlotTypes(course, offering.slots);
    const problems = [
      ...(missing.length ? [`${course.code} still needs at least one ${missing.join(', ')} group`] : []),
      ...incompleteGroups(course, offering.slots)
    ];
    if (problems.length) {
      return res.status(400).json({ message: `Cannot publish: ${problems.join('; ')}`, errors: problems });
    }

    syncCourseInfo(offering, baseCourse);
    offering.status = 'published';
    offering.publishedAt = new Date();
    await offering.save();
    await offering.populate(POPULATE);

    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/offerings/:id  (administrator)
export async function deleteOffering(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const offering = await CourseOffering.findById(req.params.id);
    if (!offering) return notFound(res);
    if (hasStudents(offering)) {
      const groups = offering.slots
        .filter((x) => x.assignedCount > 0)
        .map((x) => `${x.type} group ${x.groupNumber} (${x.assignedCount})`);
      return res.status(409).json({
        message:
          `Cannot delete this offering: students are still assigned to ${groups.join(', ')}. ` +
          'Move or remove those assignments first.'
      });
    }

    await offering.deleteOne();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Single-slot operations
// ---------------------------------------------------------------------------

// type, groupNumber and assignedCount are not editable: a group keeps its identity,
// and the enrollment feature owns the assigned-student count.
const slotUpdateSchema = Joi.object({
  parentGroup: Joi.number().integer().min(1),
  day: Joi.string().valid(...DAYS),
  startTime: Joi.string().pattern(TIME_RE),
  endTime: Joi.string().pattern(TIME_RE),
  room: roomField(),
  maxCapacity: Joi.number().integer().min(1)
}).min(1);

// Loads the offering and its (raw) course, or sends the error response and returns null.
async function loadOffering(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    notFound(res);
    return null;
  }
  const offering = await CourseOffering.findById(req.params.id);
  if (!offering) {
    notFound(res);
    return null;
  }
  const course = await Course.findById(offering.course).lean();
  if (!course) {
    res.status(404).json({ message: 'Course not found in the curriculum' });
    return null;
  }
  syncCourseInfo(offering, course);
  return { offering, course: await withHours(course, offering) };
}

const plainSlots = (offering) => offering.slots.map((x) => x.toObject());
const plainGroups = (offering) => offering.eligibleGroups.map((g) => g.toObject());

// POST /api/offerings/:id/slots  (administrator): add one lecture/tutorial/lab group
export async function addSlot(req, res, next) {
  try {
    const loaded = await loadOffering(req, res);
    if (!loaded) return;
    const { offering, course } = loaded;

    const { value, error } = slotSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const slots = [...plainSlots(offering), value];
    const newSlotRoomProblem = roomProblem(value.type, value.room);
    const errors = [
      ...(newSlotRoomProblem ? [`${value.type} group ${value.groupNumber}: ${newSlotRoomProblem}`] : []),
      ...validateOfferingRules({
        course,
        term: offering.term,
        slots,
        eligibleGroups: plainGroups(offering)
      })
    ];
    if (offering.status === 'published') errors.push(...incompleteGroups(course, slots));
    if (errors.length) return res.status(400).json({ message: errors.join('; '), errors });

    const conflicts = [
      ...(await findRoomConflicts({
        academicYear: offering.academicYear,
        term: offering.term,
        slots: [value],
        excludeId: offering._id
      })),
      ...(await findSemesterConflicts({
        course,
        academicYear: offering.academicYear,
        term: offering.term,
        slots,
        eligibleGroups: plainGroups(offering),
        excludeId: offering._id
      }))
    ];
    if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });

    offering.slots.push(value);
    await offering.save();
    await offering.populate(POPULATE);
    res.status(201).json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/:id/slots/:slotId  (administrator)
export async function updateSlot(req, res, next) {
  try {
    const loaded = await loadOffering(req, res);
    if (!loaded) return;
    const { offering, course } = loaded;

    const slot = mongoose.isValidObjectId(req.params.slotId)
      ? offering.slots.id(req.params.slotId)
      : null;
    if (!slot) return res.status(404).json({ message: 'Slot not found' });

    const { value, error } = slotUpdateSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    // The other weekly meetings of the same group. Capacity and parent group belong to the
    // whole group, so a change to one meeting is applied to all of them.
    const groupMates = offering.slots.filter(
      (x) => !x._id.equals(slot._id) && x.type === slot.type && x.groupNumber === slot.groupNumber
    );
    const isMate = (x) => groupMates.some((m) => m._id.equals(x._id));
    const shared = {};
    if (value.maxCapacity !== undefined) shared.maxCapacity = value.maxCapacity;
    if (value.parentGroup !== undefined) shared.parentGroup = value.parentGroup;

    // Capacity can never drop below the students already assigned.
    const assigned = Math.max(slot.assignedCount, ...groupMates.map((x) => x.assignedCount));
    if (value.maxCapacity !== undefined && value.maxCapacity < assigned) {
      return res.status(409).json({
        message:
          `Capacity cannot be reduced below the assigned-student count ` +
          `(${assigned} students are assigned to ${slot.type} group ${slot.groupNumber})`
      });
    }

    // Rooms are only checked when the admin changes them, so offerings created
    // before the naming rules can still be edited.
    if (value.room !== undefined) {
      const problem = roomProblem(slot.type, value.room);
      if (problem) return res.status(400).json({ message: `${slot.type} group ${slot.groupNumber}: ${problem}` });
    }

    const merged = { ...slot.toObject(), ...value };
    const slots = offering.slots.map((x) =>
      x._id.equals(slot._id) ? merged : isMate(x) ? { ...x.toObject(), ...shared } : x.toObject()
    );

    // Timetable conflicts inside the offering (rooms, lecture vs its tutorials/labs)
    const errors = validateOfferingRules({
      course,
      term: offering.term,
      slots,
      eligibleGroups: plainGroups(offering)
    });
    if (offering.status === 'published') errors.push(...incompleteGroups(course, slots));
    if (errors.length) return res.status(409).json({ message: errors.join('; '), errors });

    // Timetable conflicts with other offerings (room already taken)
    const conflicts = [
      ...(await findRoomConflicts({
        academicYear: offering.academicYear,
        term: offering.term,
        slots: [merged],
        excludeId: offering._id
      })),
      ...(await findSemesterConflicts({
        course,
        academicYear: offering.academicYear,
        term: offering.term,
        slots,
        eligibleGroups: plainGroups(offering),
        excludeId: offering._id
      }))
    ];
    if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });

    slot.set(value);
    groupMates.forEach((m) => m.set(shared));
    await offering.save();
    await offering.populate(POPULATE);
    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/offerings/:id/slots/:slotId  (administrator)
export async function deleteSlot(req, res, next) {
  try {
    const loaded = await loadOffering(req, res);
    if (!loaded) return;
    const { offering, course } = loaded;

    const slot = mongoose.isValidObjectId(req.params.slotId)
      ? offering.slots.id(req.params.slotId)
      : null;
    if (!slot) return res.status(404).json({ message: 'Slot not found' });

    if (slot.assignedCount > 0) {
      return res.status(409).json({
        message:
          `Cannot delete ${slot.type} group ${slot.groupNumber}: ${slot.assignedCount} student(s) ` +
          'are assigned to it. Move or remove those assignments first.'
      });
    }

    const otherMeetings = offering.slots.some(
      (x) => !x._id.equals(slot._id) && x.type === slot.type && x.groupNumber === slot.groupNumber
    );
    if (slot.type === 'lecture' && !otherMeetings) {
      const children = offering.slots.filter((x) => x.parentGroup === slot.groupNumber);
      if (children.length) {
        const names = children.map((x) => `${x.type} group ${x.groupNumber}`).join(', ');
        return res.status(409).json({
          message: `Cannot delete lecture group ${slot.groupNumber}: ${names} still belong to it. Delete or move them first.`
        });
      }
    }

    // A published offering must stay complete.
    if (offering.status === 'published') {
      const remaining = plainSlots(offering).filter((x) => String(x._id) !== String(slot._id));
      const missing = missingSlotTypes(course, remaining);
      const problems = [
        ...(missing.length ? [`it would leave the offering without any ${missing.join(', ')} group`] : []),
        ...incompleteGroups(course, remaining)
      ];
      if (problems.length) {
        return res.status(409).json({
          message: `Cannot delete this group from a published offering: ${problems.join('; ')}`
        });
      }
    }

    const removedId = String(slot._id);
    offering.slots = offering.slots.filter((x) => String(x._id) !== removedId);
    await offering.save();
    await offering.populate(POPULATE);
    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/:id/unpublish  (administrator)
export async function unpublishOffering(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);
    const offering = await CourseOffering.findById(req.params.id);
    if (!offering) return notFound(res);
    if (offering.status !== 'published') {
      return res.status(409).json({ message: 'Offering is not published' });
    }
    if (hasStudents(offering)) {
      return res.status(409).json({
        message: 'Cannot unpublish an offering that has assigned students. Move or remove them first.'
      });
    }

    offering.status = 'draft';
    offering.publishedAt = undefined;
    await offering.save();
    await offering.populate(POPULATE);
    res.json({ offering: publicOffering(offering) });
  } catch (err) {
    next(err);
  }
}
import Joi from 'joi';
import mongoose from 'mongoose';
import { Course } from '../models/Course.js';
import { User } from '../models/User.js';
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
  missingSlotTypes,
  incompleteGroups
} from '../services/offeringService.js';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const objectId = () => Joi.string().hex().length(24);

const academicYear = Joi.string()
  .pattern(/^\d{4}\/\d{4}$/)
  .custom((v, helpers) => {
    const [a, b] = v.split('/').map(Number);
    return b === a + 1 ? v : helpers.message('academicYear must look like 2026/2027');
  });

const slotSchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  parentGroup: Joi.number().integer().min(1), // lecture group a tutorial/lab belongs to
  day: Joi.string().valid(...DAYS).required(),
  startTime: Joi.string().pattern(TIME_RE).required(),
  endTime: Joi.string().pattern(TIME_RE).required(),
  room: Joi.string().trim().uppercase().min(1).max(30).required(),
  maxCapacity: Joi.number().integer().min(1).required()
  // assignedCount is intentionally NOT accepted: it is system-managed.
});

const groupSchema = Joi.object({
  major: Joi.string().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required()
});

const createSchema = Joi.object({
  course: objectId(),
  courseCode: Joi.string().trim(), // e.g. "CSEN 102"
  academicYear: academicYear.required(),
  term: Joi.string().valid(...TERMS).required(),
  instructors: Joi.array().items(objectId()).unique().default([]),
  eligibleGroups: Joi.array().items(groupSchema).min(1).required(),
  slots: Joi.array().items(slotSchema).min(1).required()
}).xor('course', 'courseCode');

// academicYear / term / course are fixed once created (delete and recreate instead).
const updateSchema = Joi.object({
  instructors: Joi.array().items(objectId()).unique(),
  eligibleGroups: Joi.array().items(groupSchema).min(1),
  slots: Joi.array().items(slotSchema).min(1)
});

function publicOffering(o) {
  const course = o.course && o.course.code
    ? { id: o.course._id.toString(), code: o.course.code, name: o.course.name }
    : o.course?.toString() ?? null;

  return {
    id: o._id.toString(),
    course,
    academicYear: o.academicYear,
    term: o.term,
    instructors: (o.instructors || []).map((i) =>
      i && i.name
        ? { id: i._id.toString(), name: i.name, email: i.email }
        : i.toString()
    ),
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

const POPULATE = [
  { path: 'course', select: 'code name' },
  { path: 'instructors', select: 'name email' }
];

const notFound = (res) => res.status(404).json({ message: 'Offering not found' });
const hasStudents = (o) => o.slots.some((s) => s.assignedCount > 0);

async function allInstructorsExist(ids) {
  if (!ids || ids.length === 0) return true;
  return (await User.countDocuments({ _id: { $in: ids } })) === ids.length;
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

    // DEBUG: Log the course object to see actual field names and values
    console.log('DEBUG: Course found in DB:', JSON.stringify(course, null, 2));

    if (!(await allInstructorsExist(value.instructors))) {
      return res.status(400).json({ message: 'One or more instructors do not exist' });
    }

    const errors = validateOfferingRules({
      course,
      term: value.term,
      slots: value.slots,
      eligibleGroups: value.eligibleGroups
    });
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

    const conflicts = await findRoomConflicts(value);
    if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });

    const offering = await CourseOffering.create({
      course: course._id,
      academicYear: value.academicYear,
      term: value.term,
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

    const course = await Course.findById(offering.course).lean();
    if (!course) return res.status(404).json({ message: 'Course not found in the curriculum' });

    if (value.instructors && !(await allInstructorsExist(value.instructors))) {
      return res.status(400).json({ message: 'One or more instructors do not exist' });
    }

    if (value.slots && hasStudents(offering)) {
      return res
        .status(409)
        .json({ message: 'Slots cannot be replaced while students are assigned to them' });
    }

    const slots = value.slots ?? offering.slots.map((s) => s.toObject());
    const eligibleGroups = value.eligibleGroups ?? offering.eligibleGroups.map((g) => g.toObject());

    const errors = validateOfferingRules({ course, term: offering.term, slots, eligibleGroups });
    if (offering.status === 'published') {
      const missing = missingSlotTypes(course, slots);
      if (missing.length) errors.push(`A published offering must keep its ${missing.join(', ')} slot(s)`);
      errors.push(...incompleteGroups(course, slots));
    }
    if (errors.length) return res.status(400).json({ message: errors.join('; '), errors });

    if (value.slots) {
      const conflicts = await findRoomConflicts({
        academicYear: offering.academicYear,
        term: offering.term,
        slots,
        excludeId: offering._id
      });
      if (conflicts.length) return res.status(409).json({ message: conflicts.join('; '), errors: conflicts });
    }

    Object.assign(offering, value);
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

    const course = await Course.findById(offering.course).lean();
    const missing = missingSlotTypes(course, offering.slots);
    const problems = [
      ...(missing.length ? [`${course.code} still needs at least one ${missing.join(', ')} group`] : []),
      ...incompleteGroups(course, offering.slots)
    ];
    if (problems.length) {
      return res.status(400).json({ message: `Cannot publish: ${problems.join('; ')}`, errors: problems });
    }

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
      return res.status(409).json({ message: 'Cannot delete an offering that has assigned students' });
    }

    await offering.deleteOne();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}
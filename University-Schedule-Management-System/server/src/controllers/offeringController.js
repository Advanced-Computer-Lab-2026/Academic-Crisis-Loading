import Joi from 'joi';
import mongoose from 'mongoose';
import { Course } from '../models/Course.js';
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
  hoursProblems,
  lacksRequiredSupport,
  requiredSupportType,
  isElective,
  schedulesBlockingUnpublish,
  sessionsFor,
  overlaps,
  normalizeRoom,
  roomProblem,
  ROOM_HELP
} from '../services/offeringService.js';
import { CurriculumHours, hoursKey } from '../models/CurriculumHours.js';
import { Instructor } from '../models/Instructor.js';
import { termFilter } from '../utils/resolveRef.js';
import { currentTermOf } from '../services/academicYear.js';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const objectId = () => Joi.string().hex().length(24);

// Finds a course by its code, ignoring upper/lower case and spaces, so "csen102", "CSEN 102"
// and "csen 102" all find the course saved as "CSEN 102". Returns a query (chain .lean() etc.).
const findCourseByCode = (code) => {
  const compact = String(code ?? '').replace(/\s+/g, '');
  const pattern = compact
    .split('')
    .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*');
  return Course.findOne({ code: { $regex: `^${pattern}$`, $options: 'i' } });
};

// Academic years can be typed as "2027-2028" or "2027/2028". Offerings store the "/" form.
const YEAR_RE = /^(\d{4})\s*[-/]\s*(\d{4})$/;
const normalizeYear = (v) => {
  const m = YEAR_RE.exec(String(v ?? '').trim());
  return m && Number(m[2]) === Number(m[1]) + 1 ? `${m[1]}/${m[2]}` : null;
};
const YEAR_HELP = 'academicYear must look like 2027-2028 (or 2027/2028)';

const academicYear = Joi.string()
  .trim()
  .custom((v, helpers) => normalizeYear(v) ?? helpers.message(YEAR_HELP));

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
const updateSlotSchema = slotSchema.keys({ id: objectId() });

const groupSchema = Joi.object({
  major: Joi.string().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required()
});

const hoursField = () => Joi.number().integer().min(0);

// Instructors are sent by name or by id, e.g. ["Dr. Ahmed", "665f...a1"]. They must exist in
// the "instructors" collection; the offering stores their ids.
const instructorNames = () => Joi.array().items(Joi.string().trim().min(1)).unique();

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
  instructors: instructorNames().default([]),
  eligibleGroups: Joi.array().items(groupSchema).min(1).required(),
  slots: Joi.array().items(slotSchema).min(1).required()
}).xor('course', 'courseCode');

const duplicateTermSchema = Joi.object({
  sourceAcademicYear: academicYear.required(),
  sourceSeason: Joi.string().valid(...TERMS).required(),
  targetTermId: objectId().required()
});

// academicYear / term / course are fixed once created (delete and recreate instead).
const updateSchema = Joi.object({
  lectureHours: hoursField(),
  tutorialHours: hoursField(),
  labHours: hoursField(),
  instructors: instructorNames(),
  eligibleGroups: Joi.array().items(groupSchema).min(1),
  slots: Joi.array().items(updateSlotSchema).min(1)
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
  const assignedStudentCount = (o.slots || []).reduce((sum, s) => sum + (s.assignedCount || 0), 0);
  const totalCapacity = (o.slots || []).reduce((sum, s) => sum + (s.maxCapacity || 0), 0);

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
    // Populated instructors become small objects; unpopulated ones stay plain ids.
    instructors: (o.instructors || []).map((i) =>
      i && i.name
        ? { id: i._id.toString(), name: i.name }
        : String(i)
    ),
    eligibleGroups: o.eligibleGroups.map((g) => ({ major: g.major, semester: g.semester })),
    status: o.status,
    publishedAt: o.publishedAt ?? null,
    assignedStudentCount,
    totalCapacity,
    remainingCapacity: totalCapacity - assignedStudentCount,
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
  { path: 'course', select: 'code name' },
  { path: 'instructors', select: 'name' }
];

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

// :id can be an offering's Mongo id OR a course code such as "CSEN 102".
// With a course code, add ?academicYear=2026/2027&term=Fall when the course has several offerings.
// Returns { offering } or { error: { status, message } }.
async function findOfferingByRef(req, { populate = false } = {}) {
  const ref = String(req.params.id ?? '').trim();
  const notFoundErr = { error: { status: 404, message: 'Offering not found' } };
  if (!ref) return notFoundErr;

  if (OBJECT_ID_RE.test(ref)) {
    const q = CourseOffering.findById(ref);
    const offering = await (populate ? q.populate(POPULATE) : q);
    return offering ? { offering } : notFoundErr;
  }

  const course = await findCourseByCode(ref).select('_id').lean();
  if (!course) return notFoundErr;

  const filter = { course: course._id };
  if (req.query.academicYear) {
    const year = normalizeYear(req.query.academicYear);
    if (!year) return { error: { status: 400, message: YEAR_HELP } };
    filter.academicYear = year;
  }
  if (req.query.term) {
    if (!TERMS.includes(req.query.term)) {
      return { error: { status: 400, message: `term must be one of ${TERMS.join(', ')}` } };
    }
    filter.term = req.query.term;
  }

  let q = CourseOffering.find(filter).sort({ createdAt: -1 }).limit(10);
  if (populate) q = q.populate(POPULATE);
  const found = await q;
  if (!found.length) return notFoundErr;
  if (found.length > 1) {
    return {
      error: {
        status: 409,
        message: `${ref} has more than one offering (${found
          .map((o) => `${o.academicYear} ${o.term}`)
          .join(', ')}). Add academicYear and term to choose one.`
      }
    };
  }
  return { offering: found[0] };
}

const sendRefError = (res, found) =>
  res.status(found.error.status).json({ message: found.error.message });

// Turns instructors into ids from the "instructors" collection. Each entry can be a name
// (case-insensitive) or an id, so ["Dr. Ahmed", "665f1c2e8a1b2c3d4e5f6a7b"] both work.
// Returns { ids, unknown } where unknown lists the entries that were not found.
async function resolveInstructors(entries = []) {
  if (!entries.length) return { ids: [], unknown: [] };
  const isId = (e) => /^[a-f\d]{24}$/i.test(e);
  const escape = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const idEntries = entries.filter(isId);
  const nameEntries = entries.filter((e) => !isId(e));

  const or = [
    ...(idEntries.length ? [{ _id: { $in: idEntries } }] : []),
    ...nameEntries.map((n) => ({ name: { $regex: `^${escape(n)}$`, $options: 'i' } }))
  ];
  const found = await Instructor.find({ $or: or }).lean();

  const byId = new Map(found.map((i) => [String(i._id), i._id]));
  const byName = new Map(found.map((i) => [i.name.trim().toLowerCase(), i._id]));
  const lookup = (e) => (isId(e) ? byId.get(e.toLowerCase()) : byName.get(e.trim().toLowerCase()));

  const unknown = entries.filter((e) => !lookup(e));
  const ids = [...new Set(entries.filter((e) => lookup(e)).map((e) => String(lookup(e))))];
  return { ids, unknown };
}

const notFound = (res) => res.status(404).json({ message: 'Offering not found' });
const hasStudents = (o) => o.slots.some((s) => s.assignedCount > 0);

// Offerings made before hours were stored on the offering have none. Copy the resolved
// hours (and where they came from) onto the offering the next time it is saved.
const backfillHours = (offering, merged) => {
  if (offering.lectureHours != null && offering.tutorialHours != null && offering.labHours != null) return;
  offering.lectureHours = merged.lectureHours;
  offering.tutorialHours = merged.tutorialHours;
  offering.labHours = merged.labHours;
  offering.hoursSource = { ...merged.hoursSource };
};

// Keeps the readable copies of the course code/name on the offering up to date.
const syncCourseInfo = (offering, course) => {
  offering.courseCode = course.code;
  offering.courseName = course.name;
};

// ---- Academic term helpers (offerings store the year as "2026/2027", terms as "2026-2027") ----
const offeringFilterForTerm = (term) => ({
  academicYear: normalizeYear(term.academicYear) ?? term.academicYear,
  term: term.season
});
const publicTerm = (term) => ({ id: term._id, academicYear: term.academicYear, season: term.season });

const instructorId = (instructor) => String(instructor?._id ?? instructor);
const instructorName = (instructor) => instructor?.name || 'an assigned instructor';

function termOrder(year, season) {
  const firstYear = Number(String(year).split(/[/-]/)[0]);
  const seasonOrder = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 }[season];
  return firstYear * 4 + seasonOrder;
}

function conflictsBetween(first, second) {
  const messages = [];
  const sharedInstructors = (first.instructors || []).filter((instructor) => instructor &&
    (second.instructors || []).some((other) => instructorId(other) === instructorId(instructor))
  );

  for (const firstSlot of first.slots || []) {
    for (const secondSlot of second.slots || []) {
      if (!overlaps(firstSlot, secondSlot)) continue;

      if (firstSlot.room.trim().toUpperCase() === secondSlot.room.trim().toUpperCase()) {
        messages.push(
          `Room ${firstSlot.room} is double-booked on ${firstSlot.day} ` +
          `${firstSlot.startTime}-${firstSlot.endTime} with ${second.courseCode || 'another offering'}`
        );
      }

      for (const instructor of sharedInstructors) {
        messages.push(
          `${instructorName(instructor)} has overlapping sessions on ${firstSlot.day} ` +
          `${firstSlot.startTime}-${firstSlot.endTime} with ${second.courseCode || 'another offering'}`
        );
      }
    }
  }
  return messages;
}

function conflictsWithin(offering) {
  const messages = [];
  const slots = offering.slots || [];
  const instructors = offering.instructors || [];

  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      const first = slots[i];
      const second = slots[j];
      if (!overlaps(first, second)) continue;

      if (first.room.trim().toUpperCase() === second.room.trim().toUpperCase()) {
        messages.push(
          `Room ${first.room} is double-booked on ${first.day} ${first.startTime}-${first.endTime} ` +
          `between ${offering.courseCode} groups ${first.groupNumber} and ${second.groupNumber}`
        );
      }
      for (const instructor of instructors) {
        messages.push(
          `${instructorName(instructor)} has overlapping ${offering.courseCode} sessions on ${first.day} ` +
          `${first.startTime}-${first.endTime} (groups ${first.groupNumber} and ${second.groupNumber})`
        );
      }
    }
  }
  return messages;
}

// Returns the term, or null after sending the 400 / 404 response.
async function loadTerm(req, res) {
  // "2027/2028-Fall" is treated the same as "2027-2028-Fall".
  const ref = String(req.params.termId ?? '').trim().replace(/^(\d{4})\s*\/\s*(\d{4})/, '$1-$2');
  const filter = termFilter(ref);
  if (!filter) {
    res.status(400).json({ message: 'Use a term id or the form 2027-2028-Fall (2027/2028-Fall also works)' });
    return null;
  }
  const term = await Term.findOne(filter);
  if (!term) {
    res.status(404).json({ message: 'Academic Term not found' });
    return null;
  }
  return term;
}

// GET /api/offerings/term/:termId
export async function getOfferingsByTerm(req, res, next) {
  try {
    const term = await loadTerm(req, res);
    if (!term) return;

    const offerings = await CourseOffering.find(offeringFilterForTerm(term))
      .sort({ createdAt: -1 })
      .populate(POPULATE);

    res.json({ term: publicTerm(term), offerings: offerings.map(publicOffering) });
  } catch (err) {
    next(err);
  }
}

// GET /api/offerings?academicYear=&term=&status=&courseCode=
export async function getAllOfferings(req, res, next) {
  try {
    const filter = {};
    if (req.query.academicYear) {
      const year = normalizeYear(req.query.academicYear);
      if (!year) return res.status(400).json({ message: YEAR_HELP });
      filter.academicYear = year;
    }
    if (TERMS.includes(req.query.term)) filter.term = req.query.term;
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status;

    if (req.query.courseCode) {
      const course = await findCourseByCode(req.query.courseCode);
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

// POST /api/offerings/duplicate (administrator)
export async function duplicateOfferings(req, res, next) {
  try {
    const { value, error } = duplicateTermSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const sourceYear = normalizeYear(value.sourceAcademicYear);
    const targetTerm = await Term.findById(value.targetTermId);
    if (!targetTerm) return res.status(404).json({ message: 'Target academic term not found' });

    const targetYear = normalizeYear(targetTerm.academicYear);
    if (!targetYear) {
      return res.status(400).json({ message: 'The target term has an invalid academic year' });
    }
    if (termOrder(sourceYear, value.sourceSeason) >= termOrder(targetYear, targetTerm.season)) {
      return res.status(400).json({ message: 'Choose a source term that comes before the target term' });
    }
    // Requirement 24: offerings are copied from a PREVIOUS term, so the source is the current term at the latest.
    const current = currentTermOf(await Term.find().lean());
    if (!current || termOrder(sourceYear, value.sourceSeason) > termOrder(normalizeYear(current.academicYear), current.season)) {
      return res.status(400).json({
        message: current
          ? `Choose the current term (${current.season} ${current.academicYear}) or an earlier one as the source; ${value.sourceSeason} ${sourceYear} has not started yet.`
          : 'Choose a term that has already started as the source.'
      });
    }

    const sourceOfferings = await CourseOffering.find({
      academicYear: sourceYear,
      term: value.sourceSeason
    }).populate(POPULATE);
    if (!sourceOfferings.length) {
      return res.status(404).json({ message: 'No course offerings were found in the selected source term' });
    }

    const targetOfferings = await CourseOffering.find({
      academicYear: targetYear,
      term: targetTerm.season
    }).populate(POPULATE);
    const copied = [];
    const skipped = [];

    for (const source of sourceOfferings) {
      const courseId = String(source.course?._id ?? source.course);
      const courseCode = source.courseCode || source.course?.code || courseId;
      if (!source.course?._id) {
        skipped.push({ courseCode, reason: 'The course record for this source offering no longer exists' });
        continue;
      }

      const alreadyExists = targetOfferings.some((offering) =>
        String(offering.course?._id ?? offering.course) === courseId
      );
      if (alreadyExists) {
        skipped.push({ courseCode, reason: 'An offering for this course already exists in the target term' });
        continue;
      }

      const payload = {
        course: source.course._id,
        courseCode,
        courseName: source.courseName || source.course.name,
        academicYear: targetYear,
        term: targetTerm.season,
        lectureHours: source.lectureHours,
        tutorialHours: source.tutorialHours,
        labHours: source.labHours,
        hoursSource: source.hoursSource
          ? {
              lecture: source.hoursSource.lecture,
              tutorial: source.hoursSource.tutorial,
              lab: source.hoursSource.lab
            }
          : undefined,
        instructors: (source.instructors || []).map((instructor) => instructor?._id ?? instructor),
        eligibleGroups: (source.eligibleGroups || []).map((group) => ({
          major: group.major,
          semester: group.semester
        })),
        status: 'draft',
        slots: (source.slots || []).map((slot) => ({
          type: slot.type,
          groupNumber: slot.groupNumber,
          ...(slot.parentGroup != null ? { parentGroup: slot.parentGroup } : {}),
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room,
          maxCapacity: slot.maxCapacity,
          assignedCount: 0
        }))
      };
      const candidate = { ...payload, instructors: source.instructors || [] };
      const conflicts = new Set(conflictsWithin(candidate));
      for (const existing of targetOfferings) {
        for (const message of conflictsBetween(candidate, existing)) conflicts.add(message);
      }

      try {
        const offering = await CourseOffering.create(payload);
        copied.push({
          id: String(offering._id),
          courseCode,
          status: 'draft',
          conflicts: [...conflicts]
        });
        targetOfferings.push(candidate);
      } catch (createError) {
        if (createError.code !== 11000) throw createError;
        skipped.push({
          courseCode,
          reason: 'An offering for this course was created in the target term during this copy'
        });
      }
    }

    res.status(201).json({
      source: { academicYear: sourceYear, season: value.sourceSeason },
      target: publicTerm(targetTerm),
      summary: {
        copied: copied.length,
        skipped: skipped.length,
        withConflicts: copied.filter((offering) => offering.conflicts.length > 0).length
      },
      copied,
      skipped
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/offerings/:id
export async function getOffering(req, res, next) {
  try {
    const found = await findOfferingByRef(req, { populate: true });
    if (found.error) return sendRefError(res, found);
    const { offering } = found;
    res.json({
      offering: offering.status === 'published'
        ? publicOffering(offering)
        : await offeringWithPublishReadiness(offering)
    });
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
      : await findCourseByCode(value.courseCode).lean();
    if (!course) return res.status(404).json({ message: 'Course not found in the curriculum' });

    const { ids: instructorIds, unknown } = await resolveInstructors(value.instructors);
    if (unknown.length) {
      return res.status(400).json({ message: `Instructor(s) not found: ${unknown.join(', ')}` });
    }
    if (value.instructors) value.instructors = instructorIds;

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
        eligibleGroups: value.eligibleGroups,
        allowMissingLecture: true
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
    const { value, error } = updateSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true
    });
    if (error) return res.status(400).json({ message: error.message });

    const found = await findOfferingByRef(req);
    if (found.error) return sendRefError(res, found);
    const { offering } = found;

    const { ids: instructorIds, unknown } = await resolveInstructors(value.instructors);
    if (unknown.length) {
      return res.status(400).json({ message: `Instructor(s) not found: ${unknown.join(', ')}` });
    }
    if (value.instructors) value.instructors = instructorIds;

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

    if (value.slots) {
      const currentSlots = new Map(offering.slots.map((slot) => [String(slot._id).toLowerCase(), slot]));
      const incomingIds = new Set();
      const usesStableIds = value.slots.some((slot) => slot.id);
      for (const slot of value.slots) {
        if (!slot.id) continue;
        const id = String(slot.id).toLowerCase();
        if (incomingIds.has(id)) return res.status(400).json({ message: 'A meeting was included more than once.' });
        incomingIds.add(id);
        const existing = currentSlots.get(id);
        if (!existing) return res.status(400).json({ message: 'A meeting does not belong to this offering.' });
        if (existing.assignedCount > 0 && (existing.type !== slot.type || existing.groupNumber !== slot.groupNumber)) {
          return res.status(409).json({ message: 'Meeting type and group number cannot change while students are assigned.' });
        }
      }

      if (hasStudents(offering)) {
        if (!usesStableIds) {
          return res.status(409).json({
            message: 'Meetings cannot be replaced without their existing IDs while students are assigned.'
          });
        }
        const removedAssignedMeeting = offering.slots.some((slot) =>
          slot.assignedCount > 0 && !incomingIds.has(String(slot._id).toLowerCase())
        );
        if (removedAssignedMeeting) {
          return res.status(409).json({ message: 'Meetings with assigned students cannot be removed.' });
        }
      }

      value.slots = value.slots.map(({ id, ...slot }) => {
        const existing = id ? currentSlots.get(String(id).toLowerCase()) : null;
        return existing
          ? { ...slot, _id: existing._id, assignedCount: existing.assignedCount }
          : slot;
      });
      const overCapacity = value.slots.find((slot) => (slot.assignedCount || 0) > slot.maxCapacity);
      if (overCapacity) {
        return res.status(409).json({
          message: `Capacity cannot be reduced below the assigned-student count (${overCapacity.assignedCount} students are assigned to ${overCapacity.type} group ${overCapacity.groupNumber}).`
        });
      }
    }

    const slots = value.slots ?? offering.slots.map((s) => s.toObject());
    const eligibleGroups = value.eligibleGroups ?? offering.eligibleGroups.map((g) => g.toObject());

    const errors = [
      ...(value.slots ? roomErrorsFor(value.slots) : []),
      ...validateOfferingRules({ course, term: offering.term, slots, eligibleGroups, allowMissingLecture: true })
    ];
    if (offering.status === 'published' && value.slots && lacksRequiredSupport(course, slots)) {
      errors.push(`${course.code} is not an elective, so a published offering must keep at least one ${requiredSupportType(course)}`);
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
    offering.lectureHours = course.lectureHours;
    offering.tutorialHours = course.tutorialHours;
    offering.labHours = course.labHours;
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

// What stops an offering from being published (empty list = ready).
async function publishProblems(offering) {
  const baseCourse = await Course.findById(offering.course).lean();
  if (!baseCourse) return { baseCourse: null, course: null, problems: ['its course is no longer in the curriculum'] };
  const course = await withHours(baseCourse, offering);
  const missing = missingSlotTypes(course, offering.slots);
  const problems = [
    ...(missing.length ? [`${course.code} still needs at least one ${missing.join(', ')} group`] : []),
    ...hoursProblems(course, offering.slots),
    ...incompleteGroups(course, offering.slots)
  ];
  return { baseCourse, course, problems };
}

async function offeringWithPublishReadiness(offering) {
  const { problems } = await publishProblems(offering);
  return {
    ...publicOffering(offering),
    publishReadiness: {
      ready: problems.length === 0,
      problems
    }
  };
}

// What stops an offering from being unpublished (empty list = allowed).
async function unpublishBlockers(offering) {
  const blockers = [];
  if (hasStudents(offering)) blockers.push('it has assigned students (move or remove them first)');
  blockers.push(...(await schedulesBlockingUnpublish(offering)));
  return blockers;
}

// PATCH /api/offerings/:id/publish  (administrator)
export async function publishOffering(req, res, next) {
  try {
    const found = await findOfferingByRef(req);
    if (found.error) return sendRefError(res, found);
    const { offering } = found;
    if (offering.status === 'published') {
      return res.status(409).json({ message: 'Offering is already published' });
    }

    const { baseCourse, course, problems } = await publishProblems(offering);
    if (problems.length) {
      return res.status(400).json({ message: `Cannot publish: ${problems.join('; ')}`, errors: problems });
    }
    backfillHours(offering, course);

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
    const found = await findOfferingByRef(req);
    if (found.error) return sendRefError(res, found);
    const { offering } = found;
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
  const found = await findOfferingByRef(req);
  if (found.error) {
    sendRefError(res, found);
    return null;
  }
  const { offering } = found;
  const course = await Course.findById(offering.course).lean();
  if (!course) {
    res.status(404).json({ message: 'Course not found in the curriculum' });
    return null;
  }
  syncCourseInfo(offering, course);
  const merged = await withHours(course, offering);
  backfillHours(offering, merged);
  return { offering, course: merged };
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
        eligibleGroups: plainGroups(offering),
        allowMissingLecture: true
      })
    ];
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
      eligibleGroups: plainGroups(offering),
      allowMissingLecture: true
    });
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

    // All the weekly meetings of the group this slot belongs to (e.g. the 2 tutorials of tutorial group 1).
    const groupSlots = offering.slots.filter(
      (x) => x.type === slot.type && x.groupNumber === slot.groupNumber
    );
    // ?group=true deletes the whole group (all its weekly meetings) in one go.
    const wholeGroup = req.query.group === 'true';
    const toRemove = wholeGroup ? groupSlots : [slot];

    const withStudents = toRemove.filter((x) => x.assignedCount > 0);
    if (withStudents.length) {
      return res.status(409).json({
        message:
          `Cannot delete ${slot.type} group ${slot.groupNumber}: ` +
          `${Math.max(...withStudents.map((x) => x.assignedCount))} student(s) ` +
          'are assigned to it. Move or remove those assignments first.'
      });
    }

    // A group must keep all the weekly sessions its hours require. MATH 103 has 4 tutorial hours,
    // so every tutorial group needs 2 tutorials: deleting just one of them is not allowed.
    // To remove the group, delete all of it with ?group=true.
    // Electives are exempt for tutorials and labs: they can be deleted freely (an elective may be
    // lecture-only). Lectures of an elective still follow the rule.
    const freeToDelete = isElective(course) && slot.type !== 'lecture';
    if (!wholeGroup && !freeToDelete) {
      const hours = course[`${slot.type}Hours`] || 0;
      const needed = sessionsFor(hours);
      const left = groupSlots.length - 1;
      if (left > 0 && left < needed) {
        return res.status(409).json({
          message:
            `Cannot delete one ${slot.type} of ${slot.type} group ${slot.groupNumber}: ${course.code} has ` +
            `${hours} ${slot.type} hours, so every ${slot.type} group must have ${needed} ${slot.type}s a week ` +
            `(it would be left with ${left}). To remove the whole group, delete it with ?group=true.`
        });
      }
    }

    // Only electives can be lecture-only. A published offering of any other course must keep at
    // least one slot of EACH type it has hours for: a tutorial AND a lab (drafts can delete freely).
    const requiredTypes = isElective(course)
      ? []
      : ['tutorial', 'lab'].filter((t) => (course[`${t}Hours`] || 0) > 0);
    if (offering.status === 'published' && requiredTypes.includes(slot.type)) {
      const removedIds = new Set(toRemove.map((x) => String(x._id)));
      const typeLeft = plainSlots(offering).some(
        (x) => x.type === slot.type && !removedIds.has(String(x._id))
      );
      if (!typeLeft) {
        const hours = course[`${slot.type}Hours`];
        const n = sessionsFor(hours);
        return res.status(409).json({
          message:
            `Cannot delete the last ${slot.type} of ${course.code}: it has ${hours} ${slot.type} hours, ` +
            `so it must have ${n} ${slot.type}${n === 1 ? '' : 's'} a week.`
        });
      }
    }

    // A published offering of a course with lecture hours must keep at least one lecture
    // (this applies to electives too: they can be lecture-only, but never without lectures).
    if (offering.status === 'published' && slot.type === 'lecture' && (course.lectureHours || 0) > 0) {
      const gone = new Set(toRemove.map((x) => String(x._id)));
      const lecturesLeft = plainSlots(offering).some(
        (x) => x.type === 'lecture' && !gone.has(String(x._id))
      );
      if (!lecturesLeft) {
        return res.status(409).json({
          message:
            `Cannot delete the last lecture of ${course.code}: it has ` +
            `${course.lectureHours} lecture hours, so it must have at least one lecture.`
        });
      }
    }

    const removedIds = new Set(toRemove.map((x) => String(x._id)));
    offering.slots = offering.slots.filter((x) => !removedIds.has(String(x._id)));

    // Deleting a lecture only deletes that lecture. If its tutorials / labs stay behind,
    // the response warns that the lecture group needs to be added again.
    const warnings = incompleteGroups(course, plainSlots(offering)).filter((m) => m.endsWith('needs to be added'));

    await offering.save();
    await offering.populate(POPULATE);
    res.json({ offering: publicOffering(offering), ...(warnings.length ? { warnings } : {}) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/:id/unpublish  (administrator)
export async function unpublishOffering(req, res, next) {
  try {
    const found = await findOfferingByRef(req);
    if (found.error) return sendRefError(res, found);
    const { offering } = found;
    if (offering.status !== 'published') {
      return res.status(409).json({ message: 'Offering is not published' });
    }
    const blockers = await unpublishBlockers(offering);
    if (blockers.length) {
      return res.status(409).json({
        message: `Cannot unpublish this offering: ${blockers.join('; ')}`,
        errors: blockers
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

// PATCH /api/offerings/term/:termId/publish
// Publishes every draft offering of the term. All or nothing: if one offering is not
// ready, none is published and the response lists what each one is missing.
export async function publishTermOfferings(req, res, next) {
  try {
    const term = await loadTerm(req, res);
    if (!term) return;

    const filter = offeringFilterForTerm(term);
    const offerings = await CourseOffering.find(filter);
    if (!offerings.length) {
      return res.status(404).json({ message: 'This term has no course offerings' });
    }
    const drafts = offerings.filter((o) => o.status !== 'published');
    if (!drafts.length) {
      return res.status(409).json({ message: 'All offerings of this term are already published' });
    }

    const ready = [];
    const errors = [];
    for (const offering of drafts) {
      const { baseCourse, course, problems } = await publishProblems(offering);
      if (problems.length) {
        errors.push({
          offeringId: offering._id.toString(),
          courseCode: baseCourse?.code ?? offering.courseCode ?? null,
          problems
        });
      } else {
        ready.push({ offering, baseCourse, course });
      }
    }
    if (errors.length) {
      return res.status(400).json({
        message: `Cannot publish the term: ${errors.length} of ${drafts.length} offering(s) are not ready. Nothing was published.`,
        errors
      });
    }

    const now = new Date();
    for (const { offering, baseCourse, course } of ready) {
      backfillHours(offering, course);
      syncCourseInfo(offering, baseCourse);
      offering.status = 'published';
      offering.publishedAt = now;
      await offering.save();
    }

    const updated = await CourseOffering.find(filter).sort({ createdAt: -1 }).populate(POPULATE);
    res.json({
      term: publicTerm(term),
      publishedCount: ready.length,
      alreadyPublishedCount: offerings.length - drafts.length,
      offerings: updated.map(publicOffering)
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/offerings/term/:termId/unpublish
// Unpublishes every published offering of the term. All or nothing: if one offering has
// assigned students or is used by an active / processed schedule, none is unpublished.
export async function unpublishTermOfferings(req, res, next) {
  try {
    const term = await loadTerm(req, res);
    if (!term) return;

    const filter = offeringFilterForTerm(term);
    const offerings = await CourseOffering.find(filter);
    if (!offerings.length) {
      return res.status(404).json({ message: 'This term has no course offerings' });
    }
    const published = offerings.filter((o) => o.status === 'published');
    if (!published.length) {
      return res.status(409).json({ message: 'No offering of this term is published' });
    }

    const errors = [];
    for (const offering of published) {
      const blockers = await unpublishBlockers(offering);
      if (blockers.length) {
        errors.push({
          offeringId: offering._id.toString(),
          courseCode: offering.courseCode ?? null,
          problems: blockers
        });
      }
    }
    if (errors.length) {
      return res.status(409).json({
        message: `Cannot unpublish the term: ${errors.length} of ${published.length} offering(s) are blocked. Nothing was unpublished.`,
        errors
      });
    }

    for (const offering of published) {
      offering.status = 'draft';
      offering.publishedAt = undefined;
      await offering.save();
    }

    const updated = await CourseOffering.find(filter).sort({ createdAt: -1 }).populate(POPULATE);
    res.json({
      term: publicTerm(term),
      unpublishedCount: published.length,
      offerings: updated.map(publicOffering)
    });
  } catch (err) {
    next(err);
  }
}
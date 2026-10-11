import Joi from 'joi';
import mongoose from 'mongoose';
import { parse } from 'csv-parse/sync';
import { Course } from '../models/Course.js';

const COURSE_TYPES = ['core', 'elective', 'huma'];
const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
const FACULTIES = ['MET'];
const MAJORS = ['CSEN', 'DMET'];

const fields = {
  code: Joi.string().trim().min(3).max(20),
  name: Joi.string().trim().min(1).max(150),
  creditHours: Joi.number().min(0),
  lectureHours: Joi.number().min(0),
  tutorialHours: Joi.number().min(0),
  labHours: Joi.number().min(0),
  courseType: Joi.string().valid(...COURSE_TYPES),
  faculty: Joi.string().trim().valid(...FACULTIES),
  majors: Joi.array().items(Joi.string().trim().valid(...MAJORS)),
  recommendedSemester: Joi.number().integer().min(1).max(10),
  recommendedSemesterByMajor: Joi.object().unknown(true),
  offeringSeasons: Joi.array().items(Joi.string().valid(...SEASONS)).min(1),
  prerequisites: Joi.array().items(Joi.string().trim())
};

const createSchema = Joi.object({
  ...fields,
  code: fields.code.required(),
  name: fields.name.required(),
  creditHours: fields.creditHours.required(),
  courseType: fields.courseType.required(),
  faculty: fields.faculty.required(),
  recommendedSemester: fields.recommendedSemester.required(),
  offeringSeasons: fields.offeringSeasons.required()
});

// code is the identifier other courses reference in `prerequisites`, so it can't be changed
const updateSchema = Joi.object({ ...fields, code: Joi.forbidden() }).min(1);

// Same rules apply to every CSV row
const rowSchema = createSchema;

const CSV_COLUMNS = [
  'code', 'name', 'creditHours', 'courseType', 'faculty',
  'recommendedSemester', 'offeringSeasons', 'prerequisites'
]; // 'majors' is optional

function publicCourse(c) {
  return {
    id: c._id.toString(),
    code: c.code,
    name: c.name,
    creditHours: c.creditHours,
    credits: c.credits,
    lectureHours: c.lectureHours,
    tutorialHours: c.tutorialHours,
    labHours: c.labHours,
    courseType: c.courseType,
    faculty: c.faculty,
    majors: c.majors,
    recommendedSemester: c.recommendedSemester,
    recommendedSemesterByMajor: c.recommendedSemesterByMajor,
    offeringSeasons: c.offeringSeasons,
    prerequisites: c.prerequisites,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt
  };
}

async function findUnknownPrereqs(prereqs, alsoKnown = new Set()) {
  if (!prereqs?.length) return [];
  const found = await Course.find({ code: { $in: prereqs } }).select('code').lean();
  const known = new Set([...found.map((c) => c.code), ...alsoKnown]);
  return prereqs.filter((p) => !known.has(p));
}

// POST /api/courses
export async function createCourse(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    if (value.prerequisites?.includes(value.code))
      return res.status(400).json({ message: 'A course cannot be its own prerequisite' });

    const unknown = await findUnknownPrereqs(value.prerequisites);
    if (unknown.length)
      return res.status(400).json({ message: `Unknown prerequisite(s): ${unknown.join(', ')}` });

    const existing = await Course.findOne({ code: value.code });
    if (existing) return res.status(409).json({ message: 'Course code already exists' });

    // The Course model also requires `credits`; keep it equal to creditHours.
    const course = await Course.create({ ...value, credits: value.creditHours });
    res.status(201).json({ course: publicCourse(course) });
  } catch (err) { next(err); }
}

// PATCH /api/courses/:id   (:id can be the Mongo id OR the course code)
export async function updateCourse(req, res, next) {
  try {
    const { value, error } = updateSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const { id } = req.params;
    const course = mongoose.isValidObjectId(id)
      ? await Course.findById(id)
      : await Course.findOne({ code: id });
    if (!course) return res.status(404).json({ message: 'Course not found' });

    if (value.prerequisites) {
      if (value.prerequisites.includes(course.code))
        return res.status(400).json({ message: 'A course cannot be its own prerequisite' });
      const unknown = await findUnknownPrereqs(value.prerequisites);
      if (unknown.length)
        return res.status(400).json({ message: `Unknown prerequisite(s): ${unknown.join(', ')}` });
    }

    Object.assign(course, value);
    if (value.creditHours != null) course.credits = value.creditHours;
    await course.save();
    res.json({ course: publicCourse(course) });
  } catch (err) { next(err); }
}

// DELETE /api/courses/:id   (:id can be the Mongo id OR the course code)
export async function deleteCourse(req, res, next) {
  try {
    const { id } = req.params;
    const course = mongoose.isValidObjectId(id)
      ? await Course.findById(id)
      : await Course.findOne({ code: id });
    if (!course) return res.status(404).json({ message: 'Course not found' });
 
    // don't leave other courses pointing at a course that no longer exists
    const dependents = await Course.find({ prerequisites: course.code }).select('code').lean();
    if (dependents.length) {
      return res.status(409).json({
        message: `Cannot delete ${course.code}: it is a prerequisite of ${dependents.map((d) => d.code).join(', ')}`
      });
    }
 
    await course.deleteOne();
    res.json({ ok: true, deleted: course.code });
  } catch (err) { next(err); }
}

// GET /api/courses?courseType=&faculty=&major=&semester=&season=&q=
export async function getAllCourses(req, res, next) {
  try {
    const { courseType, faculty, major, semester, season, q } = req.query;
    const filter = {};
    if (courseType) filter.courseType = courseType;
    if (faculty) filter.faculty = faculty;
    if (major) filter.majors = major;
    if (semester) filter.recommendedSemester = Number(semester);
    if (season) filter.offeringSeasons = season;
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ code: rx }, { name: rx }];
    }

    const courses = await Course.find(filter).sort({ recommendedSemester: 1, code: 1 });
    res.json({ count: courses.length, courses: courses.map(publicCourse) });
  } catch (err) { next(err); }
}

// GET /api/courses/:id   (:id can be the Mongo id OR the course code, e.g. "CSEN%20102")
export async function getCourse(req, res, next) {
  try {
    const { id } = req.params;
    const course = mongoose.isValidObjectId(id)
      ? await Course.findById(id)
      : await Course.findOne({ code: id });
    if (!course) return res.status(404).json({ message: 'Course not found' });
    res.json({ course: publicCourse(course) });
  } catch (err) { next(err); }
}

const splitList = (s) =>
  String(s ?? '').split(';').map((x) => x.trim()).filter(Boolean);

// POST /api/courses/import   (multipart/form-data, file field name: "file")
// CSV columns: code,name,creditHours,courseType,faculty,majors,recommendedSemester,offeringSeasons,prerequisites
// Lists (majors, offeringSeasons, prerequisites) are separated by ';'
export async function importCourses(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ message: 'Upload a CSV file in the "file" field' });

    let records;
    try {
      records = parse(req.file.buffer, {
        columns: true, skip_empty_lines: true, trim: true, bom: true
      });
    } catch (e) {
      return res.status(400).json({ message: `Could not parse CSV: ${e.message}` });
    }
    if (!records.length) return res.status(400).json({ message: 'CSV has no data rows' });

    // 1) required columns
    const headers = Object.keys(records[0]);
    const missing = CSV_COLUMNS.filter((c) => !headers.includes(c));
    if (missing.length)
      return res.status(400).json({ message: 'Missing required column(s)', missingColumns: missing });

    // 2) row-level validation (row 1 is the header, so data starts at row 2)
    const rowErrors = [];
    const parsed = [];
    const seen = new Map();

    records.forEach((r, i) => {
      const rowNo = i + 2;
      const doc = {
        code: r.code,
        name: r.name,
        creditHours: r.creditHours === '' ? undefined : Number(r.creditHours),
        courseType: r.courseType,
        faculty: r.faculty,
        majors: splitList(r.majors),
        recommendedSemester: r.recommendedSemester === '' ? undefined : Number(r.recommendedSemester),
        offeringSeasons: splitList(r.offeringSeasons),
        prerequisites: splitList(r.prerequisites)
      };
      const errs = [];
      const { value, error } = rowSchema.validate(doc, { abortEarly: false });
      if (error) errs.push(...error.details.map((d) => d.message));

      const code = value?.code ?? r.code;
      if (code && seen.has(code)) errs.push(`Duplicate course code in file (also on row ${seen.get(code)})`);
      else if (code) seen.set(code, rowNo);

      if (value?.prerequisites?.includes(value.code)) errs.push('A course cannot be its own prerequisite');

      if (errs.length) rowErrors.push({ row: rowNo, code: r.code || null, errors: errs });
      else parsed.push({ rowNo, value });
    });

    // 3) prerequisites must exist in the DB or elsewhere in this file
    if (!rowErrors.length) {
      const fileCodes = new Set(parsed.map((p) => p.value.code));
      for (const p of parsed) {
        const unknown = await findUnknownPrereqs(p.value.prerequisites, fileCodes);
        if (unknown.length)
          rowErrors.push({ row: p.rowNo, code: p.value.code, errors: [`Unknown prerequisite(s): ${unknown.join(', ')}`] });
      }
    }

    // 3b) run every row through the Course model's own validation too. bulkWrite below
    //     skips model validators, so without this a row missing a model-required field
    //     (e.g. `credits`) would be saved silently and reported as a success.
    if (!rowErrors.length) {
      for (const p of parsed) {
        const modelError = new Course({ ...p.value, credits: p.value.creditHours }).validateSync();
        if (modelError) {
          rowErrors.push({
            row: p.rowNo,
            code: p.value.code,
            errors: Object.values(modelError.errors).map((e) => e.message)
          });
        }
      }
    }

    // all-or-nothing
    if (rowErrors.length) {
      rowErrors.sort((a, b) => a.row - b.row);
      return res.status(400).json({
        message: 'Import rejected: fix the errors and upload again. No rows were imported.',
        rowErrors
      });
    }

    // 4) upsert by code (no duplicates)
    const codes = parsed.map((p) => p.value.code);
    const existing = await Course.find({ code: { $in: codes } }).select('code').lean();
    const existingSet = new Set(existing.map((e) => e.code));

    const writeResult = await Course.bulkWrite(
      parsed.map((p) => ({
        updateOne: {
          filter: { code: p.value.code },
          update: { $set: { ...p.value, credits: p.value.creditHours } },
          upsert: true
        }
      }))
    );

    // Only report success if the database really wrote every row.
    const written = (writeResult?.upsertedCount ?? 0) + (writeResult?.matchedCount ?? 0);
    if (written !== parsed.length) {
      return res.status(500).json({
        message: `Import incomplete: only ${written} of ${parsed.length} rows were written. Check the data and try again.`
      });
    }

    res.status(201).json({
      message: 'Import successful',
      total: parsed.length,
      created: parsed.filter((p) => !existingSet.has(p.value.code)).length,
      updated: parsed.filter((p) => existingSet.has(p.value.code)).length
    });
  } catch (err) { next(err); }
}
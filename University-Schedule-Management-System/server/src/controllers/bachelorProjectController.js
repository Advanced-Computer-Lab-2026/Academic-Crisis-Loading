import mongoose from 'mongoose';
import User from '../models/User.js';
import BachelorProject from '../models/BachelorProject.js';
import { Registration } from '../models/Registration.js';
import { resolveUserId } from '../utils/resolveRef.js';
import { bachelorEligibility, buildCourseIndex } from '../services/advisingRules.js';

const SEASONS = ['Winter', 'Spring'];
const ADVISING_ROLES = ['advising_student', 'advising-student'];
const MAX_OTHER_COURSES = 4; // courses allowed together with the project
const MAX_CORE = 2;
const MAX_HUMA = 2;

// Optional exact catalogue code of the project course; otherwise it is found by name.
const PROJECT_CODE = process.env.BACHELOR_PROJECT_CODE || '';

const normRole = (r) => String(r || '').replace(/-/g, '_');
const httpError = (status, message) => Object.assign(new Error(message), { status });
const noSpace = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase();

// Humanities = German courses, Seminar, Introduction to Management, Project Management
const HUMA_NAME = /german|seminar|introduction to management|project management/i;
const isHuma = (c) => c.courseType === 'huma' || HUMA_NAME.test(c.name || '');
const isCore = (c) => c.courseType === 'core' && !isHuma(c);
const isProject = (c) =>
  PROJECT_CODE ? noSpace(c.code) === noSpace(PROJECT_CODE) : /bachelor\s*project/i.test(c.name || '');

// POST /api/schedule-draft/:studentId/bachelor-project   body: { season: 'Winter' | 'Spring' }
export async function addBachelorProject(req, res) {
  try {
    const viewerId = req.user?.id || req.user?._id;
    if (!viewerId) throw httpError(401, 'Authentication required');
    const viewer = await User.findById(viewerId);
    if (!viewer) throw httpError(401, 'Authenticated user not found');
    const role = normRole(viewer.role);
    if (!['advisor', 'coordinator'].includes(role)) {
      throw httpError(403, 'Only advisors and coordinators can add the bachelor project');
    }

    const term = SEASONS.find((s) => s.toLowerCase() === String(req.body?.season || '').trim().toLowerCase());
    if (!term) throw httpError(400, 'Choose Winter or Spring for the bachelor project');

    const studentId = await resolveUserId(req.params.studentId);
    const student = studentId && (await User.findById(studentId));
    if (!student || !ADVISING_ROLES.includes(normRole(student.role))) throw httpError(404, 'Advising student not found');
    if (role === 'advisor' && String(student.assignedAdvisor) !== String(viewer._id)) {
      throw httpError(403, 'This student is not assigned to you');
    }

    /* ---- eligibility: active account, bachelor-project rule (below), and within the course limit ---- */
    if (student.isActive === false) throw httpError(409, 'The student account is deactivated');

    const db = mongoose.connection.db;

    /* ---- the student's editable draft for the chosen term (optional) ---- */
    const draft = await db.collection('scheduledrafts').findOne(
      { student: student._id, term, status: 'Draft' },
      { sort: { createdAt: -1 } }
    );

    /* ---- the project course + a published offering for the draft's year and term ---- */
    const courses = await db.collection('courses').find({}).project({ code: 1, name: 1, courseType: 1, creditHours: 1, recommendedSemester: 1, recommendedSemesterByMajor: 1 }).toArray();
    const project = courses.find(isProject);
    if (!project) throw httpError(404, 'The bachelor project course was not found in the course catalogue');

    const eligibility = bachelorEligibility(student, buildCourseIndex(courses));
    if (!eligibility.eligible) {
      throw httpError(409, `The student is not eligible for the bachelor project: ${eligibility.reasons.join('; ')}.`);
    }

    const offeringFilter = { course: project._id, term, status: 'published' };
    if (draft) offeringFilter.academicYear = draft.academicYear;
    const offering = await db.collection('courseofferings').findOne(offeringFilter, { sort: { createdAt: -1 } });
    if (!offering) {
      throw httpError(409, `The bachelor project has no published offering for ${draft ? `${draft.academicYear} ` : ''}${term}`);
    }

    const existing = await BachelorProject.findOne({ student: student._id, course: project._id });
    if (existing) {
      throw httpError(409, `The bachelor project is already assigned to this student for ${existing.term} ${existing.academicYear}`);
    }

    /* ---- the student's other courses: registered courses + courses already in the draft ---- */
    const entries = draft?.entries || [];
    if (entries.some((e) => String(e.course) === String(project._id))) {
      throw httpError(409, 'The bachelor project is already in this draft schedule');
    }
    const registrations = await Registration.find({
      student: student._id,
      $or: [{ isFailed: { $ne: true } }, { isFailed: true, advisorApproved: true }]
    });

    const byId = new Map(courses.map((c) => [String(c._id), c]));
    const ids = new Set([...registrations.map((r) => String(r.course)), ...entries.map((e) => String(e.course))]);
    ids.delete(String(project._id));
    const others = [...ids].map((id) => byId.get(id)).filter(Boolean);
    const core = others.filter(isCore).length;
    const huma = others.filter(isHuma).length;

    const problems = [];
    if (others.length > MAX_OTHER_COURSES) problems.push(`more than ${MAX_OTHER_COURSES} other courses (${others.length})`);
    if (core > MAX_CORE) problems.push(`more than ${MAX_CORE} core courses (${core})`);
    if (huma > MAX_HUMA) problems.push(`more than ${MAX_HUMA} humanities courses (${huma})`);
    if (problems.length) {
      throw httpError(409, `A student may take at most ${MAX_CORE} core and ${MAX_HUMA} humanities courses (${MAX_OTHER_COURSES} in total) with the bachelor project. This student has ${problems.join(' and ')}. Remove courses first.`);
    }

    /* ---- add it: record, registration, then draft entry (undone together if a step fails) ---- */
    const now = new Date();
    const version = Number(draft?.version || 0) + 1;
    const entry = {
      course: project._id,
      courseCode: project.code,
      courseName: project.name,
      creditHours: project.creditHours,
      offering: offering._id,
      isMandatory: false,
      lectureGroup: null,
      tutorialGroup: null,
      labGroup: null,
      isBachelorProject: true,
      projectTerm: term,
      extraHours: true, // follows the extra-hours approval and payment flow
      addedBy: viewer._id,
      addedAt: now
    };
    const historyItem = {
      action: 'Bachelor Project Added',
      version,
      by: viewer._id,
      byName: viewer.fullName || viewer.name,
      byEmail: viewer.email,
      byRole: role,
      at: now
    };

    let record;
    let registration;
    const undo = async () => {
      if (registration) await Registration.deleteOne({ _id: registration._id }).catch(() => {});
      if (record) await BachelorProject.deleteOne({ _id: record._id }).catch(() => {});
    };

    try {
      record = await BachelorProject.create({
        student: student._id,
        course: project._id,
        offering: offering._id,
        draft: draft?._id ?? null,
        academicYear: offering.academicYear,
        term,
        extraHours: true,
        addedBy: viewer._id
      });

      registration = await Registration.create({ student: student._id, course: project._id });

      if (draft) {
        const update = await db.collection('scheduledrafts').updateOne(
          { _id: draft._id, status: 'Draft', version: draft.version, 'entries.course': { $ne: project._id } },
          {
            $push: { entries: entry, history: historyItem },
            $set: { version, updatedBy: viewer._id, updatedAt: now }
          }
        );
        if (update.modifiedCount !== 1) throw httpError(409, 'The draft was changed by someone else. Reload and try again.');
      }
    } catch (err) {
      await undo();
      if (err?.code === 11000) throw httpError(409, 'The bachelor project is already assigned to this student');
      throw err;
    }

    return res.status(201).json({
      message: `Bachelor project added to the schedule for ${term}${draft ? ' (and its draft)' : ''}`,
      draftId: draft?._id ?? null,
      addedToDraft: Boolean(draft),
      bachelorProjectId: record._id,
      student: { id: student._id, studentId: student.studentId, name: student.fullName || student.name },
      project: { code: project.code, name: project.name, term, academicYear: offering.academicYear, extraHours: true },
      otherCourses: { total: others.length, core, humanities: huma }
    });
  } catch (err) {
    return res.status(err.status || 500).json({ message: err.message || 'Could not add the bachelor project' });
  }
}
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import GraduationPlan from '../models/GraduationPlan.js';

const key = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
// Plans often store only the code and hours of a course: the name (and missing hours) come from the catalogue.
const courseDetails = (course, catalogue = new Map()) => {
  const known = catalogue.get(key(course.code)) || {};
  return {
    code: course.code ?? null,
    name: course.name || known.name || null,
    creditHours: course.creditHours ?? known.creditHours ?? null
  };
};

export async function getMyAcceptedGraduationPlan(req, res, next) {
  try {
    const studentId = req.user?.id;
    if (!/^[a-f\d]{24}$/i.test(String(studentId ?? ''))) {
      return res.status(401).json({ message: 'Please sign in again.' });
    }

    // Recheck the account: the role and activation in a JWT may be stale.
    const student = await User.findById(studentId).select('role isActive').lean();
    if (!student || student.isActive === false) {
      return res.status(401).json({ message: 'Invalid or inactive account. Please sign in again.' });
    }
    if (!['advising-student', 'advising_student'].includes(student.role)) {
      return res.status(403).json({ message: 'Only advising students can view their accepted graduation plan.' });
    }
    if (Object.keys(req.query).length) {
      return res.status(400).json({ message: 'This service only shows your own accepted graduation plan and takes no query parameters.' });
    }

    // Coordinator acceptance writes "approved". Never accept a student selector
    // from the client or load a draft/submitted plan and hide it only in the UI.
    const doc = await GraduationPlan.findOne({ student: studentId, status: 'approved' })
      .sort({ decidedAt: -1, updatedAt: -1, _id: -1 })
      .populate('advisor', 'name fullName email')
      .lean();
    if (!doc) {
      return res.json({ plan: null, message: 'No accepted graduation plan yet. Your plan will appear here after Coordinator acceptance.' });
    }

    // Extra details (catalogue names, the approved exit exam) never stop the plan from loading.
    const lookup = async (find) => { try { return await find(mongoose.connection.db); } catch { return []; } };
    const catalogue = new Map((await lookup((db) => db.collection('courses').find({}).project({ code: 1, name: 1, creditHours: 1 }).toArray())).map((c) => [key(c.code), c]));
    const terms = (doc.terms || []).map((term) => {
      const courses = (term.courses || []).map((course) => courseDetails(course, catalogue));
      return {
        season: term.season ?? null,
        academicYear: term.academicYear ?? null,
        totalCreditHours: term.totalCreditHours ?? courses.reduce((sum, course) => sum + (course.creditHours || 0), 0),
        courses
      };
    });
    // The failed course covered by an approved exit exam is not placed in a term (103, 107). When the plan does
    // not record it, it is the approved exit-exam course that none of the planned terms contains.
    let exitExamCourse = doc.exitExam?.course || null;
    if (!exitExamCourse) {
      const placed = new Set(terms.flatMap((term) => term.courses.map((course) => key(course.code))));
      const approved = await lookup((db) => db.collection('exitexamrequests').find({ student: doc.student, status: 'approved' }).sort({ decidedAt: -1, updatedAt: -1 }).toArray());
      exitExamCourse = approved.map((request) => request.course).find((course) => course?.code && !placed.has(key(course.code))) || null;
    }
    return res.json({ plan: {
      id: String(doc._id),
      status: doc.status,
      acceptedAt: doc.decidedAt ?? null,
      acceptanceNote: doc.decisionNote ?? null,
      advisor: doc.advisor ? {
        name: doc.advisor.fullName || doc.advisor.name || null,
        email: doc.advisor.email ?? null
      } : null,
      terms,
      totalCreditHours: terms.reduce((sum, term) => sum + term.totalCreditHours, 0),
      coursesCount: terms.reduce((sum, term) => sum + term.courses.length, 0),
      exitExam: exitExamCourse ? { course: courseDetails(exitExamCourse, catalogue) } : null
    } });
  } catch (err) {
    next(err);
  }
}

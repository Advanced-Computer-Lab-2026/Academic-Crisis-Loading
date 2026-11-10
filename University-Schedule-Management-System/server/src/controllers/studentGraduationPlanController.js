import { User } from '../models/User.js';
import GraduationPlan from '../models/GraduationPlan.js';

const courseDetails = (course) => ({
  code: course.code ?? null,
  name: course.name ?? null,
  creditHours: course.creditHours ?? null
});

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

    const terms = (doc.terms || []).map((term) => {
      const courses = (term.courses || []).map(courseDetails);
      return {
        season: term.season ?? null,
        academicYear: term.academicYear ?? null,
        totalCreditHours: term.totalCreditHours ?? courses.reduce((sum, course) => sum + (course.creditHours || 0), 0),
        courses
      };
    });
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
      exitExam: doc.exitExam?.course ? { course: courseDetails(doc.exitExam.course) } : null
    } });
  } catch (err) {
    next(err);
  }
}

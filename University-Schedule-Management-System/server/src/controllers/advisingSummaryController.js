import mongoose from 'mongoose';
import User from '../models/User.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';
import { calculateAllowance, bachelorEligibility, buildCourseIndex, courseRecordsByStudent } from '../services/advisingRules.js';

const ALLOWED = ['advisor', 'coordinator', 'administrator', 'admin'];
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/advising-summary?search=...
// Every advising student with: advising reason, credit-hour allowance, schedule status, bachelor-project eligibility.
export async function getAdvisingSummaries(req, res, next) {
  try {
    const role = String(req.user?.role || '').replace(/_/g, '-').toLowerCase();
    if (!ALLOWED.includes(role)) {
      return res.status(403).json({ message: 'Only advisors, coordinators and administrators can view this' });
    }

    const filter = { role: { $in: ['advising_student', 'advising-student'] }, studentType: 'advising' };
    // Advisors only browse their own assigned students; Coordinators and Administrators
    // continue to see the full advising-student list.
    // ?studentId= opens one student's summary from the advising student list. Any Advisor may
    // open any advising student shown there (Req. 53, 59), so it is not limited to assigned students.
    const studentId = String(req.query.studentId || '').trim();
    if (studentId) {
      filter.studentId = studentId;
    } else if (role === 'advisor') {
      const advisorId = req.user?.id || req.user?._id;
      if (!advisorId) return res.status(401).json({ message: 'Advisor identity is required' });
      filter.assignedAdvisor = advisorId;
    }
    const search = String(req.query.search || '').trim();
    if (search && !studentId) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ studentId: rx }, { fullName: rx }, { name: rx }, { email: rx }];
    }

    const students = await User.find(filter)
      .select('studentId fullName name email major currentSemester gpa academicStanding advisingReason assignedAdvisor workflowStatus scheduleStatus blockingStep updatedAt completedCourses remainingCourses')
      .populate('assignedAdvisor', 'fullName name email')
      .sort({ fullName: 1 })
      .lean();

    const courses = await mongoose.connection.db
      .collection('courses')
      .find({})
      .project({ code: 1, name: 1, recommendedSemester: 1, recommendedSemesterByMajor: 1 })
      .toArray();
    const index = buildCourseIndex(courses);
    const wfMap = await latestWorkflowByStudent(students.map((s) => s._id));
    const records = await courseRecordsByStudent(mongoose.connection.db, students.map((s) => s._id));
    // A bachelor project already added for the student (requirement 60), so it is not offered again.
    const projects = new Map((await mongoose.connection.db.collection('bachelorprojects')
      .find({ student: { $in: students.map((s) => s._id) } }).project({ student: 1, term: 1, academicYear: 1, createdAt: 1 }).toArray())
      .map((p) => [String(p.student), { term: p.term, academicYear: p.academicYear, addedAt: p.createdAt || null }]));

    const result = students.map((s) => {
      const wf = calculateWorkflow(s, wfMap.get(String(s._id)));
      return {
        id: s._id,
        studentId: s.studentId,
        fullName: s.fullName || s.name,
        email: s.email,
        major: s.major,
        currentSemester: s.currentSemester,
        gpa: s.gpa ?? null,
        academicStanding: s.academicStanding ?? null,
        assignedAdvisor: s.assignedAdvisor
          ? { id: s.assignedAdvisor._id, fullName: s.assignedAdvisor.fullName || s.assignedAdvisor.name, email: s.assignedAdvisor.email }
          : null,
        advisingReason: s.advisingReason ?? null,
        allowance: calculateAllowance(s),
        // calculated from the logged workflow actions, never typed in by an advisor
        scheduleStatus: wf.workflowStatus,
        blockingStep: wf.blockingStep,
        lastUpdate: wf.lastUpdate,
        bachelorProject: { ...bachelorEligibility(s, index, records.get(String(s._id))), added: projects.get(String(s._id)) || null }
      };
    });

    res.json({ count: result.length, students: result });
  } catch (err) {
    next(err);
  }
}

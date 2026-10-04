import { StudentProfile } from '../models/Student.js';
import { User } from '../models/User.js';

export async function getAdvisingStudents(req, res, next) {
  try {
    // Advisors can view all advising students, including those assigned to other Advisors.
    const students = await StudentProfile.find()
      .populate('user', 'name email studentId')
      .populate('assignedAdvisor', 'name')
      .lean();

    const result = students.map(s => ({
      studentId: s.user?.studentId,
      studentName: s.user?.name,
      assignedAdvisor: s.assignedAdvisor?.name,
      workflowStatus: s.workflowStatus,
      blockingStep: s.blockingStep,
      lastUpdate: s.lastUpdate
    }));

    res.json({ students: result });
  } catch (err) {
    next(err);
  }
}

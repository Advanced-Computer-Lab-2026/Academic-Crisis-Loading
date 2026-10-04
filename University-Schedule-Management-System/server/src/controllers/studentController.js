import User from '../models/User.js';

export const getAllStudents = async (req, res) => {
  try {
    const students = await User.find({
      role: { $in: ['normal_student', 'advising_student'] },
    })
      .sort({ fullName: 1 })
      .lean();

    const list = students.map((s) => ({
      fullName: s.fullName,
      email: s.email,
      studentId: s.studentId,
      studentType: s.studentType,
      major: s.major,
      currentSemester: s.currentSemester,
      advisor: s.studentType === 'advising' ? s.advisor : null,
      workflowStatus: s.workflowStatus ?? (s.studentType === 'advising' ? 'Not Started' : 'Schedule Assigned'),
      blockingStep: s.blockingStep ?? null,
      lastUpdate: s.updatedAt,
    }));

    res.status(200).json({ count: list.length, students: list });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
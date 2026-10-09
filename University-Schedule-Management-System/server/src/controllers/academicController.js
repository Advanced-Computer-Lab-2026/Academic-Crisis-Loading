import { StudentCourse } from '../models/StudentCourse.js';
import { StudentPreference } from '../models/StudentPreference.js';
import { resolveUserId } from '../utils/resolveRef.js';

export async function getMandatoryCourses(req, res, next) {
  try {
    const studentId = await resolveUserId(req.params.id);
    if (!studentId) return res.status(404).json({ message: 'Student not found' });

    const mandatoryCourses = await StudentCourse.find({
      student: studentId,
      status: { $in: ['failed', 'unattended'] },
      hasApprovedRemoval: false
    })
    .populate('course', 'courseCode courseName credits')
    .lean();

    const result = mandatoryCourses.map(sc => ({
      courseCode: sc.course?.courseCode,
      courseName: sc.course?.courseName,
      status: sc.status,
      credits: sc.course?.credits
    }));

    res.json({ mandatoryCourses: result });
  } catch (err) {
    next(err);
  }
}

export async function getStudentPreferences(req, res, next) {
  try {
    const studentId = await resolveUserId(req.params.id);
    if (!studentId) return res.status(404).json({ message: 'Student not found' });

    const preference = await StudentPreference.findOne({ student: studentId })
      .sort({ updatedAt: -1 })
      .lean();

    if (!preference) {
      return res.json({
        message: 'No preferences submitted',
        preferences: []
      });
    }

    res.json({
      studentId: preference.student,
      lastUpdate: preference.updatedAt,
      preferences: preference.preferences.sort((a, b) => a.priority - b.priority)
    });
  } catch (err) {
    next(err);
  }
}
import { StudentCourse } from '../models/StudentCourse.js';
import { StudentPreference } from '../models/StudentPreference.js';

export async function getMandatoryCourses(req, res, next) {
  try {
    const { id } = req.params;

    const mandatoryCourses = await StudentCourse.find({
      student: id,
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
    const { id } = req.params;

    const preference = await StudentPreference.findOne({ student: id })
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

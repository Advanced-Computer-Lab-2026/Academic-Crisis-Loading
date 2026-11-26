import mongoose from 'mongoose';
import { StudentCourse } from '../models/StudentCourse.js';
import { resolveUserId } from '../utils/resolveRef.js';
import { User } from '../models/User.js';

export async function getMandatoryCourses(req, res, next) {
  try {
    const studentId = await resolveUserId(req.params.id);
    if (!studentId) return res.status(404).json({ message: 'Student not found' });

    // Course model uses 'code' and 'name' fields, not 'courseCode'/'courseName'
    const mandatoryCourses = await StudentCourse.find({
      student: studentId,
      status: { $in: ['failed', 'unattended'] },
      hasApprovedRemoval: { $ne: true }
    })
    .populate('course', 'code name credits')
    .lean();

    const result = mandatoryCourses.map(sc => {
      // Map Course model fields (code, name) to response fields (courseCode, courseName)
      const course = sc.course || {};
      return {
        courseCode: course.code || 'Course code unavailable',
        courseName: course.name || 'Course name unavailable',
        status: sc.status,
        credits: course.credits || 0
      };
    });

    res.json({ mandatoryCourses: result });
  } catch (err) {
    next(err);
  }
}

export async function getStudentPreferences(req, res, next) {
  try {
    const userId = await resolveUserId(req.params.id);
    if (!userId) return res.status(404).json({ message: 'Student not found' });

    const student = await User.findById(userId)
      .select('name fullName studentId email major faculty currentSemester studentType role schedulingPreferences')
      .lean();
    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (!['advising-student', 'advising_student'].includes(student.role)) {
      return res.status(400).json({ message: 'Student is not an advising student' });
    }

    const preferences = student.schedulingPreferences || {};
    const courseCodes = [...new Set((preferences.preferredGroups || [])
      .map(item => String(item.courseCode || '').trim())
      .filter(Boolean))];
    const courses = courseCodes.length
      ? await mongoose.connection.db
        .collection('courses')
        .find(
          { $or: [{ code: { $in: courseCodes } }, { courseCode: { $in: courseCodes } }] },
          { projection: { code: 1, name: 1, courseCode: 1, courseName: 1 } }
        )
        .toArray()
      : [];
    const courseNames = new Map();
    for (const course of courses) {
      const code = course.code || course.courseCode;
      if (code) courseNames.set(String(code).toUpperCase(), course.name || course.courseName || null);
    }

    const studentDetails = {
      studentId: student.studentId || null,
      name: student.fullName || student.name || null,
      email: student.email || null,
      major: student.major || null,
      faculty: student.faculty || null,
      currentSemester: student.currentSemester || null
    };
    const simpleDays = entries => (entries || [])
      .map(({ day, priority }) => ({ day, priority }))
      .sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));
    const timeRanges = entries => (entries || [])
      .map(({ day, start, end, priority }) => ({ day: day || null, start, end, priority }))
      .sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));

    res.json({
      student: studentDetails,
      preferences: {
        preferredDays: simpleDays(preferences.preferredDays),
        avoidedDays: simpleDays(preferences.avoidedDays),
        preferredTimeRanges: timeRanges(preferences.preferredTimeRanges),
        avoidedTimeRanges: timeRanges(preferences.avoidedTimeRanges),
        preferredGroups: (preferences.preferredGroups || [])
          .map(({ group, courseCode, priority }) => ({
            group,
            courseCode: courseCode || null,
            courseName: courseCode
              ? courseNames.get(String(courseCode).toUpperCase()) || 'Course name unavailable'
              : null,
            priority
          }))
          .sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity)),
        desiredDaysOff: simpleDays(preferences.desiredDaysOff),
        rankedPreferences: (preferences.rankedPreferences || [])
          .map(({ type, value, priority }) => ({ type, value, priority }))
          .sort((a, b) => a.priority - b.priority),
        note: preferences.note || '',
        submittedAt: preferences.submittedAt || null,
        updatedAt: preferences.updatedAt || null,
        policyNotice:
          'Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.'
      },
      message: preferences.submittedAt ? undefined : 'No preferences submitted'
    });
  } catch (err) {
    next(err);
  }
}
import { resolveUserId } from '../utils/resolveRef.js';
import { User } from '../models/User.js';

const byPriority = (a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity);

// Formats a student's submitted scheduling preferences for display while a draft schedule is
// created or updated (requirement 58). Shared with advisingScheduleController (requirement 62).
export function buildPreferencesView(student) {
  const preferences = student.schedulingPreferences || {};
  const submittedAt = preferences.submittedAt || null;
  const updatedAt = preferences.updatedAt || null;

  return {
    hasSubmitted: Boolean(submittedAt),
    preferences: {
      preferredDays: (preferences.preferredDays || [])
        .map((item) => ({ day: item.day, priority: item.priority }))
        .sort(byPriority),
      avoidedDays: (preferences.avoidedDays || [])
        .map((item) => ({ day: item.day, priority: item.priority }))
        .sort(byPriority),
      preferredTimeRanges: (preferences.preferredTimeRanges || [])
        .map((item) => ({
          day: item.day || 'Any day',
          start: item.start,
          end: item.end,
          priority: item.priority
        }))
        .sort(byPriority),
      avoidedTimeRanges: (preferences.avoidedTimeRanges || [])
        .map((item) => ({
          day: item.day || 'Any day',
          start: item.start,
          end: item.end,
          priority: item.priority
        }))
        .sort(byPriority),
      preferredGroups: (preferences.preferredGroups || [])
        .map((item) => ({
          group: item.group,
          courseCode: item.courseCode || null,
          priority: item.priority
        }))
        .sort(byPriority),
      desiredDaysOff: (preferences.desiredDaysOff || [])
        .map((item) => ({ day: item.day, priority: item.priority }))
        .sort(byPriority),
      rankedPreferences: (preferences.rankedPreferences || [])
        .map((item) => ({ type: item.type, value: item.value, priority: item.priority }))
        .sort((a, b) => a.priority - b.priority),
      note: preferences.note || '',
      submittedAt,
      updatedAt
    }
  };
}

// GET /api/schedule-draft/student-preferences/:studentId
// View an advising student's submitted scheduling preferences while creating or updating their draft schedule
export async function getStudentPreferencesForScheduleDraft(req, res, next) {
  try {
    const studentId = await resolveUserId(req.params.studentId);
    if (!studentId) return res.status(404).json({ message: 'Student not found' });

    const student = await User.findById(studentId)
      .select('name fullName studentId email major faculty currentSemester studentType role schedulingPreferences')
      .lean();

    if (!student) return res.status(404).json({ message: 'Student not found' });
    if (!['advising-student', 'advising_student'].includes(student.role)) {
      return res.status(400).json({ message: 'Student is not an advising student' });
    }

    const { preferences, hasSubmitted } = buildPreferencesView(student);

    res.json({
      student: {
        id: student._id.toString(),
        name: student.fullName || student.name || 'Student',
        studentId: student.studentId || null,
        email: student.email || null,
        major: student.major || null,
        faculty: student.faculty || null,
        currentSemester: student.currentSemester || null
      },
      preferences,
      hasSubmitted
    });
  } catch (err) {
    next(err);
  }
}
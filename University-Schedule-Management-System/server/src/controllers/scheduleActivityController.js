import { ScheduleActivity } from '../models/ScheduleActivity.js';
import { User } from '../models/User.js';
import { validateActivityQuery, buildActivityFilter, toActivityDto, toActivityCsv } from '../utils/activityFilters.js';
import { reconcileScheduleActivities } from '../services/scheduleActivityService.js';

async function findMatching(query) {
  const { value, error } = validateActivityQuery(query);
  if (error) return { error };
  await reconcileScheduleActivities(value.studentId);
  const rows = await ScheduleActivity.find(buildActivityFilter(value)).sort({ performedAt: -1, _id: -1 }).lean();
  // Older activity rows have no name snapshot. Resolve them in one lookup, without
  // changing the historical record or replacing names already captured at the time.
  const missing = rows.filter(row => !row.studentName);
  const missingIds = [...new Set(missing.filter(row => row.student).map(row => String(row.student)))];
  const studentIds = [...new Set(missing.map(row => row.studentId).filter(Boolean))];
  if (missingIds.length || studentIds.length) {
    const students = await User.find({ $or: [
      ...(missingIds.length ? [{ _id: { $in: missingIds } }] : []),
      ...(studentIds.length ? [{ studentId: { $in: studentIds } }] : [])
    ] }).select('name fullName studentId').lean();
    const names = new Map(students.map(student => [String(student._id), student.fullName || student.name || null]));
    const namesByStudentId = new Map(students.map(student => [student.studentId, student.fullName || student.name || null]));
    for (const row of missing) row.studentName = names.get(String(row.student)) || namesByStudentId.get(row.studentId) || null;
  }
  return { rows: rows.map(toActivityDto), truncated: false };
}

// Req 123-125: GET /api/schedule-activity?studentId=&action=&dateFrom=&dateTo=&q=
//   no studentId -> the global history of all advising students; studentId -> that student's history.
export async function listActivity(req, res, next) {
  try {
    const { rows, truncated, error } = await findMatching(req.query);
    if (error) return res.status(400).json({ message: error });
    res.json({
      count: rows.length,
      truncated,
      entries: rows,
      ...(rows.length === 0 ? { message: 'No schedule activity matches your search or filters.' } : {})
    });
  } catch (err) {
    next(err);
  }
}

// Req 126: GET /api/schedule-activity/export?<same filters as the list>
export async function exportActivity(req, res, next) {
  try {
    const { rows, truncated, error } = await findMatching(req.query);
    if (error) return res.status(400).json({ message: error });
    if (!rows.length) return res.status(404).json({ message: 'There is no schedule activity to export for the current view.' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="schedule-activity-history.csv"');
    res.setHeader('X-Results-Truncated', String(truncated));
    res.send(toActivityCsv(rows));
  } catch (err) {
    next(err);
  }
}

import { ScheduleActivity } from '../models/ScheduleActivity.js';
import { validateActivityQuery, buildActivityFilter, toActivityDto, toActivityCsv } from '../utils/activityFilters.js';

const LIMIT = 1000;

async function findMatching(query, limit) {
  const { value, error } = validateActivityQuery(query);
  if (error) return { error };
  const rows = await ScheduleActivity.find(buildActivityFilter(value)).sort({ performedAt: -1, _id: -1 }).limit(limit + 1).lean();
  return { rows: rows.slice(0, limit).map(toActivityDto), truncated: rows.length > limit };
}

// Req 123-125: GET /api/schedule-activity?studentId=&action=&dateFrom=&dateTo=&q=
//   no studentId -> the global history of all advising students; studentId -> that student's history.
export async function listActivity(req, res, next) {
  try {
    const { rows, truncated, error } = await findMatching(req.query, LIMIT);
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
    const { rows, error } = await findMatching(req.query, 10000);
    if (error) return res.status(400).json({ message: error });
    if (!rows.length) return res.status(404).json({ message: 'There is no schedule activity to export for the current view.' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="schedule-activity-history.csv"');
    res.send(toActivityCsv(rows));
  } catch (err) {
    next(err);
  }
}

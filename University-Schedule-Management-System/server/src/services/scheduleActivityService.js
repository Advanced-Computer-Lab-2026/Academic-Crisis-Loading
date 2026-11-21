import { ScheduleActivity } from '../models/ScheduleActivity.js';
import { User } from '../models/User.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';

// Workflow statuses that count as a schedule processing / reopening action.
export const SCHEDULE_ACTIVITY_ACTIONS = ['Processed', 'Reopened'];

// Called automatically from recordWorkflowAction (workflowController.js), so nobody has to remember it.
// Version rule: the 1st processing is version 1, the 2nd (after a reopening) is version 2, and so on.
// A reopening refers to the version that was being reopened.
export async function recordScheduleActivity({ student, workflowId = null, activityKey = null, action, staffId = null, staffSnapshot = null, reason = null, performedAt = new Date(), scheduleVersion = null }) {
  if (!SCHEDULE_ACTIVITY_ACTIONS.includes(action)) return null;
  const staff = staffSnapshot || (staffId ? await User.findById(staffId).select('name fullName email role').lean() : null);
  const processedBefore = scheduleVersion ? null : await ScheduleActivity.countDocuments({ student: student._id, action: 'Processed' });
  try {
    return await ScheduleActivity.create({
      student: student._id,
      studentId: student.studentId,
      studentName: student.fullName || student.name || null,
      action,
      scheduleVersion: scheduleVersion || (action === 'Processed' ? processedBefore + 1 : Math.max(processedBefore, 1)),
      staff: staffId || staff?._id || null,
      staffName: staff ? staff.fullName || staff.name || null : null,
      staffEmail: staff ? staff.email || null : null,
      staffRole: staff ? String(staff.role || '').replace(/_/g, '-') : null,
      performedAt,
      reopeningReason: action === 'Reopened' ? reason || null : null,
      activityKey,
      workflow: workflowId
    });
  } catch (err) {
    if (err.code === 11000) return null; // this workflow entry was already recorded
    throw err;
  }
}

// Which history action (if any) a workflow-log entry stands for.
// Reopening sends a schedule back to "Draft", so the entry's ACTION NAME is what tells us it was a reopening.
const ACTION_NAMES = { 'schedule processed': 'Processed', 'schedule reopened': 'Reopened' };
export function activityFor(entry) {
  if (!entry) return null;
  if (SCHEDULE_ACTIVITY_ACTIONS.includes(entry.toStatus)) return entry.toStatus;
  return ACTION_NAMES[String(entry.action || '').trim().toLowerCase()] || null;
}

// Turns one workflow-log entry into a history row (used by the Workflow model hook).
export async function recordFromWorkflowEntry(entry) {
  const activity = activityFor(entry);
  if (!activity) return null;
  const student = await User.findById(entry.student).select('studentId fullName name role studentType').lean();
  if (!student?.studentId) {
    console.error(`Schedule activity history: student ${entry.student} has no studentId, entry skipped`);
    return null;
  }
  const role = String(student.role || '').replace(/_/g, '-');
  if (role && role !== 'advising-student') return null;
  return recordScheduleActivity({
    student,
    workflowId: entry._id,
    activityKey: entry.scheduleActivityKey,
    action: activity,
    staffId: entry.performedBy,
    staffSnapshot: entry.scheduleStaffSnapshot?.name ? entry.scheduleStaffSnapshot : null,
    reason: entry.reason,
    scheduleVersion: entry.scheduleVersion,
    performedAt: entry.createdAt || new Date()
  });
}

// A processing/reopening snapshot is stored atomically with the schedule. If the
// separate history write failed, restore it before serving either list or export.
export async function reconcileScheduleActivities(studentId = '') {
  const filter = { 'history.activityKey': { $exists: true } };
  if (studentId) filter['history.studentId'] = studentId;
  const drafts = await ScheduleDraft.find(filter).select('student history').lean();
  const events = drafts.flatMap(draft => (draft.history || [])
    .filter(event => event.activityKey && event.studentId && (!studentId || event.studentId === studentId))
    .map(event => ({ draft, event })));
  if (!events.length) return;
  const existing = await ScheduleActivity.find({ activityKey: { $in: events.map(({ event }) => event.activityKey) } })
    .select('activityKey').lean();
  const known = new Set(existing.map(row => String(row.activityKey)));
  for (const { draft, event } of events) {
    if (known.has(String(event.activityKey))) continue;
    const action = event.action === 'Schedule Processed' ? 'Processed' : event.action === 'Schedule Reopened' ? 'Reopened' : null;
    if (!action || !event.version) continue;
    try {
      await ScheduleActivity.updateOne({ activityKey: event.activityKey }, { $setOnInsert: {
        activityKey: event.activityKey, student: draft.student, studentId: event.studentId, studentName: event.studentName || null,
        action, scheduleVersion: event.version, staff: event.by || null,
        staffName: event.byName || null, staffEmail: event.byEmail || null, staffRole: event.byRole || null,
        performedAt: event.at, reopeningReason: action === 'Reopened' ? event.reason || null : null
      } }, { upsert: true });
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
}

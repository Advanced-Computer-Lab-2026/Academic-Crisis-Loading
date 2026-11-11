import { ScheduleActivity } from '../models/ScheduleActivity.js';
import { User } from '../models/User.js';

// Workflow statuses that count as a schedule processing / reopening action.
export const SCHEDULE_ACTIVITY_ACTIONS = ['Processed', 'Reopened'];

// Called automatically from recordWorkflowAction (workflowController.js), so nobody has to remember it.
// Version rule: the 1st processing is version 1, the 2nd (after a reopening) is version 2, and so on.
// A reopening refers to the version that was being reopened.
export async function recordScheduleActivity({ student, workflowId = null, action, staffId = null, reason = null, performedAt = new Date() }) {
  if (!SCHEDULE_ACTIVITY_ACTIONS.includes(action)) return null;
  const staff = staffId ? await User.findById(staffId).select('name fullName email role').lean() : null;
  const processedBefore = await ScheduleActivity.countDocuments({ student: student._id, action: 'Processed' });
  try {
    return await ScheduleActivity.create({
      student: student._id,
      studentId: student.studentId,
      action,
      scheduleVersion: action === 'Processed' ? processedBefore + 1 : Math.max(processedBefore, 1),
      staff: staff ? staff._id : null,
      staffName: staff ? staff.fullName || staff.name || null : null,
      staffEmail: staff ? staff.email || null : null,
      staffRole: staff ? String(staff.role || '').replace(/_/g, '-') : null,
      performedAt,
      reopeningReason: action === 'Reopened' ? reason || null : null,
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
  const student = await User.findById(entry.student).select('studentId').lean();
  if (!student?.studentId) {
    console.error(`Schedule activity history: student ${entry.student} has no studentId, entry skipped`);
    return null;
  }
  return recordScheduleActivity({
    student,
    workflowId: entry._id,
    action: activity,
    staffId: entry.performedBy,
    reason: entry.reason,
    performedAt: entry.createdAt || new Date()
  });
}
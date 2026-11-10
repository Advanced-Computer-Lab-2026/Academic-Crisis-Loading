import mongoose from 'mongoose';
import Workflow, { ALL_STATUSES, DEFAULT_NORMAL_STATUS, DEFAULT_ADVISING_STATUS } from '../models/Workflow.js';
import { recordScheduleActivity, SCHEDULE_ACTIVITY_ACTIONS } from '../services/scheduleActivityService.js';

/* ---------- workflow calculation (status comes only from logged actions) ---------- */

export const latestWorkflowByStudent = async (studentIds) => {
  if (!studentIds.length) return new Map();
  const rows = await Workflow.aggregate([
    { $match: { student: { $in: studentIds } } },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $group: {
        _id: '$student',
        toStatus: { $first: '$toStatus' },
        blockingStep: { $first: '$blockingStep' },
        createdAt: { $first: '$createdAt' },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
};

export const calculateWorkflow = (s, wf) => ({
  workflowStatus:
    wf?.toStatus ?? s.workflowStatus ?? (s.studentType === 'advising' ? DEFAULT_ADVISING_STATUS : DEFAULT_NORMAL_STATUS),
  blockingStep: wf ? wf.blockingStep ?? null : s.blockingStep ?? null,
  lastUpdate: wf && wf.createdAt > s.updatedAt ? wf.createdAt : s.updatedAt,
});

export const getCurrentWorkflow = async (student) =>
  calculateWorkflow(student, (await latestWorkflowByStudent([student._id])).get(String(student._id)));

// Every status change goes through here so the log is the single source of truth
export async function recordWorkflowAction({ student, action, toStatus, blockingStep = null, performedBy = null, reason = null }) {
  const { workflowStatus } = await getCurrentWorkflow(student);
  const entry = await Workflow.create({
    student: student._id,
    action,
    // a stale/unknown stored value must not make the whole log entry fail validation
    fromStatus: ALL_STATUSES.includes(workflowStatus) ? workflowStatus : null,
    toStatus,
    blockingStep,
    performedBy,
      reason
  });
 if (SCHEDULE_ACTIVITY_ACTIONS.includes(toStatus)) {
    try {
      await recordScheduleActivity({ student, workflowId: entry._id, action: toStatus, staffId: performedBy, reason });
    } catch (err) {
      console.error('Schedule activity history was not recorded:', err.message); // never block the workflow action
    }
  }

  // Mirror the new status onto the user document so every screen that reads the user
  // (profile, lists, schedule) shows the current workflow. Raw update: no full validation.
  await mongoose.connection.db
    .collection('users')
    .updateOne(
      { _id: student._id },
      { $set: { workflowStatus: toStatus, blockingStep, lastUpdate: entry.createdAt } }
    );
  return entry;
}
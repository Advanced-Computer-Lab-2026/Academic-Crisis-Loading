import Workflow, { DEFAULT_NORMAL_STATUS, DEFAULT_ADVISING_STATUS } from '../models/Workflow.js';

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
export async function recordWorkflowAction({ student, action, toStatus, blockingStep = null, performedBy = null }) {
  const { workflowStatus } = await getCurrentWorkflow(student);
  return Workflow.create({
    student: student._id,
    action,
    fromStatus: workflowStatus,
    toStatus,
    blockingStep,
    performedBy,
  });
}
import mongoose from 'mongoose';

export const NORMAL_STATUSES = [
  'Schedule Assigned',
  'Swap Request Open',
  'Swap Completed',
  'Swap Withdrawn',
  'Swap Expired',
];

export const ADVISING_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
];

export const ALL_STATUSES = [...NORMAL_STATUSES, ...ADVISING_STATUSES];
export const DEFAULT_NORMAL_STATUS = 'Schedule Assigned';
export const DEFAULT_ADVISING_STATUS = 'Not Started';

const workflowSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, required: true, trim: true }, // e.g. "Swap Request Submitted"
    fromStatus: { type: String, enum: ALL_STATUSES, default: null },
    toStatus: { type: String, enum: ALL_STATUSES, required: true },
    blockingStep: { type: String, default: null },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    scheduleVersion: { type: Number, min: 1, default: null },
    scheduleActivityKey: { type: mongoose.Schema.Types.ObjectId, default: null },
    scheduleStaffSnapshot: { name: String, email: String, role: String },
        reason: { type: String, trim: true, default: null }, // e.g. why a schedule was reopened
  },
  { timestamps: true }
);

// Req 123: whenever a schedule is Processed or Reopened, copy that log entry into the schedule activity
// history. It lives here (not in one controller) so it works however the log entry gets written.
async function copyToScheduleHistory(entries) {
  try {
    const { recordFromWorkflowEntry } = await import('../services/scheduleActivityService.js');
    for (const entry of [].concat(entries)) await recordFromWorkflowEntry(entry);
  } catch (err) {
    console.error('Schedule activity history was not recorded:', err.message); // never block the workflow action
  }
}
workflowSchema.post('save', function (doc) { return copyToScheduleHistory(doc); });
workflowSchema.post('insertMany', function (docs) { return copyToScheduleHistory(docs); });

export default mongoose.models.Workflow || mongoose.model('Workflow', workflowSchema);

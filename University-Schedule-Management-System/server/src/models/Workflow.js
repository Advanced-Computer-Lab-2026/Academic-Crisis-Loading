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
        reason: { type: String, trim: true, default: null }, // e.g. why a schedule was reopened
  },
  { timestamps: true }
);

export default mongoose.models.Workflow || mongoose.model('Workflow', workflowSchema);
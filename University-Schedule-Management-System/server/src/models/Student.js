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

const studentSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    gucEmail: { type: String, required: true, unique: true, lowercase: true, trim: true },
    studentId: { type: String, required: true, unique: true, trim: true },
    studentType: { type: String, enum: ['normal', 'advising'], required: true },
    major: { type: String, required: true, trim: true },
    currentSemester: { type: Number, required: true, min: 1 },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    workflowStatus: { type: String, enum: [...NORMAL_STATUSES, ...ADVISING_STATUSES] },
    blockingStep: { type: String, default: null },
  },
  { timestamps: true }
);

studentSchema.pre('validate', function (next) {
  if (!this.workflowStatus) {
    this.workflowStatus = this.studentType === 'advising' ? 'Not Started' : 'Schedule Assigned';
  }
  next();
});

export default mongoose.model('Student', studentSchema);
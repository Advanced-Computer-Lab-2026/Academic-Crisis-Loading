import mongoose from 'mongoose';
import { STATUS } from '../services/scheduleStatus.js';

const { Schema } = mongoose;

// The labels this feature writes come from scheduleStatus.js, which picks them from the workflow's own
// status list (so the processed label may be "Processed" or "Final Processed"). The fixed names are
// kept as well so drafts saved earlier under either label still load and save.
export const DRAFT_STATUSES = [
  ...new Set([
    STATUS.DRAFT,
    STATUS.READY,
    STATUS.PROCESSED,
    'Draft',
    'Ready for Student Review',
    'Processed',
    'Final Processed'
  ])
];

// One course of the advising student's schedule. Slots are stored as group numbers (one per
// activity type), exactly like Registration.lectureGroup / tutorialGroup / labGroup.
const entrySchema = new Schema(
  {
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true },
    courseName: { type: String },
    creditHours: { type: Number, default: 0 },
    offering: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    isMandatory: { type: Boolean, default: false },
    lectureGroup: { type: Number, default: null },
    tutorialGroup: { type: Number, default: null },
    labGroup: { type: Number, default: null },
    extraHoursRequestId: { type: String, default: null },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    addedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

// Activity history (processing / reopening / ...). Staff details are copied so an entry
// survives later changes to, or removal of, the staff member.
const historySchema = new Schema(
  {
    action: { type: String, required: true },
    version: { type: Number, default: 0 },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byName: String,
    byEmail: String,
    byRole: String,
    activityKey: { type: Schema.Types.ObjectId, default: undefined },
    studentId: String,
    studentName: String,
    reason: String,
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const scheduleDraftSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    academicYear: { type: String, required: true }, // "2026/2027" (same form as course offerings)
    term: { type: String, required: true }, // Winter | Spring | Summer | Fall
    status: { type: String, enum: DRAFT_STATUSES, default: 'Draft' },
    // Number of times this schedule has been processed (0 = never).
    version: { type: Number, default: 0 },
    entries: { type: [entrySchema], default: [] },
    history: { type: [historySchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastSavedAt: Date,
    readyAt: Date,
    processedAt: Date,
    processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reopenedAt: Date,
    reopenReason: String
  },
  // optimisticConcurrency: two people saving the same draft at once -> the second save fails (VersionError)
  { timestamps: true, optimisticConcurrency: true }
);

scheduleDraftSchema.index({ student: 1, academicYear: 1, term: 1 }, { unique: true });

export const ScheduleDraft =
  mongoose.models.ScheduleDraft || mongoose.model('ScheduleDraft', scheduleDraftSchema);
export default ScheduleDraft;

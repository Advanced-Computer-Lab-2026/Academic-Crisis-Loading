import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ACTIVITY_ACTIONS = ['Processed', 'Reopened'];

// One row per schedule processing / reopening of an advising student's schedule (req 123).
// Staff details are copied in, so the history keeps showing who acted even if their account changes later.
const scheduleActivitySchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    studentId: { type: String, required: true, trim: true, index: true },
    studentName: { type: String, trim: true, default: null },
    action: { type: String, enum: ACTIVITY_ACTIONS, required: true, index: true },
    scheduleVersion: { type: Number, required: true, min: 1 },
    staff: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    staffName: { type: String, trim: true, default: null },
    staffEmail: { type: String, trim: true, lowercase: true, default: null },
    staffRole: { type: String, trim: true, default: null },
    performedAt: { type: Date, required: true, default: Date.now, index: true },
    reopeningReason: { type: String, trim: true, default: null },
    workflow: { type: Schema.Types.ObjectId, ref: 'Workflow', default: null }, // the workflow log entry this came from
    activityKey: { type: Schema.Types.ObjectId, default: null }
  },
  { timestamps: true }
);

scheduleActivitySchema.index({ performedAt: -1, _id: -1 });
scheduleActivitySchema.index(
  { workflow: 1 },
  { unique: true, partialFilterExpression: { workflow: { $type: 'objectId' } } }
);
scheduleActivitySchema.index({ activityKey: 1 }, { unique: true, partialFilterExpression: { activityKey: { $type: 'objectId' } } });

export const ScheduleActivity =
  mongoose.models.ScheduleActivity || mongoose.model('ScheduleActivity', scheduleActivitySchema);
export default ScheduleActivity;

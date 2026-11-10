import mongoose from 'mongoose';

const { Schema } = mongoose;

const scheduleChangeRequestSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    term: { type: Schema.Types.ObjectId, ref: 'Term', required: true, index: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, default: '' },
    componentType: { type: String, enum: ['lecture', 'tutorial', 'lab'], required: true },
    currentSlot: {
      groupNumber: { type: Number, required: true },
      day: { type: String, required: true },
      startTime: { type: String, required: true },
      endTime: { type: String, required: true },
      room: { type: String, default: '' }
    },
    preferenceNote: { type: String, trim: true, maxlength: 500, default: '' },
    academicYear: { type: String, required: true },
    season: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'withdrawn'],
      default: 'pending'
    },
    response: {
      message: { type: String, trim: true, default: '' },
      responderName: { type: String, trim: true, default: '' },
      responderRole: { type: String, trim: true, default: '' },
      respondedAt: { type: Date, default: null }
    },
    replacementSlot: {
      groupNumber: Number,
      day: String,
      startTime: String,
      endTime: String,
      room: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

scheduleChangeRequestSchema.index(
  { student: 1, term: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);

export const ScheduleChangeRequest =
  mongoose.models.ScheduleChangeRequest ||
  mongoose.model('ScheduleChangeRequest', scheduleChangeRequestSchema);

export default ScheduleChangeRequest;

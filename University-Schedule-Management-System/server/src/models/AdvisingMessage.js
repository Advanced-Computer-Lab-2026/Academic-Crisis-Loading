import mongoose from 'mongoose';

// One chat message between an advising student and their advisor.
const advisingMessageSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sender: { type: String, enum: ['student', 'advisor'], required: true },
    kind: { type: String, enum: ['text', 'meeting', 'reschedule'], default: 'text' },
    text: { type: String, trim: true, maxlength: 1000, default: '' },
    meeting: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMeeting', default: null },
    reschedule: {
      meetingId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMeeting' },
      oldStartsAt: Date,
      oldEndsAt: Date,
      startsAt: Date,
      endsAt: Date,
      pendingRequest: { type: Boolean, default: false },
      status: { type: String, enum: ['proposed', 'accepted', 'declined'] }
    },
    readAt: { type: Date, default: null }
  },
  { timestamps: true }
);

advisingMessageSchema.index({ student: 1, advisor: 1, createdAt: 1 });

export const AdvisingMessage =
  mongoose.models.AdvisingMessage || mongoose.model('AdvisingMessage', advisingMessageSchema);
export default AdvisingMessage;
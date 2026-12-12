import mongoose from 'mongoose';

const advisingMeetingSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    description: { type: String, required: true, trim: true, minlength: 5, maxlength: 1000 },

    // What the student asked for, kept even if the advisor later changes the time.
    requestedStart: { type: Date, required: true },
    // The current time of the meeting.
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },

    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
      index: true
    },
    rescheduledByAdvisor: { type: Boolean, default: false },
    advisorNote: { type: String, trim: true, maxlength: 500, default: '' },
    decidedAt: { type: Date, default: null },
    cancelledBy: { type: String, enum: ['student', 'advisor', null], default: null },

    // Set when the advisor offers a new time. The student accepts or declines it in the chat.
    reschedule: {
      status: { type: String, enum: ['proposed', 'accepted', 'declined'] },
      pendingRequest: { type: Boolean, default: false },
      startsAt: { type: Date },
      endsAt: { type: Date },
      note: { type: String, trim: true, maxlength: 500 },
      proposedAt: { type: Date },
      respondedAt: { type: Date },
      newMeeting: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMeeting' }
    },

    // Filled when the advisor accepts: the Google Calendar event and its Meet link.
    meetLink: { type: String, default: null },
    googleEventId: { type: String, default: null }
  },
  { timestamps: true }
);

advisingMeetingSchema.index({ advisor: 1, status: 1, startsAt: 1 });

// "active" = still holding its time slot (pending or accepted). Two active meetings can never start
// at the same time for the same advisor, even if two students press "send" at the same moment.
advisingMeetingSchema.add({ active: { type: Boolean, default: true } });
advisingMeetingSchema.pre('validate', function (next) {
  this.active = ['pending', 'accepted'].includes(this.status);
  next();
});
advisingMeetingSchema.index({ advisor: 1, startsAt: 1 }, { unique: true, partialFilterExpression: { active: true } });

export const AdvisingMeeting =
  mongoose.models.AdvisingMeeting || mongoose.model('AdvisingMeeting', advisingMeetingSchema);
export default AdvisingMeeting;
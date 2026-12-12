import mongoose from 'mongoose';

const { Schema } = mongoose;

export const STUDY_SESSION_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled', 'expired', 'invalidated'];
export const PARTICIPANT_STATUSES = ['organizer', 'invited', 'accepted', 'declined'];

const participantSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, trim: true, default: '' },
  status: { type: String, enum: PARTICIPANT_STATUSES, required: true },
  respondedAt: Date
}, { _id: false });

const suggestionSchema = new Schema({
  date: String,
  day: String,
  startTime: String,
  endTime: String,
  room: String
}, { _id: false });

// One booked study session in one room for one slot on one date (Study Planner).
//   pending      group booking: the room is held until a classmate accepts (holdExpiresAt)
//   confirmed    solo booking, or at least one classmate accepted
//   completed    the slot is over
//   cancelled    the organizer cancelled it, or every classmate declined
//   expired      nobody accepted before the hold ran out
//   invalidated  a class, club meeting or schedule change now clashes with it (see suggestion)
const studySessionSchema = new Schema(
  {
    term: { type: Schema.Types.ObjectId, ref: 'Term', required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    courseCode: { type: String, trim: true, default: '' },
    courseName: { type: String, trim: true, default: '' },
    organizer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    participants: [participantSchema],
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // Cairo calendar day
    day: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true, trim: true, uppercase: true },
    status: { type: String, enum: STUDY_SESSION_STATUSES, required: true },
    holdExpiresAt: { type: Date, default: null },
    statusReason: { type: String, trim: true, default: '' },
    suggestion: { type: suggestionSchema, default: null },
    rebookedTo: { type: Schema.Types.ObjectId, ref: 'StudySession', default: null },
    // Double-booking guard. While a session is active (pending or confirmed) it owns one key for its room
    // and one for each person in it, e.g. "room:C7.201:2026-12-08:10:15" and "user:<id>:2026-12-08:10:15".
    // The unique index below makes MongoDB refuse a second active session with the same key, even when
    // two people click Book at the same moment.
    active: { type: Boolean, default: true },
    lockKeys: { type: [String], default: [] }
  },
  { timestamps: true, collection: 'studysessions' }
);

studySessionSchema.index({ lockKeys: 1 }, { unique: true, partialFilterExpression: { active: true } });
studySessionSchema.index({ 'participants.user': 1, date: 1 });
studySessionSchema.index({ room: 1, date: 1, active: 1 });

export const StudySession = mongoose.model('StudySession', studySessionSchema);

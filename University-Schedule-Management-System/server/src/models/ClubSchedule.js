import mongoose from "mongoose";
import { CLUB_DAYS } from "./Club.js";

const { Schema } = mongoose;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // "HH:MM", 24h

// One weekly meeting (a track can have several of these).
const sessionSchema = new Schema({
  day: { type: String, enum: CLUB_DAYS, required: true },
  startTime: { type: String, required: true, match: TIME_RE },
  endTime: { type: String, required: true, match: TIME_RE },
  location: { type: String, trim: true, default: "" }
});

// The sessions of one track. track is null for a club that has no tracks.
const trackSessionsSchema = new Schema({
  track: { type: Schema.Types.ObjectId, default: null },
  sessions: [sessionSchema]
}, { _id: false });

// An important event of the club (opening event, workshop...).
const eventSchema = new Schema({
  name: { type: String, required: true, trim: true },
  date: { type: Date, required: true },
  startTime: { type: String, default: "", validate: (value) => !value || TIME_RE.test(value) },
  endTime: { type: String, default: "", validate: (value) => !value || TIME_RE.test(value) }
});

// Everything the president prepares for one club in one term, and where it is in the approval process:
//   draft      the president (or administrator) is still editing; also used when it is sent back
//   submitted  sent to the administrator, waiting to be published
//   published  students can see it and apply
const clubScheduleSchema = new Schema(
  {
    club: { type: Schema.Types.ObjectId, ref: "Club", required: true },
    term: { type: Schema.Types.ObjectId, ref: "Term", required: true },
    trackSessions: [trackSessionsSchema],
    events: [eventSchema],
    applicationDeadline: { type: Date, default: null },
    status: { type: String, enum: ["draft", "submitted", "published"], default: "draft" },
    reviewNote: { type: String, trim: true, default: "" },
    submittedAt: Date,
    publishedAt: Date
  },
  { timestamps: true, collection: "clubschedules" }
);

clubScheduleSchema.index({ club: 1, term: 1 }, { unique: true });
clubScheduleSchema.index({ term: 1, status: 1 });

export const ClubSchedule = mongoose.model("ClubSchedule", clubScheduleSchema);

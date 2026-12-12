import mongoose from "mongoose";

const { Schema } = mongoose;

// A student application to join one track of a club in a term. The president approves or rejects it.
// An approved application is the membership.
const clubApplicationSchema = new Schema(
  {
    club: { type: Schema.Types.ObjectId, ref: "Club", required: true },
    term: { type: Schema.Types.ObjectId, ref: "Term", required: true },
    student: { type: Schema.Types.ObjectId, ref: "User", required: true },
    track: { type: Schema.Types.ObjectId, default: null },
    trackName: { type: String, trim: true, default: "" },

    // The application form
    fullName: { type: String, required: true, trim: true },
    major: { type: String, required: true, trim: true },
    gpa: { type: Number, required: true, min: 0, max: 4 },
    motivation: { type: String, required: true, trim: true },
    previousActivities: { type: String, trim: true, default: "" },
    cv: {
      originalName: String,
      storedName: String, // file name inside uploads/club-cvs
      mimeType: String,
      size: Number
    },

    // True when the chosen track clashed with the student weekly classes at the time of applying.
    clashesWithSchedule: { type: Boolean, default: false },
    isTrackHead: { type: Boolean, default: false },

    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    decisionNote: { type: String, trim: true, default: "" },
    decidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: Date,
    previousRejections: {
      type: [{
        trackName: { type: String, trim: true, default: "" },
        note: { type: String, trim: true, default: "" },
        decidedAt: Date
      }],
      default: []
    }
  },
  { timestamps: true, collection: "clubapplications" }
);

clubApplicationSchema.index({ club: 1, student: 1, term: 1 }, { unique: true });
clubApplicationSchema.index({ student: 1, term: 1 });
clubApplicationSchema.index({ club: 1, term: 1, status: 1 });

export const ClubApplication = mongoose.model("ClubApplication", clubApplicationSchema);

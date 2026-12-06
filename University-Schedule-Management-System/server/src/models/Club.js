import mongoose from "mongoose";

const { Schema } = mongoose;

// Clubs never meet on Friday (day off).
export const CLUB_DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];

// A track (committee position) of a club. Students apply to one track.
const trackSchema = new Schema({
  name: { type: String, required: true, trim: true },
  committee: { type: String, trim: true, default: "" },
  description: { type: String, trim: true, default: "" },
  descriptionSource: { type: String, trim: true, default: "" }
});

// Reads the clubs that already exist in your database collection "clubs". Nothing is imported and
// the administrator does not create clubs: he assigns a president and publishes the ones he wants.
// Only the "president" field is written to a club document.
const clubSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    establishedYear: { type: Number },
    category: { type: String, trim: true, default: "General" },
    about: { type: String, trim: true, default: "" },
    vision: { type: String, trim: true, default: "" },
    mission: { type: String, trim: true, default: "" },
    achievements: [{ type: String, trim: true }],
    contactEmail: { type: String, trim: true, lowercase: true, default: "" },
    // Optional. Leave empty for a club without a member limit.
    maxMembers: { type: Number, min: 1 },
    tracks: [trackSchema],
    // The student who runs the club (chosen by the administrator).
    president: { type: Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, collection: "clubs", autoIndex: false }
);

// autoIndex is off on purpose, so this model never creates or changes indexes on your existing collection.

export const Club = mongoose.model("Club", clubSchema);

import mongoose from 'mongoose';

const { Schema } = mongoose;


const courseSchema = new Schema(
  {
    code: { type: String, required: true, trim: true }, // e.g. "CSEN 102"
    name: { type: String, required: true },
    creditHours: Number,
    lectureHours: { type: Number, default: 0 },
    tutorialHours: { type: Number, default: 0 },
    labHours: { type: Number, default: 0 },
    courseType: String, // core | huma | elective
    faculty: String,
    majors: [String], // ["CSEN", "DMET"]
    recommendedSemester: Number,
    recommendedSemesterByMajor: { type: Map, of: Number },
    offeringSeasons: [String], // ["Winter"] / ["Spring"]
    prerequisites: [String]
  },
  {
    // Change this if your Atlas collection is not literally named "courses".
    collection: 'courses',
    autoIndex: false // never create indexes on the shared curriculum data
  }
);

// The guard avoids OverwriteModelError if the model is registered twice.
export const Course = mongoose.models.Course || mongoose.model('Course', courseSchema);
import mongoose from 'mongoose';

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 0 },
    lectureHours: { type: Number, min: 0, default: 0 },
    tutorialHours: { type: Number, min: 0, default: 0 },
    labHours: { type: Number, min: 0, default: 0 },
    courseType: { type: String, enum: ['core', 'elective', 'huma'], required: true },
    faculty: { type: String, required: true },
    majors: { type: [String], default: [] },
    recommendedSemester: { type: Number, required: true, min: 1 },
    recommendedSemesterByMajor: { type: mongoose.Schema.Types.Mixed },
    offeringSeasons: { type: [String], default: [] },
    prerequisites: { type: [String], default: [] },
    credits: { type: Number, required: true }// course codes
  },
  { timestamps: true ,
    // Change this if your Atlas collection is not literally named "courses".
    collection: 'courses',
    autoIndex: false // never create indexes on the shared curriculum data
  }
);

export const Course = mongoose.model('Course', courseSchema);

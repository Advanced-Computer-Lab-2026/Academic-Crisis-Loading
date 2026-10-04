import mongoose from 'mongoose';

const { Schema } = mongoose;

// Weekly contact hours of a curriculum course (2 hours = 1 lecture, tutorial or lab session).
// One document per course code. The course itself only stores its credit hours.
const curriculumHoursSchema = new Schema(
  {
    code: { type: String, required: true, trim: true }, // e.g. "CSEN 102"
    // Upper-case code without spaces ("CSEN102"); this is what offerings look up.
    key: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: String,
    lectureHours: { type: Number, default: 0, min: 0 },
    tutorialHours: { type: Number, default: 0, min: 0 },
    labHours: { type: Number, default: 0, min: 0 }
  },
  { collection: 'curriculum_hours' }
);

export const hoursKey = (code) => String(code ?? '').toUpperCase().replace(/\s+/g, '');

export const CurriculumHours =
  mongoose.models.CurriculumHours || mongoose.model('CurriculumHours', curriculumHoursSchema);
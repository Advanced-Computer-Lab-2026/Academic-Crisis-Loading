import mongoose from 'mongoose';

const termSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true }, // e.g. "2025-2026"
    season: { type: String, enum: ['Winter', 'Spring', 'Summer', 'Fall'], required: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true } // normal-student whole-schedule-swap deadline
  },
  { timestamps: true }
);

termSchema.index({ academicYear: 1, season: 1 }, { unique: true });

export const Term = mongoose.model('Term', termSchema);

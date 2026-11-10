import mongoose from 'mongoose';

// One document per student's bachelor project (collection: bachelorprojects).
const bachelorProjectSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    draft: { type: mongoose.Schema.Types.ObjectId, default: null }, // the scheduledrafts document it was added to
    academicYear: { type: String, required: true }, // e.g. "2026/2027"
    term: { type: String, enum: ['Winter', 'Spring'], required: true },
    extraHours: { type: Boolean, default: true }, // follows the extra-hours approval and payment flow
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

// A student has the bachelor project once.
bachelorProjectSchema.index({ student: 1, course: 1 }, { unique: true });

export const BachelorProject =
  mongoose.models.BachelorProject || mongoose.model('BachelorProject', bachelorProjectSchema);
export default BachelorProject;
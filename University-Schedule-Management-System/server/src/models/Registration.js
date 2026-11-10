import mongoose from 'mongoose';

const { Schema } = mongoose;

// One document per (student, course) the student is registered in.
// isFailed / advisorApproved only matter for advising students:
//   - isFailed: the student failed this course before
//   - advisorApproved: the advisor agreed that the student can take it again
// lectureGroup / tutorialGroup / labGroup: the group numbers the student is assigned to
// (they match groupNumber of the slots in the course offering). null = not assigned.
const registrationSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    isFailed: { type: Boolean, default: false },
    advisorApproved: { type: Boolean, default: false },
    lectureGroup: { type: Number, default: null },
    tutorialGroup: { type: Number, default: null },
    labGroup: { type: Number, default: null },
    bachelorProject: { type: Boolean, default: false },
    projectTerm: { type: String, enum: ['Winter', 'Spring'], default: null }
  },
  { timestamps: true }
);

registrationSchema.index({ student: 1, course: 1 }, { unique: true });

export const Registration = mongoose.model('Registration', registrationSchema, 'registered_courses');
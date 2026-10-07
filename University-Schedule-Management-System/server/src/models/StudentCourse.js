import mongoose from 'mongoose';

const studentCourseSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    status: {
      type: String,
      enum: ['passed', 'failed', 'unattended'],
      required: true
    },
    hasApprovedRemoval: { type: Boolean, default: false },
    semester: { type: String }
  },
  { timestamps: true }
);

export const StudentCourse = mongoose.model('StudentCourse', studentCourseSchema);

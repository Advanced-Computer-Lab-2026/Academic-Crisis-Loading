import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    studentId: { type: String },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false }, // never returned by default
    role: {
      type: String,
      enum: ['normal_student', 'advising_student', 'advisor', 'coordinator', 'administrator'],
      required: true,
    },
    studentType: { type: String, enum: ['normal', 'advising'] },
    gpa: Number,
    faculty: String,
    major: String,
    academicStanding: String,
    currentSemester: Number,
    enrollmentStatus: String,
    isActive: { type: Boolean, default: true },

    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    workflowStatus: String,
    blockingStep: { type: String, default: null },
  },
  { timestamps: true }
);

export default mongoose.model('User', userSchema);
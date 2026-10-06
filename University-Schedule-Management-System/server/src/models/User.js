import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },

    // added so users.json can be seeded and accounts can be (de)activated
    role: {
      type: String,
      enum: ['advising_student', 'normal_student', 'advisor', 'coordinator', 'administrator'],
      default: 'advising_student'
    },
    isActive: { type: Boolean, default: true },
    studentId: { type: String, unique: true, sparse: true },
    studentType: String,
    gpa: Number,
    faculty: String,
    major: String,
    academicStanding: String,
    currentSemester: Number,
    enrollmentStatus: String
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
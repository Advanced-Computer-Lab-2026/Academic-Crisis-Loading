import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      trim: true,
    },
    name: {
      type: String,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      required: true,
      enum: [
        'normal_student',
        'advising_student',
        'advising-student',
        'advisor',
        'coordinator',
        'administrator',
      ],
    },
    isActive: {
      type: Boolean,
      default: true,
    },

    // --- Password Reset (OTP) Fields ---
    resetOtp: {
      type: String,
      default: null,
    },
    resetOtpExpires: {
      type: Date,
      default: null,
    },

    // --- Student-Specific Profile Fields ---
    studentId: {
      type: String,
      default: null,
    },
    studentType: {
      type: String,
      enum: ['normal', 'advising', null],
      default: null,
    },
    faculty: {
      type: String,
      default: null,
    },
    major: {
      type: String,
      default: null,
    },
    gpa: {
      type: Number,
      default: null,
    },
    academicStanding: {
      type: String,
      default: null,
    },
    currentSemester: {
      type: Number,
      default: null,
    },
    enrollmentStatus: {
      type: String,
      default: null,
    },
    studyGroup: {
      type: String,
      default: null,
    },
    assignedAdvisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isAdvisingAdvisor: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

export default mongoose.model('User', userSchema);
import mongoose from 'mongoose';

const courseHistorySchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    courseCode: { type: String, trim: true },
    name: { type: String, trim: true },
    title: { type: String, trim: true },
    creditHours: { type: Number, min: 0 },
    grade: { type: String, trim: true },
    prerequisites: [{ type: String, trim: true }],
    offeringSeason: { type: String, trim: true }
  },
  { _id: false }
);

const academicHistorySchema = new mongoose.Schema(
  {
    major: { type: String, trim: true },
    gpa: { type: Number, min: 0, max: 4 },
    completedHours: { type: Number, min: 0 },
    currentSemester: { type: String, trim: true },
    completedCourses: [courseHistorySchema],
    currentCourses: [courseHistorySchema],
    remainingCourses: [courseHistorySchema]
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    fullName: { type: String },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },
    studentId: { type: String, unique: true, sparse: true },
    role: {
      type: String,
      enum: [
        'normal-student',
        'normal_student',
        'advising-student',
        'advising_student',
        'advisor',
        'coordinator',
        'administrator'
      ],
      default: 'normal-student'
    },
    isAdvisingAdvisor: { type: Boolean, default: false },
    removedFromAdvisingSystemAt: { type: Date },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    major: { type: String, trim: true },
    gpa: { type: Number, min: 0, max: 4 },
    completedHours: { type: Number, min: 0 },
    currentSemester: { type: String, trim: true },
    completedCourses: [courseHistorySchema],
    currentCourses: [courseHistorySchema],
    remainingCourses: [courseHistorySchema],
    academicHistory: academicHistorySchema
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);



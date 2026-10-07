import mongoose from 'mongoose';

<<<<<<< HEAD
const advisorHistorySchema = new mongoose.Schema(
  {
    previousAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    advisorName: { type: String, required: true },
    advisorEmail: { type: String, required: true },
    assignedAt: { type: Date, required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
=======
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

const dayPreferenceSchema = new mongoose.Schema(
  {
    day: { type: String, trim: true, required: true },
    priority: { type: Number, min: 1 }
  },
  { _id: false }
);

const timeRangePreferenceSchema = new mongoose.Schema(
  {
    day: { type: String, trim: true },
    start: { type: String, trim: true, required: true },
    end: { type: String, trim: true, required: true },
    priority: { type: Number, min: 1 }
  },
  { _id: false }
);

const groupPreferenceSchema = new mongoose.Schema(
  {
    group: { type: String, trim: true, required: true },
    courseCode: { type: String, trim: true },
    priority: { type: Number, min: 1 }
  },
  { _id: false }
);

const rankedPreferenceSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        'preferred-day',
        'avoided-day',
        'preferred-time-range',
        'avoided-time-range',
        'preferred-group',
        'desired-day-off',
        'note'
      ],
      required: true
    },
    value: { type: String, trim: true, required: true },
    priority: { type: Number, min: 1, required: true }
  },
  { _id: false }
);

const schedulingPreferencesSchema = new mongoose.Schema(
  {
    preferredDays: [dayPreferenceSchema],
    avoidedDays: [dayPreferenceSchema],
    preferredTimeRanges: [timeRangePreferenceSchema],
    avoidedTimeRanges: [timeRangePreferenceSchema],
    preferredGroups: [groupPreferenceSchema],
    desiredDaysOff: [dayPreferenceSchema],
    rankedPreferences: [rankedPreferenceSchema],
    note: { type: String, trim: true, maxlength: 1000 },
    submittedAt: { type: Date },
    updatedAt: { type: Date }
>>>>>>> submit/update-preference-schedule
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
<<<<<<< HEAD
    // Some existing team database records use fullName instead of name.
    fullName: { type: String },
    studentId: { type: String },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: {
      type: String,
      enum: ['normal-student', 'advising-student', 'advising_student', 'advisor', 'coordinator', 'administrator'],
      default: 'normal-student'
    },
    isActive: { type: Boolean, default: true },
    // Advising membership is separate from the account and its historical actions.
    isAdvisingAdvisor: { type: Boolean, default: false },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    advisorHistory: { type: [advisorHistorySchema], default: [] }
=======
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
    academicHistory: academicHistorySchema,
    schedulingPreferences: schedulingPreferencesSchema
>>>>>>> submit/update-preference-schedule
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);



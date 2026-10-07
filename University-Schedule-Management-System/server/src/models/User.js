import mongoose from 'mongoose';

const advisorHistorySchema = new mongoose.Schema(
  {
    previousAdvisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    advisor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    advisorName: {
      type: String,
      required: true
    },
    advisorEmail: {
      type: String,
      required: true
    },
    assignedAt: {
      type: Date,
      required: true
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  { _id: false }
);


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
    schedulingPreferences: schedulingPreferencesSchema,
    isActive: { type: Boolean, default: true },
    advisorHistory: { type: [advisorHistorySchema], default: [] },
    workflowStatus: String,
    blockingStep: { type: String, default: null },
    faculty: String,
    academicStanding: String,
    enrollmentStatus: String,
    department: String,
    phoneNumber: String,
    isActive: { type: Boolean, default: true },
     studentId: {
      type: String,
      match: [/^\d{2}-\d{5}$/, 'Please provide a valid student ID in XX-XXXXX format']
    },
    studentType: String,
    gpa: Number,
    faculty: String,
    major: String,
    academicStanding: String,
    currentSemester: Number,
    enrollmentStatus: String,
    department: String,
    phoneNumber: String,

    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    workflowStatus: String,
    blockingStep: { type: String, default: null },
  },
  { timestamps: true }
);

// The guard avoids OverwriteModelError if the model is registered twice.
export const User = mongoose.models.User || mongoose.model('User', userSchema);

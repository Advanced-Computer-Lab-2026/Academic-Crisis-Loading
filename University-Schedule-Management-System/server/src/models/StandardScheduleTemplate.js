import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema({
  courseCode: { type: String, required: true, trim: true, uppercase: true },
  courseName: { type: String, required: true, trim: true },
  activityType: { type: String, enum: ['lecture', 'tutorial', 'lab'], required: true },
  groupNumber: { type: String, required: true, trim: true },
  day: { type: String, enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], required: true },
  startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  room: { type: String, required: true, trim: true }
}, { _id: false });

const templateSchema = new mongoose.Schema({
  academicYear: { type: String, required: true, trim: true },
  term: { type: String, enum: ['Winter', 'Spring', 'Summer'], required: true },
  major: { type: String, required: true, trim: true, uppercase: true },
  semester: { type: Number, required: true, min: 1, max: 20, validate: Number.isInteger },
  studyGroup: { type: String, required: true, trim: true },
  // May be empty right after creation; updates require at least one session.
  sessions: { type: [sessionSchema], default: [] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

templateSchema.index(
  { academicYear: 1, term: 1, major: 1, semester: 1, studyGroup: 1 },
  { unique: true }
);

// added a static method to find the latest template for a given group, major, semester, academic year, and term
templateSchema.statics.findForGroup = function ({ major, semester, studyGroup, academicYear, term }) {
  const filter = { major: String(major).trim().toUpperCase(), semester, studyGroup: String(studyGroup).trim() };
  if (academicYear) filter.academicYear = academicYear;
  if (term) filter.term = term;
  return this.findOne(filter).sort({ createdAt: -1 });
};

export const StandardScheduleTemplate = mongoose.model('StandardScheduleTemplate', templateSchema);

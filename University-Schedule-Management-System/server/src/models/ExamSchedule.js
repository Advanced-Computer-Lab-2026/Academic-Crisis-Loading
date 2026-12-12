import mongoose from 'mongoose';

const { Schema } = mongoose;

export const EXAM_SCHEDULE_STATUSES = ['draft', 'published', 'archived'];

// One exam of the timetable. students: who sits it (taken from their registrations when the draft was generated).
const examSchema = new Schema({
  course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, required: true, trim: true },
  courseName: { type: String, trim: true, default: '' },
  creditHours: { type: Number, required: true, min: 0 },
  heavy: { type: Boolean, default: false },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  day: { type: String, required: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  students: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  movedByHand: { type: Boolean, default: false },
  // Where everyone sits. A room holds one exam a day and each seat number in it is used once.
  rooms: [{ _id: false, room: String, capacity: Number, count: Number }],
  seating: [{ _id: false, student: { type: Schema.Types.ObjectId, ref: 'User' }, room: String, seat: Number }],
  unseated: { type: Number, default: 0 }
}, { _id: false });

const unplacedSchema = new Schema({
  course: { type: Schema.Types.ObjectId, ref: 'Course' },
  courseCode: String,
  courseName: String,
  creditHours: Number,
  students: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  reason: String
}, { _id: false });

// A generated exam timetable for one term. Drafts can be regenerated, edited or deleted; publishing one archives the
// term's previously published timetable and notifies every student who has an exam in it.
const examScheduleSchema = new Schema(
  {
    term: { type: Schema.Types.ObjectId, ref: 'Term', required: true, index: true },
    termLabel: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    status: { type: String, enum: EXAM_SCHEDULE_STATUSES, default: 'draft', index: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    seed: { type: Number, required: true },
    exams: [examSchema],
    unplaced: [unplacedSchema],
    // The exam rooms available when the draft was generated (from the term's lecture halls and tutorial rooms).
    roomPool: [{ _id: false, code: String, seats: Number }],
    generatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, default: null },
    notifiedCount: { type: Number, default: 0 }
  },
  { timestamps: true, collection: 'examschedules' }
);

examScheduleSchema.index({ 'exams.students': 1, status: 1 });

export const ExamSchedule = mongoose.models.ExamSchedule || mongoose.model('ExamSchedule', examScheduleSchema);

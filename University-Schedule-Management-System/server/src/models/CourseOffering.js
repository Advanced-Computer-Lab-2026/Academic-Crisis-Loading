import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const TERMS = ['Winter', 'Spring', 'Summer', 'Fall'];
export const MAJORS = ['CSEN', 'DMET'];
export const STATUSES = ['draft', 'published'];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/; // "HH:MM", 24h

// One lecture / tutorial / lab group.
const slotSchema = new Schema({
  type: { type: String, enum: SLOT_TYPES, required: true },
  groupNumber: { type: Number, required: true, min: 1 },
  // Tutorials and labs belong to a lecture group: parentGroup is that lecture's
  // groupNumber (e.g. tutorial 5 and lab 5 with parentGroup 1 belong to lecture 1).
  // Lectures never have one.
  parentGroup: { type: Number, min: 1 },
  day: { type: String, enum: DAYS, required: true },
  startTime: { type: String, required: true, match: TIME_RE },
  endTime: { type: String, required: true, match: TIME_RE },
  room: { type: String, required: true, trim: true, uppercase: true },
  maxCapacity: { type: Number, required: true, min: 1 },
  // Maintained by the enrollment feature, never set by the admin.
  assignedCount: { type: Number, default: 0, min: 0 }
});

// System-calculated, never stored.
slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedCount;
});

const offeringSchema = new Schema(
  {
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    // Copies of the course's code and name, so they are readable in the database.
    // The controller refreshes them whenever the offering is saved.
    courseCode: String,
    courseName: String,
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ }, // "2026/2027"
    term: { type: String, enum: TERMS, required: true },
    // Weekly contact hours for THIS offering (2 hours = 1 session). They live here, not
    // on the course, because the course only stores its credit hours.
    // No schema default on purpose: offerings saved before this change have none, and
    // the controller falls back to the course's hours for those.
    lectureHours: { type: Number, min: 0 },
    tutorialHours: { type: Number, min: 0 },
    labHours: { type: Number, min: 0 },
    // Where each of the three hour values came from when the offering was saved:
    // "request" (typed by the admin), "curriculum_hours" (the database collection),
    // or "course" (the course document, older data). A proof that nothing is made up.
    hoursSource: {
      lecture: String,
      tutorial: String,
      lab: String
    },
    // References to documents in the "instructors" collection.
    instructors: [{ type: Schema.Types.ObjectId, ref: 'Instructor' }],
    // Which major / semester groups may take this offering.
    eligibleGroups: [
      new Schema(
        {
          major: { type: String, enum: MAJORS, required: true },
          semester: { type: Number, min: 1, max: 10, required: true }
        },
        { _id: false }
      )
    ],
    status: { type: String, enum: STATUSES, default: 'draft' },
    publishedAt: Date,
    slots: [slotSchema]
  },
  { timestamps: true }
);

// One offering per course per term.
offeringSchema.index({ course: 1, academicYear: 1, term: 1 }, { unique: true });

export const CourseOffering = mongoose.model('CourseOffering', offeringSchema);
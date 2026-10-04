import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const TERMS = ['Winter', 'Spring', 'Summer'];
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
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ }, // "2026/2027"
    term: { type: String, enum: TERMS, required: true },
    instructors: [{ type: Schema.Types.ObjectId, ref: 'User' }],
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
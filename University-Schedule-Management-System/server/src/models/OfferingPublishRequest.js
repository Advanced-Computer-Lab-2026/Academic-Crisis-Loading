import mongoose from 'mongoose';

const { Schema } = mongoose;

// "Please publish this course's offering for this term" - raised by an Advisor / Coordinator from the
// advising schedule builder when a mandatory course cannot be scheduled. One Pending request exists
// per course and term; other students who need the same course are added to `students`.
const offeringPublishRequestSchema = new Schema(
  {
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true },
    courseName: String,
    academicYear: { type: String, required: true }, // "2026/2027"
    term: { type: String, required: true }, // Winter | Spring | Summer | Fall
    status: { type: String, enum: ['Pending', 'Resolved'], default: 'Pending' },
    students: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    requestedByName: String,
    requestedByEmail: String,
    note: String,
    lastRequestedAt: Date,
    resolvedAt: Date
  },
  { timestamps: true }
);

// Only one Pending request per course and term (Resolved ones are kept as history).
offeringPublishRequestSchema.index(
  { course: 1, academicYear: 1, term: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

export const OfferingPublishRequest =
  mongoose.models.OfferingPublishRequest ||
  mongoose.model('OfferingPublishRequest', offeringPublishRequestSchema);
export default OfferingPublishRequest;
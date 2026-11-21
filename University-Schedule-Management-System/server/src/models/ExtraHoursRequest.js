// models/ExtraHoursRequest.js
import mongoose from 'mongoose';
const { Schema } = mongoose;

const schema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: String,
    studentInfo: Schema.Types.Mixed,
    advisorInfo: Schema.Types.Mixed,
    term: new Schema({ academicYear: String, season: String }, { _id: false }),
    courses: [new Schema({ code: String, name: String, kind: { type: String, enum: ['new', 'repeated'] }, hours: Number }, { _id: false })],
    eligibility: Schema.Types.Mixed,
    cost: Schema.Types.Mixed,
    // Keep withdrawal support used by the advisor request workflow.
    decision: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn', 'cancelled'], default: 'pending' },
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    decisionNote: String,
    cancelledAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User' },
    cancellationReason: String,
    approvalCheck: Schema.Types.Mixed,
    settlementHistory: { type: [new Schema({
      courseIndex: { type: Number, min: 0, required: true },
      courseCode: String,
      attemptId: String,
      status: { type: String, enum: ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'], required: true },
      at: { type: Date, required: true },
      note: String,
      settlementOption: { type: String, enum: ['pay-now', 'next-installment', null], default: null }
    }, { _id: false })], default: undefined },
    settlementOption: { type: String, enum: ['wallet', 'next-installment', null], default: null },
    settlementStatus: { type: String, enum: ['not-applicable', 'awaiting-choice', 'paid', 'deferred', 'unpaid', 'refunded', 'cancelled'], default: 'not-applicable' },
    submittedAt: { type: Date, default: Date.now }
  },
  { timestamps: true, collection: 'extrahoursrequests' }
);

export default mongoose.models.ExtraHoursRequest || mongoose.model('ExtraHoursRequest', schema);

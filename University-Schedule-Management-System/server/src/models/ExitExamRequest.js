// models/ExitExamRequest.js
import mongoose from 'mongoose';
const { Schema } = mongoose;

const schema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    course: new Schema({ code: String, name: String, creditHours: Number }, { _id: false }),
    reason: { type: String, required: true },
    placementEvidence: { type: new Schema({
      type: { type: String, enum: ['not-offered', 'no-valid-placement'], required: true },
      explanation: { type: String, required: true },
      checkedAt: { type: Date, required: true },
      terms: [new Schema({ season: String, academicYear: String, termStart: Date, creditHourLimit: Number }, { _id: false })]
    }, { _id: false }), default: null },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    submittedAt: { type: Date, default: Date.now },
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    decisionNote: String
  },
  { timestamps: true, collection: 'exitexamrequests' }
);

export default mongoose.models.ExitExamRequest || mongoose.model('ExitExamRequest', schema);
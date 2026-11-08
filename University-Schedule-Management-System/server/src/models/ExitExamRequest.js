// models/ExitExamRequest.js
import mongoose from 'mongoose';
const { Schema } = mongoose;

const schema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    course: new Schema({ code: String, name: String, creditHours: Number }, { _id: false }),
    reason: { type: String, required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    submittedAt: { type: Date, default: Date.now },
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    decisionNote: String
  },
  { timestamps: true, collection: 'exitexamrequests' }
);

export default mongoose.models.ExitExamRequest || mongoose.model('ExitExamRequest', schema);
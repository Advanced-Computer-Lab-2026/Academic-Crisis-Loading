// models/MandatoryCourseRemovalRequest.js
import mongoose from 'mongoose';
const { Schema } = mongoose;

const schema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    course: new Schema({ code: String, name: String, creditHours: Number }, { _id: false }),
    term: new Schema({ academicYear: String, season: String }, { _id: false }),
    courseStatus: { type: String, enum: ['failed', 'unattended'] },
    reasonType: {
      type: String,
      enum: ['first-makeup', 'second-makeup', 'deferral-157-hours', 'deferral-restricted-courses']
    },
    reason: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    submittedAt: { type: Date, default: Date.now },
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    decisionNote: String
  },
  { timestamps: true, collection: 'mandatorycourseremovalrequests' }
);

export const MandatoryCourseRemovalRequest = mongoose.models.MandatoryCourseRemovalRequest ||
  mongoose.model('MandatoryCourseRemovalRequest', schema);
export default MandatoryCourseRemovalRequest;

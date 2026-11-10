// models/GraduationPlan.js
import mongoose from 'mongoose';
const { Schema } = mongoose;

const course = new Schema({ code: String, name: String, creditHours: Number }, { _id: false });
const planTerm = new Schema(
  { term: { type: Schema.Types.ObjectId, ref: 'Term' }, season: String, academicYear: String, totalCreditHours: Number, courses: [course] },
  { _id: false }
);
const decision = new Schema(
  { decision: { type: String, enum: ['accepted', 'rejected'] }, note: String, decidedBy: Schema.Types.ObjectId, decidedAt: Date, submittedAt: Date },
  { _id: false }
);

const schema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['draft', 'submitted', 'approved', 'rejected'], default: 'draft' },
    submittedAt: { type: Date, default: null },
    terms: [planTerm],
    exitExam: new Schema(
      { request: { type: Schema.Types.ObjectId, ref: 'ExitExamRequest' }, course },
      { _id: false }
    ),
    decidedBy: Schema.Types.ObjectId,
    decidedAt: Date,
    decisionNote: String,
    returnedAt: Date,
    decisionHistory: [decision]
  },
  { timestamps: true, collection: 'graduationplans' }
);

export default mongoose.models.GraduationPlan || mongoose.model('GraduationPlan', schema);

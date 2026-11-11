import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  semester: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  academicStanding: { type: String, required: true }
}, { timestamps: true, collection: 'probation_history' });

export default mongoose.models.ProbationHistory || mongoose.model('ProbationHistory', schema);

import mongoose from 'mongoose';

const resultSchema = new mongoose.Schema({
  courseCode: { type: String, required: true, trim: true, uppercase: true },
  courseName: { type: String, required: true, trim: true },
  grade: { type: String, required: true, trim: true },
  credits: { type: Number, required: true, min: 0 }
}, { _id: false });

const termSchema = new mongoose.Schema({
  term: {
    type: String,
    enum: ['Winter', 'Spring', 'Summer', 'First Makeup', 'Second Makeup'],
    required: true
  },
  results: { type: [resultSchema], default: [] }
}, { _id: false });

const transcriptSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  academicYear: { type: String, required: true, trim: true },
  terms: { type: [termSchema], default: [] }
}, { timestamps: true, collection: 'transcript' });

transcriptSchema.index({ student: 1, academicYear: 1 }, { unique: true });

export const Transcript = mongoose.model('Transcript', transcriptSchema);

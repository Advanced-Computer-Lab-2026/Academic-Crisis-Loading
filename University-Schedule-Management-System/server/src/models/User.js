import mongoose from 'mongoose';

const advisorHistorySchema = new mongoose.Schema(
  {
    previousAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    advisorName: { type: String, required: true },
    advisorEmail: { type: String, required: true },
    assignedAt: { type: Date, required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    // Some existing team database records use fullName instead of name.
    fullName: { type: String },
    studentId: { type: String },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: {
      type: String,
      enum: ['normal-student', 'advising-student', 'advising_student', 'advisor', 'coordinator', 'administrator'],
      default: 'normal-student'
    },
    isActive: { type: Boolean, default: true },
    // Advising membership is separate from the account and its historical actions.
    isAdvisingAdvisor: { type: Boolean, default: false },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    advisorHistory: { type: [advisorHistorySchema], default: [] }
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);

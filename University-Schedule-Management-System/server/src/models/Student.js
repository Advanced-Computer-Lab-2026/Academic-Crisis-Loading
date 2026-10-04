import mongoose from 'mongoose';

const studentProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    workflowStatus: {
      type: String,
      enum: ['pending', 'in-progress', 'completed'],
      default: 'pending'
    },
    advisingReason: { type: String },
    pendingRequestType: { type: String },
    blockingStep: { type: String },
    lastUpdate: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

export const StudentProfile = mongoose.model('StudentProfile', studentProfileSchema);

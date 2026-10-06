import mongoose from 'mongoose';

const studentPreferenceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    preferences: [
      {
        courseCode: { type: String, required: true },
        priority: { type: Number, required: true }
      }
    ],
    updatedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

export const StudentPreference = mongoose.model('StudentPreference', studentPreferenceSchema);

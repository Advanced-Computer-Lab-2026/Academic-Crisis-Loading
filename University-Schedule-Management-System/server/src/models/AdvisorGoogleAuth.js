import mongoose from 'mongoose';

// One record per advisor who connected Google Calendar (used only to create Meet events).
const schema = new mongoose.Schema(
  {
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    refreshToken: { type: String, required: true }
  },
  { timestamps: true }
);

export const AdvisorGoogleAuth =
  mongoose.models.AdvisorGoogleAuth || mongoose.model('AdvisorGoogleAuth', schema);
export default AdvisorGoogleAuth;
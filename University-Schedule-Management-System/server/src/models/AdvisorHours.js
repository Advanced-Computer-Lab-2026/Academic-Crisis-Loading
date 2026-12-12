import mongoose from 'mongoose';

// When an advisor accepts bookings. One document per advisor.
const advisorHoursSchema = new mongoose.Schema(
  {
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    openDays: { type: [Number], default: [0, 2, 3] }, // 0 = Sunday; Friday and Saturday are excluded
    from: { type: String, default: '08:00' },
    to: { type: String, default: '17:00' }
  },
  { timestamps: true }
);

export const AdvisorHours = mongoose.models.AdvisorHours || mongoose.model('AdvisorHours', advisorHoursSchema);
export default AdvisorHours;
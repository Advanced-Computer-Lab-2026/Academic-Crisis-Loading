import mongoose from 'mongoose';

const allocation = new mongoose.Schema({
  requestId: { type: String, required: true },
  courseIndex: { type: Number, required: true, min: 0 },
  code: { type: String, required: true },
  hours: { type: Number, required: true },
  kind: { type: String, enum: ['new', 'repeated'], required: true },
  pricePerHourPiasters: { type: Number, required: true },
  amountPiasters: { type: Number, required: true }
}, { _id: false });

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  studentId: { type: String, required: true },
  studentName: String,
  term: { academicYear: String, season: String },
  // One open payment per student and semester, across all approved requests.
  activeKey: String,
  requestId: { type: String, required: true },
  allocations: { type: [allocation], required: true },
  amountPiasters: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'paid', 'deferred', 'cancelled'], default: 'pending' },
  paymentMethod: { type: String, enum: ['wallet', 'gateway', null], default: null },
  settlementOption: { type: String, enum: ['pay-now', 'next-installment', null], default: null },
  gatewayCheckoutSessionId: String,
  transactionReference: String,
  deferredChargeReference: String,
  settledAt: Date,
  leaseUntil: { type: Date, default: null },
  leaseToken: String
}, { timestamps: true });

schema.index({ activeKey: 1 }, { unique: true, partialFilterExpression: { activeKey: { $type: 'string' } } });

export default mongoose.models.ExtraHoursSemesterPayment || mongoose.model('ExtraHoursSemesterPayment', schema);

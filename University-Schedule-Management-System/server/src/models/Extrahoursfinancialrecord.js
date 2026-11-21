import mongoose from 'mongoose';

const { Schema } = mongoose;

// Statuses come from requirement 95.
export const FINANCE_STATUSES = [
  'Awaiting Payment Choice',
  'Paid',
  'Deferred to Next Installment',
  'Failed',
  'Cancelled',
  'Refunded'
];
export const SETTLEMENT_OPTIONS = ['pay-now', 'next-installment'];
export const PAYMENT_METHODS = ['wallet', 'gateway'];

// Money is stored as integer piasters (same convention as Wallet.js).
const piasters = (min) => ({
  type: Number,
  required: true,
  min,
  validate: { validator: Number.isSafeInteger, message: 'Money must be stored as integer piasters' }
});

const courseLineSchema = new Schema(
  {
    courseCode: { type: String, required: true, trim: true },
    hours: { type: Number, required: true, min: 1 },
    hourType: { type: String, enum: ['repeated', 'new'], required: true }, // EGP 1000 / EGP 800 per hour
    pricePerHourPiasters: piasters(1)
  },
  { _id: false }
);

const statusEntrySchema = new Schema(
  {
    status: { type: String, enum: FINANCE_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true, default: null }
  },
  { _id: false }
);

// Filled when a Coordinator/Administrator refunds a paid charge or cancels a deferred one (req 102).
const reversalSchema = new Schema(
  {
    type: { type: String, enum: ['refund', 'cancel'], required: true },
    reason: { type: String, trim: true, required: true },
    performedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    performedByName: { type: String, trim: true },
    performedByEmail: { type: String, trim: true },
    performedByRole: { type: String, trim: true },
    performedAt: { type: Date, default: Date.now },
    amountPiasters: { type: Number, min: 1 },
    walletTransactionRef: { type: String, default: null }, // the original payment the refund points to
    revokedCourses: { type: [String], default: [] },
    scheduleEntriesRemoved: { type: Number, default: 0 },
    completed: { type: Boolean, default: false } // false = started but a step still needs finishing
  },
  { _id: false }
);

const financialRecordSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    studentId: { type: String, required: true, trim: true, index: true },
    studentName: { type: String, trim: true },
    requestId: { type: String, required: true, trim: true, index: true }, // the extra-hours request
    courseIndex: { type: Number, min: 0, default: null },
    semesterPaymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtraHoursSemesterPayment', default: null, index: true },
    paymentGroupReference: { type: String, trim: true, default: null },
    legacyAdopted: { type: Boolean, default: false },
    gatewayCheckoutSessionId: { type: String, trim: true, default: null },
    amountPiasters: piasters(1),
    settlementOption: { type: String, enum: [...SETTLEMENT_OPTIONS, null], default: null },
    paymentMethod: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
    transactionReference: { type: String, trim: true, default: null },
    deferredChargeReference: { type: String, trim: true, default: null },
    date: { type: Date, required: true, default: Date.now }, // payment / confirmation date
    status: { type: String, enum: FINANCE_STATUSES, required: true, default: 'Awaiting Payment Choice', index: true },
    // Set by whichever feature cancels an approved extra-hours request (see markRequestCancelled).
    requestCancelledAt: { type: Date, default: null },
    // Set when a deferred charge has actually been collected with the installment.
    deferredChargePaidAt: { type: Date, default: null },
    reversal: { type: reversalSchema, default: null },
    courses: { type: [courseLineSchema], default: [] },
    statusHistory: { type: [statusEntrySchema], default: [] }
  },
  { timestamps: true }
);

// Unique only when the reference is a real string (null is allowed many times).
financialRecordSchema.index(
  { transactionReference: 1 },
  { unique: true, partialFilterExpression: { transactionReference: { $type: 'string' } } }
);
financialRecordSchema.index(
  { deferredChargeReference: 1 },
  { unique: true, partialFilterExpression: { deferredChargeReference: { $type: 'string' } } }
);
financialRecordSchema.index(
  { requestId: 1, courseIndex: 1 },
  { unique: true, partialFilterExpression: { courseIndex: { $type: 'number' } } }
);

financialRecordSchema.pre('validate', function (next) {
  if (this.status === 'Paid' && !this.transactionReference) {
    this.invalidate('transactionReference', 'A paid record needs a transaction reference');
  }
  if (this.status === 'Deferred to Next Installment' && !this.deferredChargeReference) {
    this.invalidate('deferredChargeReference', 'A deferred record needs a deferred-charge reference');
  }
  next();
});

export const ExtraHoursFinancialRecord =
  mongoose.models.ExtraHoursFinancialRecord ||
  mongoose.model('ExtraHoursFinancialRecord', financialRecordSchema);
export default ExtraHoursFinancialRecord;

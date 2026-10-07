import mongoose from 'mongoose';

// Store integer piasters so currency values do not accumulate rounding errors.
function moneyField(minimum) {
  return {
    type: Number,
    required: true,
    min: minimum,
    max: Number.MAX_SAFE_INTEGER,
    validate: { validator: Number.isSafeInteger, message: 'Money must be stored as integer piasters' }
  };
}

const transactionSchema = new mongoose.Schema({
  type: { type: String, enum: ['refund', 'payment'], required: true },
  amountPiasters: moneyField(1),
  date: { type: Date, required: true },
  relatedRequest: { type: String, trim: true, default: null },
  relatedPayment: { type: String, trim: true, default: null },
  resultingBalancePiasters: moneyField(0)
});

transactionSchema.pre('validate', function (next) {
  if (!this.relatedRequest && !this.relatedPayment) {
    this.invalidate('relatedRequest', 'A transaction must identify a related request or payment');
  }
  next();
});

const walletSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    balancePiasters: { ...moneyField(0), default: 0 },
    transactions: { type: [transactionSchema], default: [] }
  },
  { timestamps: true }
);

export const Wallet = mongoose.model('Wallet', walletSchema);

import Joi from 'joi';
import { User } from '../models/User.js';
import { Wallet } from '../models/Wallet.js';

const querySchema = Joi.object({
  studentEmail: Joi.string().trim().lowercase().email()
    .pattern(/^[^@]+@student\.guc\.edu\.eg$/),
  studentId: Joi.string().trim().lowercase().hex().length(24)
}).oxor('studentEmail', 'studentId');

export async function getWallet(req, res, next) {
  try {
    const { value, error } = querySchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    let student = req.user;
    if (req.walletTestMode) {
      if (!value.studentEmail && !value.studentId) {
        return res.status(400).json({ message: 'studentEmail or studentId is required in local wallet test mode' });
      }
      student = await User.findOne({
        ...(value.studentId ? { _id: value.studentId } : { email: value.studentEmail }),
        role: { $in: ['advising-student', 'advising_student'] }
      });
      if (!student) return res.status(404).json({ message: 'Advising student not found' });
    } else if ((value.studentEmail && value.studentEmail !== student.email)
      || (value.studentId && value.studentId !== student._id.toString())) {
      return res.status(403).json({ message: 'You may only view your own wallet' });
    }

    // The balance and its ledger are read from the same document.
    const wallet = await Wallet.findOne({ student: student._id });
    const transactions = [...(wallet?.transactions || [])].reverse()
      .sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json({ wallet: {
      student: { id: student._id.toString(), name: student.name || student.fullName, email: student.email },
      currency: 'EGP',
      balance: (wallet?.balancePiasters || 0) / 100,
      transactions: transactions.map(transaction => ({
        id: transaction._id.toString(),
        type: transaction.type,
        direction: transaction.type === 'refund' ? 'credit' : 'debit',
        amount: transaction.amountPiasters / 100,
        date: transaction.date,
        relatedRequest: transaction.relatedRequest || null,
        relatedPayment: transaction.relatedPayment || null,
        resultingBalance: transaction.resultingBalancePiasters / 100
      }))
    } });
  } catch (err) {
    next(err);
  }
}

// Usage (from /server):  node scripts/seedExtraHoursFinance.js
// Inserts sample extra-hours financial records for your existing advising students so
// requirements 98-101 and 127 can be tested before the payment features (90-94) are merged.
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { ExtraHoursFinancialRecord } from '../src/models/ExtraHoursFinancialRecord.js';

const SEED_TAG = 'EHR-SEED-';
// Unique per run: a refund is remembered in the wallet by its payment reference, so re-seeding with the
// same references would make a second refund test skip the wallet credit.
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const line = (courseCode, hours, hourType) => ({
  courseCode, hours, hourType, pricePerHourPiasters: hourType === 'repeated' ? 100000 : 80000
});
const total = (courses) => courses.reduce((s, c) => s + c.hours * c.pricePerHourPiasters, 0);
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

async function main() {
  await connectDB();
  const students = await User.find({ role: { $in: ['advising_student', 'advising-student'] }, studentId: { $exists: true } })
    .limit(5).lean();
  if (!students.length) throw new Error('No advising students found in the users collection');

  await ExtraHoursFinancialRecord.deleteMany({ requestId: new RegExp(`^${SEED_TAG}`) });

  const templates = [
    { status: 'Paid', settlementOption: 'pay-now', paymentMethod: 'wallet', cancelled: true, courses: [line('CSEN 301', 3, 'repeated')] },
    { status: 'Paid', settlementOption: 'pay-now', paymentMethod: 'gateway', cancelled: true, courses: [line('MATH 301', 2, 'new'), line('PHYS 202', 1, 'repeated')] },
    { status: 'Deferred to Next Installment', settlementOption: 'next-installment', cancelled: true, courses: [line('CSEN 403', 3, 'new')] },
    { status: 'Awaiting Payment Choice', settlementOption: null, courses: [line('CSEN 501', 2, 'new')] },
    { status: 'Failed', settlementOption: 'pay-now', paymentMethod: 'gateway', courses: [line('ELCT 301', 3, 'repeated')] },
    { status: 'Cancelled', settlementOption: 'next-installment', courses: [line('DMET 501', 1, 'new')] },
    { status: 'Refunded', settlementOption: 'pay-now', paymentMethod: 'wallet', courses: [line('CSEN 602', 2, 'repeated')] },
    { status: 'Deferred to Next Installment', settlementOption: 'next-installment', courses: [line('CSEN 503', 3, 'repeated')] }
  ];

  const docs = templates.map((t, i) => {
    const s = students[i % students.length];
    const n = String(i + 1).padStart(3, '0');
    return {
      student: s._id,
      studentId: s.studentId,
      studentName: s.fullName || s.name,
      requestId: `${SEED_TAG}${n}`,
      amountPiasters: total(t.courses),
      settlementOption: t.settlementOption,
      paymentMethod: t.paymentMethod || null,
      transactionReference: ['Paid', 'Refunded', 'Failed'].includes(t.status) ? `TXN-SEED-${n}-${RUN}` : null,
      deferredChargeReference: t.settlementOption === 'next-installment' && t.status !== 'Awaiting Payment Choice' ? `DEF-SEED-${n}-${RUN}` : null,
      date: daysAgo(i * 4),
      requestCancelledAt: t.cancelled ? daysAgo(Math.max(i * 4 - 1, 0)) : null, // eligible for requirement 102
      status: t.status,
      courses: t.courses,
      statusHistory: [{ status: 'Awaiting Payment Choice', at: daysAgo(i * 4 + 1), note: 'Approved by Coordinator' }, { status: t.status, at: daysAgo(i * 4), note: null }]
    };
  });
  await ExtraHoursFinancialRecord.insertMany(docs);
  console.log(`Seeded ${docs.length} financial records for ${students.length} students.`);
  console.log('EHR-SEED-001, 002 (paid) and 003 (deferred) have cancelled requests, so they can be refunded / cancelled.');
  await mongoose.disconnect();
}

main().catch(async (e) => { console.error(e.message); await mongoose.disconnect(); process.exitCode = 1; });

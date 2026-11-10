// Builds extra-hours FINANCIAL RECORDS from the real extra-hours requests (collection `extrahoursrequests`).
//
//   node scripts/syncExtraHoursFinance.js                 -> DRY RUN: shows what would happen, writes nothing
//   node scripts/syncExtraHoursFinance.js --apply         -> writes the records
//   node scripts/syncExtraHoursFinance.js --apply --remove-seed   -> also deletes the fake EHR-SEED-* records
//
// Safe to run again: records already refunded/cancelled by staff are left untouched.
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { ExtraHoursFinancialRecord } from '../src/models/ExtraHoursFinancialRecord.js';
import { planSync } from '../src/utils/requestMapping.js';

const apply = process.argv.includes('--apply');

async function main() {
  await connectDB();
  const db = mongoose.connection.db;
  console.log(`\nMode: ${apply ? 'APPLY (writing to ' + mongoose.connection.name + ')' : 'DRY RUN (nothing is written)'}\n`);

  const requests = await db.collection('extrahoursrequests').find({}).toArray();
  const existing = new Map((await ExtraHoursFinancialRecord.find({}).lean()).map((r) => [r.requestId, r]));

  // Use the real wallet payment reference when the student paid from their wallet.
  const wallets = new Map((await db.collection('wallets').find({}).toArray()).map((w) => [String(w.student), w]));
  let fromLedger = 0;
  const paymentRefFor = (request) => {
    const tx = (wallets.get(String(request.student))?.transactions || []).find(
      (t) => t.type === 'payment' && String(t.relatedRequest) === String(request._id)
    );
    if (!tx) return null;
    fromLedger += 1;
    return tx.relatedPayment || String(tx._id);
  };

  const plan = planSync(requests, existing, paymentRefFor);
  console.log(`Requests found: ${requests.length}`);
  console.log(`  to create: ${plan.creates.length}`);
  console.log(`  to update: ${plan.updates.length}`);
  console.log(`  to mark as cancelled-request (now refundable): ${plan.flags.length}`);
  console.log(`  skipped:   ${plan.skipped.length}`);
  console.log(`  payment references taken from the wallet ledger: ${fromLedger}`);
  for (const s of plan.skipped) console.log(`    - skipped ${s.requestId}: ${s.reason}`);

  if (!apply) {
    console.log('\nDry run only. Run again with --apply to write these records.');
    await mongoose.disconnect();
    return;
  }

  if (plan.creates.length) await ExtraHoursFinancialRecord.insertMany(plan.creates);
  for (const u of plan.updates) {
    const { requestId, student, ...fields } = u.record;
    await ExtraHoursFinancialRecord.updateOne({ _id: u._id, reversal: null }, { $set: fields });
  }
  for (const f of plan.flags) {
    await ExtraHoursFinancialRecord.updateOne({ _id: f._id, reversal: null, requestCancelledAt: null }, { $set: { requestCancelledAt: f.requestCancelledAt } });
  }
  if (process.argv.includes('--remove-seed')) {
    const removed = await ExtraHoursFinancialRecord.deleteMany({ requestId: /^EHR-SEED-/ });
    console.log(`Removed ${removed.deletedCount} fake seed records.`);
  }
  console.log(`\nDone: ${plan.creates.length} created, ${plan.updates.length} updated, ${plan.flags.length} marked as cancelled-request.`);
  await mongoose.disconnect();
}

main().catch(async (e) => { console.error(e.message); await mongoose.disconnect(); process.exitCode = 1; });
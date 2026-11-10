// Adds TEST financial records for the cases the real requests do not cover (see src/utils/financeScenarios.js).
//   node scripts/seedFinanceScenarios.js            -> DRY RUN (writes nothing)
//   node scripts/seedFinanceScenarios.js --apply    -> writes them (replacing earlier TEST-EHR-* records)
//   node scripts/seedFinanceScenarios.js --remove   -> deletes all TEST-EHR-* records
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { ExtraHoursFinancialRecord } from '../src/models/ExtraHoursFinancialRecord.js';
import { buildScenarioRecords, SCENARIOS, SCENARIO_PREFIX } from '../src/utils/financeScenarios.js';

const apply = process.argv.includes('--apply');
const remove = process.argv.includes('--remove');

async function main() {
  await connectDB();
  const prefix = new RegExp(`^${SCENARIO_PREFIX}`);
  console.log(`\nDatabase: ${mongoose.connection.name}`);

  if (remove) {
    const r = await ExtraHoursFinancialRecord.deleteMany({ requestId: prefix });
    console.log(`Removed ${r.deletedCount} test records.`);
    return;
  }

  const users = await User.find({ studentId: { $in: [...new Set(SCENARIOS.map((s) => s.studentId))] } }).lean();
  const run = Date.now().toString(36).slice(-4).toUpperCase(); // unique references per run
  const { records, missing } = buildScenarioRecords(new Map(users.map((u) => [u.studentId, u])), run);

  console.log(apply ? 'Mode: APPLY\n' : 'Mode: DRY RUN (nothing is written)\n');
  for (const r of records) console.log(`  ${r.requestId}  ${r.studentId}  ${r.status.padEnd(30)} EGP ${(r.amountPiasters / 100).toFixed(2).padStart(8)}  ${SCENARIOS.find((s) => `${SCENARIO_PREFIX}${String(s.n).padStart(3, '0')}` === r.requestId).note}`);
  for (const m of missing) console.log(`  SKIPPED scenario ${m.n}: no student with ID ${m.studentId} in this database`);

  if (apply) {
    await ExtraHoursFinancialRecord.deleteMany({ requestId: prefix });
    await ExtraHoursFinancialRecord.insertMany(records);
    console.log(`\nWrote ${records.length} test records. Remove them any time with: node scripts/seedFinanceScenarios.js --remove`);
  } else {
    console.log('\nDry run only. Run again with --apply to write them.');
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
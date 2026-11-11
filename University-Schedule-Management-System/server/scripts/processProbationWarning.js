import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import { inspectSavedProbationWarning, processFinalizedProbationStanding } from '../src/services/probationWarningService.js';
import { semesterNumber } from '../src/utils/probationEligibility.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

async function main() {
  const { values } = parseArgs({ options: {
    'student-id': { type: 'string' },
    'finalized-semester': { type: 'string' },
    send: { type: 'boolean', default: false }
  } });
  const id = values['student-id'];
  const finalizedSemester = semesterNumber(values['finalized-semester']);
  if (!/^[a-f\d]{24}$/i.test(id || '') || !finalizedSemester) {
    throw new Error('Usage: npm run probation:process -- --student-id <MongoDB user ID> --finalized-semester <completed semester number> [--send]');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required in server/.env.');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false });
  const result = values.send
    ? await processFinalizedProbationStanding(id, { finalizedSemester })
    : await inspectSavedProbationWarning(await User.findById(id).lean(), finalizedSemester);
  console.log(JSON.stringify({ dryRun: !values.send, ...result }));
  if (['failed', 'uncertain', 'reconciliation-required', 'invalid-email'].includes(result.status)) process.exitCode = 1;
}

main().catch(error => {
  console.error(String(error.message).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/g, '[MongoDB URI]'));
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());

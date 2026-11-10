// TESTING HELPER for requirement 102. Marks one request's financial record(s) as "request cancelled",
// which is what makes them eligible for a refund / charge cancellation.
//   node scripts/markFinanceRequestCancelled.js <requestId>
// In the real product, the feature that cancels an approved request should call markRequestCancelled().
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { markRequestCancelled } from '../src/services/reversalService.js';

const requestId = process.argv[2];
if (!requestId) { console.error('Usage: node scripts/markFinanceRequestCancelled.js <requestId>'); process.exit(1); }

await connectDB();
const result = await markRequestCancelled(requestId);
console.log(`Marked ${result.modifiedCount} financial record(s) of request ${requestId} as cancelled (matched ${result.matchedCount}).`);
await mongoose.disconnect();
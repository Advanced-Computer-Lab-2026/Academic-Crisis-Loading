// Read-only: for each collection, the field names in use and the distinct values of status-like fields.
//   node scripts/sprint2/inspectShapes.mjs
import 'dotenv/config';
import mongoose from 'mongoose';

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const STATUSY = /status|phase|role|type|decision|season|term$|standing|outcome|method|option|kind|action/i;
for (const { name } of (await db.listCollections().toArray()).sort((a, b) => a.name.localeCompare(b.name))) {
  const docs = await db.collection(name).find({}).limit(400).toArray();
  if (!docs.length) { console.log(`\n## ${name} (empty)`); continue; }
  const keys = new Set();
  docs.forEach(d => Object.keys(d).forEach(k => keys.add(k)));
  console.log(`\n## ${name} (${await db.collection(name).countDocuments()})`);
  console.log('fields:', [...keys].join(', '));
  for (const k of keys) {
    if (!STATUSY.test(k)) continue;
    const values = [...new Set(docs.map(d => d[k]).filter(v => v !== undefined && v !== null && typeof v !== 'object'))];
    if (values.length && values.length <= 14) console.log(`  ${k}: ${values.join(' | ')}`);
  }
}
await mongoose.disconnect();

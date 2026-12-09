// Copies the exam timetable collection from the server/.env database into every other project database on the cluster.
// Usage (from server/): node scripts/syncExamSchedules.js [--apply]   (without --apply it only reports)
// Only databases that are copies of this project (they have 'terms' and 'users') are written to.
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });
const apply = process.argv.includes('--apply');
await mongoose.connect(process.env.MONGODB_URI);
const client = mongoose.connection.client;
const source = mongoose.connection.db;
const docs = await source.collection('examschedules').find().toArray();
const indexes = (await source.collection('examschedules').indexes()).filter((i) => i.name !== '_id_');
const { databases } = await client.db().admin().listDatabases({ nameOnly: true });
let total = 0;
const plan = [];
for (const { name } of databases) {
  const cols = (await client.db(name).listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  total += cols.length;
  if (['admin', 'local', 'config'].includes(name) || name === source.databaseName) continue;
  const isProject = cols.includes('terms') && cols.includes('users');
  plan.push({ name, isProject, has: cols.includes('examschedules') });
}
const targets = plan.filter((p) => p.isProject);
const newCollections = targets.filter((p) => !p.has).length;
console.log(`source db: ${source.databaseName} (${docs.length} exam timetable(s): ${docs.map((d) => `${d.name}/${d.status}`).join(', ')})`);
console.log(`cluster collections now: ${total} of 500; new collections needed: ${newCollections}`);
console.log(`project copies (${targets.length}): ${targets.map((p) => p.name + (p.has ? ' [has it]' : '')).join(', ')}`);
console.log(`skipped (not a copy of this project): ${plan.filter((p) => !p.isProject).map((p) => p.name).join(', ') || 'none'}`);
if (apply) {
  if (total + newCollections > 500) throw Error('Not enough room under the 500-collection limit.');
  for (const t of targets) {
    const col = client.db(t.name).collection('examschedules');
    for (const doc of docs) await col.replaceOne({ _id: doc._id }, doc, { upsert: true });
    for (const i of indexes) await col.createIndex(i.key, { name: i.name, ...(i.unique ? { unique: true } : {}) });
    console.log(`copied to ${t.name}: ${await col.countDocuments()} document(s)`);
  }
}
await mongoose.disconnect();

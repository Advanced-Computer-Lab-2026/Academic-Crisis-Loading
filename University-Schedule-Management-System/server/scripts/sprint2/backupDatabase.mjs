// Saves every collection of the database to server/backups/<timestamp>/<collection>.json (Extended JSON,
// so ObjectIds and dates restore exactly). Read-only: it never changes the database.
//   node scripts/sprint2/backupDatabase.mjs
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = path.resolve('backups', stamp);

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
fs.mkdirSync(dir, { recursive: true });
const collections = (await db.listCollections().toArray()).map(c => c.name).sort();
let total = 0;
for (const name of collections) {
  const docs = await db.collection(name).find({}).toArray();
  fs.writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, { relaxed: false }));
  total += docs.length;
  console.log(`${name.padEnd(34)} ${String(docs.length).padStart(6)}`);
}
console.log(`\n${collections.length} collections, ${total} documents -> ${dir}`);
console.log(`database: ${db.databaseName}`);
await mongoose.disconnect();

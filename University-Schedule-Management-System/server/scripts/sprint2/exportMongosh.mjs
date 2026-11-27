// Writes the whole database as ONE mongosh script that recreates it in another (empty) database:
// every collection, every document (ObjectIds and dates exact, via EJSON) and every index.
// Read-only on the source database.
//   node scripts/sprint2/exportMongosh.mjs            -> scripts/sprint2/fullDatabase.mongosh.js
// Then, against the target database:
//   mongosh "mongodb+srv://<user>:<password>@<cluster>/<newDatabase>" scripts/sprint2/fullDatabase.mongosh.js
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const OUT = path.resolve('scripts', 'sprint2', 'fullDatabase.mongosh.js');
// One-time password-reset codes are never exported.
const STRIP = { users: ['resetOtp', 'resetOtpExpires'] };

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const names = (await db.listCollections({ type: 'collection' }).toArray()).map(c => c.name).filter(n => !n.startsWith('system.')).sort();

const lines = [];
lines.push(`// Full copy of the "${db.databaseName}" database (GUC Scheduling System), generated ${new Date().toISOString()}.`);
lines.push('// Run against an EMPTY target database:');
lines.push('//   mongosh "mongodb+srv://<user>:<password>@<cluster>/<newDatabase>" fullDatabase.mongosh.js');
lines.push('// Set ALLOW_NON_EMPTY = true only to add into a database that already has data (existing collections are dropped first).');
lines.push('const ALLOW_NON_EMPTY = false;');
lines.push('');
lines.push('const COLLECTIONS = ' + JSON.stringify(names) + ';');
lines.push('const nonEmpty = COLLECTIONS.filter(name => db.getCollection(name).countDocuments({}) > 0);');
lines.push('if (nonEmpty.length && !ALLOW_NON_EMPTY) {');
lines.push('  throw new Error(`Database "${db.getName()}" already has data in: ${nonEmpty.join(", ")}. Use an empty database, or set ALLOW_NON_EMPTY = true to replace those collections.`);');
lines.push('}');
lines.push('let total = 0;');
lines.push('function load(name, ejson, indexes) {');
lines.push('  const coll = db.getCollection(name);');
lines.push('  if (ALLOW_NON_EMPTY) coll.drop();');
lines.push('  const docs = EJSON.parse(ejson, { relaxed: false });');
lines.push('  if (docs.length) coll.insertMany(docs, { ordered: true });');
lines.push('  else db.createCollection(name);');
lines.push('  for (const { key, options } of indexes) coll.createIndex(key, options);');
lines.push('  total += docs.length;');
lines.push('  print(`${name.padEnd(34)} ${String(docs.length).padStart(6)} documents, ${indexes.length} index(es)`);');
lines.push('}');
lines.push('');

let count = 0;
for (const name of names) {
  const docs = await db.collection(name).find({}).toArray();
  for (const field of STRIP[name] || []) for (const d of docs) delete d[field];
  const indexes = (await db.collection(name).indexes()).filter(i => i.name !== '_id_').map(({ key, v, ns, ...options }) => ({ key, options }));
  // The EJSON text is embedded as a JSON string literal, so no character in the data can break the script.
  lines.push(`load(${JSON.stringify(name)}, ${JSON.stringify(EJSON.stringify(docs, { relaxed: false }))}, ${JSON.stringify(indexes)});`);
  count += docs.length;
  console.log(`${name.padEnd(34)} ${String(docs.length).padStart(6)}`);
}
lines.push('');
lines.push(`print(\`\\nDone: \${COLLECTIONS.length} collections, \${total} documents in "\${db.getName()}".\`);`);

fs.writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`\n${names.length} collections, ${count} documents -> ${OUT} (${(fs.statSync(OUT).size / 1024 / 1024).toFixed(2)} MB)`);
await mongoose.disconnect();

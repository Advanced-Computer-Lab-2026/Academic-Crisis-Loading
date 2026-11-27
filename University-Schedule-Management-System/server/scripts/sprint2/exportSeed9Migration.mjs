// Writes ONE mongosh script that replays, on another database with the same base data, exactly the
// database changes made by seed9 / seed9b (advising schedules for Winter 2026/27), using the final values.
// Source of truth: backups/sprint2-manifest.json (which documents and fields were changed) + the current
// database (their values now). Read-only on the database.
//   node scripts/sprint2/exportSeed9Migration.mjs   -> scripts/sprint2/seed9Migration.mongosh.js
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const OUT = path.resolve('scripts', 'sprint2', 'seed9Migration.mongosh.js');
const SINCE = new Date('2026-11-27T12:47:56Z'); // the backup taken just before seed9
const manifest = EJSON.parse(fs.readFileSync(path.resolve('backups', 'sprint2-manifest.json'), 'utf8'), { relaxed: false })
  .filter(e => e.at >= SINCE && e._id);

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;

// One operation per document (several manifest entries can touch the same document).
const docs = new Map();
for (const e of manifest) {
  const key = `${e.collection}:${e._id}`;
  const d = docs.get(key) || { collection: e.collection, _id: e._id, op: null, fields: new Set(), notes: [] };
  if (e.op === 'insert') d.op = 'insert';
  else if (e.op === 'delete') d.op = d.op === 'insert' ? 'none' : 'delete';
  else if (e.op === 'set' && d.op !== 'insert') { d.op = d.op || 'set'; [...Object.keys(e.before || {}), ...(e.missing || [])].forEach(f => d.fields.add(f)); d.fields.add('updatedAt'); }
  d.notes.push(e.note);
  docs.set(key, d);
}

const ops = [];
for (const d of docs.values()) {
  if (d.op === 'none') continue;
  const current = await db.collection(d.collection).findOne({ _id: d._id });
  if (d.op === 'insert') {
    if (!current) throw new Error(`${d.collection} ${d._id} was inserted but no longer exists`);
    ops.push({ kind: 'upsert', collection: d.collection, _id: d._id, doc: current, note: d.notes[0] });
  } else if (d.op === 'delete') {
    if (current) throw new Error(`${d.collection} ${d._id} was deleted but exists again`);
    ops.push({ kind: 'delete', collection: d.collection, _id: d._id, note: d.notes[0] });
  } else {
    const $set = {};
    for (const f of d.fields) $set[f] = f.split('.').reduce((o, k) => o?.[k], current) ?? null;
    ops.push({ kind: 'set', collection: d.collection, _id: d._id, $set, note: [...new Set(d.notes)].join(' | ') });
  }
}
const order = { upsert: 0, set: 1, delete: 2 };
ops.sort((a, b) => order[a.kind] - order[b.kind] || a.collection.localeCompare(b.collection));

const counts = ops.reduce((m, o) => ({ ...m, [`${o.kind} ${o.collection}`]: (m[`${o.kind} ${o.collection}`] || 0) + 1 }), {});
const L = [];
L.push(`// Replays the seed9 / seed9b database changes (advising schedules, Winter 2026/27) with their final values.`);
L.push(`// Generated ${new Date().toISOString()} from database "${db.databaseName}". ${ops.length} documents:`);
for (const [k, n] of Object.entries(counts)) L.push(`//   ${k}: ${n}`);
L.push('// The target must contain the same base data (same _ids) as the source had before the changes.');
L.push('// Safe to run more than once. Run:');
L.push('//   mongosh "mongodb+srv://<user>:<password>@<cluster>/<database>" seed9Migration.mongosh.js');
L.push('');
L.push(`const OPS = EJSON.parse(${JSON.stringify(EJSON.stringify(ops, { relaxed: false }))}, { relaxed: false });`);
L.push('');
L.push('// 1. Every document to update must exist, otherwise nothing is changed.');
L.push("const missing = OPS.filter(o => o.kind === 'set' && !db.getCollection(o.collection).findOne({ _id: o._id }, { _id: 1 }));");
L.push('if (missing.length) throw new Error(`Nothing changed: ${missing.length} document(s) to update are missing in "${db.getName()}":\\n` + missing.map(o => `  ${o.collection} ${o._id}  (${o.note})`).join("\\n"));');
L.push('');
L.push('// 2. Apply: inserts (as upserts), field updates, deletions.');
L.push('const done = {};');
L.push('for (const o of OPS) {');
L.push('  const c = db.getCollection(o.collection);');
L.push("  if (o.kind === 'upsert') c.replaceOne({ _id: o._id }, o.doc, { upsert: true });");
L.push("  else if (o.kind === 'set') c.updateOne({ _id: o._id }, { $set: o.$set });");
L.push('  else c.deleteOne({ _id: o._id });');
L.push('  done[`${o.kind} ${o.collection}`] = (done[`${o.kind} ${o.collection}`] || 0) + 1;');
L.push('}');
L.push('for (const [k, n] of Object.entries(done)) print(`${k.padEnd(34)} ${n}`);');
L.push('');
L.push('// 3. Check: every document now matches the source exactly.');
L.push('let mismatches = 0;');
L.push('for (const o of OPS) {');
L.push('  const now = db.getCollection(o.collection).findOne({ _id: o._id });');
L.push("  const want = o.kind === 'upsert' ? o.doc : o.kind === 'delete' ? null : o.$set;");
L.push("  const got = o.kind === 'set' && now ? Object.fromEntries(Object.keys(o.$set).map(k => [k, now[k] ?? null])) : now;");
L.push('  if (EJSON.stringify(got, { relaxed: false }) !== EJSON.stringify(want, { relaxed: false })) { mismatches += 1; print(`MISMATCH ${o.collection} ${o._id}`); }');
L.push('}');
L.push('print(mismatches ? `\\n${mismatches} document(s) differ from the source.` : `\\nDone: ${OPS.length} documents identical to the source.`);');

fs.writeFileSync(OUT, L.join('\n') + '\n');
console.log(counts);
console.log(`${ops.length} documents -> ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
await mongoose.disconnect();

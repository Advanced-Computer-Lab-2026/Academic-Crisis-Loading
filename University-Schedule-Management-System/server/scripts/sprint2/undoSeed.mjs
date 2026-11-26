// Reverses every change listed in backups/sprint2-manifest.json, newest first, then empties the manifest.
//   node scripts/sprint2/undoSeed.mjs
import fs from 'fs';
import mongoose from 'mongoose';
import { connect, MANIFEST } from './lib.mjs';

const { EJSON } = mongoose.mongo.BSON;
if (!fs.existsSync(MANIFEST)) { console.log('Nothing to undo.'); process.exit(0); }
const entries = EJSON.parse(fs.readFileSync(MANIFEST, 'utf8'), { relaxed: false });
const db = await connect();
for (const e of entries.reverse()) {
  if (e.op === 'insert') await db.collection(e.collection).deleteOne({ _id: e._id });
  else if (e.op === 'delete') await db.collection(e.collection).insertOne(e.before);
  else if (e.op === 'set') {
    const $set = { ...e.before }, $unset = Object.fromEntries((e.missing || []).map(k => [k, '']));
    await db.collection(e.collection).updateOne({ _id: e._id }, { ...(Object.keys($set).length && { $set }), ...(Object.keys($unset).length && { $unset }) });
  } else continue;
  console.log(`undid ${e.op} ${e.collection} ${e._id}  ${e.note || ''}`);
}
fs.renameSync(MANIFEST, MANIFEST.replace('.json', `.undone-${Date.now()}.json`));
await mongoose.disconnect();

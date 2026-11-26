// Shared helpers for the Sprint 2 evaluation seed. Every change is appended to a manifest
// (server/backups/sprint2-manifest.json) holding the document as it was before, so undoSeed.mjs
// can reverse exactly what was changed. Account names, emails, passwords, types and roles are never touched.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
export const MANIFEST = path.resolve('backups', 'sprint2-manifest.json');
const PROTECTED = ['name', 'fullName', 'email', 'password', 'role', 'studentType', 'type', 'studentId'];

export async function connect() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  return mongoose.connection.db;
}

function readManifest() {
  return fs.existsSync(MANIFEST) ? EJSON.parse(fs.readFileSync(MANIFEST, 'utf8'), { relaxed: false }) : [];
}
function append(entry) {
  const all = readManifest();
  all.push({ ...entry, at: new Date() });
  fs.mkdirSync(path.dirname(MANIFEST), { recursive: true });
  fs.writeFileSync(MANIFEST, EJSON.stringify(all, null, 1, { relaxed: false }));
}

// $set on one document; records the previous values of the touched fields.
export async function setFields(db, collection, filter, fields, note) {
  if (collection === 'users' && Object.keys(fields).some(k => PROTECTED.includes(k.split('.')[0]))) {
    throw new Error(`Refusing to change a protected account field: ${Object.keys(fields).join(', ')}`);
  }
  const doc = await db.collection(collection).findOne(filter);
  if (!doc) throw new Error(`${collection}: no document for ${JSON.stringify(filter)}`);
  const before = {}, missing = [];
  for (const key of Object.keys(fields)) { const v = key.split('.').reduce((o, k) => o?.[k], doc); if (v === undefined) missing.push(key); else before[key] = v; }
  await db.collection(collection).updateOne({ _id: doc._id }, { $set: { ...fields, updatedAt: new Date() } });
  append({ op: 'set', collection, _id: doc._id, before, missing, note });
  console.log(`  set    ${collection} ${doc._id}  ${note}`);
  return doc;
}

export async function insert(db, collection, doc, note) {
  const now = new Date();
  const full = { _id: new mongoose.Types.ObjectId(), createdAt: now, updatedAt: now, ...doc };
  await db.collection(collection).insertOne(full);
  append({ op: 'insert', collection, _id: full._id, note });
  console.log(`  insert ${collection} ${full._id}  ${note}`);
  return full;
}

export async function remove(db, collection, filter, note) {
  const doc = await db.collection(collection).findOne(filter);
  if (!doc) return null;
  await db.collection(collection).deleteOne({ _id: doc._id });
  append({ op: 'delete', collection, _id: doc._id, before: doc, note });
  console.log(`  delete ${collection} ${doc._id}  ${note}`);
  return doc;
}

export const student = (db, studentId) => db.collection('users').findOne({ studentId });
export const done = (key) => readManifest().some(e => e.step === key);
export const markDone = (key) => append({ op: 'step', step: key });

// Records documents an app service created (workflow log, notifications, ...) since `since`, so undo removes them too.
export async function trackInserts(db, since, collections, note) {
  for (const collection of collections) {
    for (const doc of await db.collection(collection).find({ createdAt: { $gte: since } }).toArray()) {
      append({ op: 'insert', collection, _id: doc._id, note: `${note} (${collection} written by the app)` });
    }
  }
}
// Snapshot of the workflow fields the app mirrors onto a user, taken before an app call changes them.
export async function snapshotWorkflow(db, userId, note) {
  const u = await db.collection('users').findOne({ _id: userId });
  const before = {}, missing = [];
  for (const k of ['workflowStatus', 'blockingStep', 'lastUpdate']) (u[k] === undefined ? missing.push(k) : (before[k] = u[k]));
  append({ op: 'set', collection: 'users', _id: userId, before, missing, note });
}

// The advisor's exit-exam context for one student (same steps as context() in routes/advisors.js).
export async function exitContext(db, s) {
  const { codeKey } = await import('../../src/services/advisorPolicy.js');
  const { Term } = await import('../../src/models/Term.js');
  const { StudentCourse } = await import('../../src/models/StudentCourse.js');
  const { Course } = await import('../../src/models/Course.js');
  const terms = await Term.find({ season: { $in: ['Winter', 'Spring', 'Summer'] }, termStart: { $gt: new Date() } }).sort({ termStart: 1 }).lean();
  const nextTerms = ['Winter', 'Spring', 'Summer'].map(x => terms.find(t => t.season === x)).filter(Boolean).sort((a, b) => a.termStart - b.termStart);
  const courses = await Course.find().lean();
  const records = await StudentCourse.find({ student: s._id }).populate('course').lean();
  const recordPassed = new Set(records.filter(r => r.status === 'passed').map(r => codeKey(r.course?.code)));
  const recordUnpassed = new Set(records.filter(r => r.status !== 'passed').map(r => codeKey(r.course?.code)));
  const history = s.completedCourses?.length ? s.completedCourses : s.academicHistory?.completedCourses || [];
  const completed = [...history.filter(c => { const key = codeKey(c.code || c.courseCode); return recordPassed.has(key) || (!recordUnpassed.has(key) && !['F', 'FAIL', 'FAILED', 'UNATTENDED'].includes(String(c.grade || c.status || '').trim().toUpperCase())); }).map(c => c.code || c.courseCode), ...records.filter(r => r.status === 'passed').map(r => r.course?.code)].filter(Boolean);
  const passed = new Set(completed.map(codeKey));
  const remainingMap = new Map(((s.remainingCourses?.length ? s.remainingCourses : s.academicHistory?.remainingCourses) || []).map(c => [codeKey(c.code || c.courseCode), c]));
  for (const r of records.filter(r => r.status !== 'passed' && r.course)) remainingMap.set(codeKey(r.course.code), r.course);
  const remaining = [...remainingMap.values()].filter(c => !passed.has(codeKey(c.code || c.courseCode)));
  const failed = [...new Map(records.filter(r => r.status === 'failed' && r.course && !passed.has(codeKey(r.course.code))).map(r => [codeKey(r.course.code), r.course])).values()];
  return { terms: nextTerms, courses, completed, remaining, failed };
}

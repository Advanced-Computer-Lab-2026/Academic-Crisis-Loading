// Sprint 2 evaluation seed, part 5: registered courses hold the current term only.
// A registration row has no term of its own: the app reads every row as "this term". Six advising students still had
// rows from Spring 2025/26 (courses not offered in the current term), so their timetable showed last term's courses and
// a slot-change request on them failed ("No published offering ... in the current term"). Their grades are kept in
// studentcourses / transcripts; only the stale registration rows are removed. Bachelor-project rows are left alone.
// Run from server/:  node scripts/sprint2/seed5CurrentRegistrations.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, remove, done, markDone } from './lib.mjs';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

await step('stale-registrations', async () => {
  const now = new Date();
  const term = await db.collection('terms').find({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 }).limit(1).next();
  if (!term) throw new Error('No current term');
  const years = [...new Set([term.academicYear, String(term.academicYear).replace('-', '/'), String(term.academicYear).replace('/', '-')])];
  const offered = new Set((await db.collection('courseofferings').find({ term: term.season, academicYear: { $in: years }, status: 'published' }).project({ course: 1 }).toArray()).map(o => String(o.course)));
  console.log(`  current term ${term.season} ${term.academicYear}: ${offered.size} published offerings`);
  for (const r of await db.collection('registered_courses').find({}).toArray()) {
    if (offered.has(String(r.course)) || r.bachelorProject) continue;
    const s = await db.collection('users').findOne({ _id: r.student }, { projection: { fullName: 1, studentId: 1 } });
    const c = await db.collection('courses').findOne({ _id: r.course }, { projection: { code: 1 } });
    await remove(db, 'registered_courses', { _id: r._id }, `${s?.fullName || r.student} ${s?.studentId || ''}: ${c?.code || r.course} registration (not offered in ${term.season} ${term.academicYear})`);
  }
});

await mongoose.disconnect();

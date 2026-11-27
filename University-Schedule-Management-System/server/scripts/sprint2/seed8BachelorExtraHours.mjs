// Sprint 2 evaluation seed, part 8: extra-hours requests for bachelor projects added before the requests were
// opened automatically (requirement 60). Uses the app's own service, so the request is exactly what adding the
// project now creates. Run from server/:  node scripts/sprint2/seed8BachelorExtraHours.mjs   (undo: undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, done, markDone, trackInserts } from './lib.mjs';
import { syncBachelorExtraHours } from '../../src/services/bachelorExtraHours.js';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

await step('bachelor-extra-hours-backfill', async () => {
  for (const project of await db.collection('bachelorprojects').find({}).toArray()) {
    const s = await db.collection('users').findOne({ _id: project.student });
    const years = [project.academicYear, String(project.academicYear).replace('/', '-')];
    const registrations = await db.collection('registered_courses').find({ student: s._id, $or: [{ isFailed: { $ne: true } }, { isFailed: true, advisorApproved: true }] }).toArray();
    const draft = await db.collection('scheduledrafts').findOne({ student: s._id, term: project.term, academicYear: { $in: years } }, { sort: { createdAt: -1 } });
    const courseIds = [...registrations.map((r) => r.course), ...(draft?.entries || []).map((e) => e.course)];
    const since = new Date();
    const result = await syncBachelorExtraHours({ studentId: s._id, season: project.term, academicYear: project.academicYear, courseIds, actorId: project.addedBy });
    console.log(`  ${s.fullName}: ${result.action}${result.requestedHours ? ` (${result.requestedHours} hours)` : ''}`);
    await trackInserts(db, since, ['extrahoursrequests', 'notifications'], `${s.fullName}: bachelor-project extra-hours request (${project.term} ${project.academicYear})`);
  }
});

await mongoose.disconnect();

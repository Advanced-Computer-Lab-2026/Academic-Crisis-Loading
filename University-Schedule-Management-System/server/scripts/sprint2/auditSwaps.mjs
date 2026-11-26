// Read-only: what the swap feature computes for every normal student (same service functions as the API).
//   node scripts/sprint2/auditSwaps.mjs
import 'dotenv/config';
import mongoose from 'mongoose';
import { getSwapTerm, loadProcessedSchedule, listEligibleSections, describeSection } from '../../src/services/swapService.js';

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const users = await mongoose.connection.db.collection('users').find({ studentType: 'normal' }).toArray();
for (const u of users) {
  const tag = `${u.studentId} ${(u.fullName || '').padEnd(21)} ${u.major} S${u.currentSemester} group=${u.studyGroup}`;
  try {
    const term = await getSwapTerm(u);
    const schedule = await loadProcessedSchedule(u, term);
    if (!schedule?.ok) { console.log(`${tag} | term ${term.season} ${term.academicYear} | NO processed schedule: ${schedule?.message || schedule?.reason || JSON.stringify(schedule).slice(0, 120)}`); continue; }
    const sections = await listEligibleSections(u, term, schedule);
    console.log(`${tag} | term ${term.season} ${term.academicYear} deadline ${term.swapDeadline?.toISOString?.().slice(0, 10)} | current ${schedule.sectionKey} | ${schedule.codes.length} courses | eligible: ${sections.map(s => describeSection(s.template, s.tutorialGroup).groupNumber ?? describeSection(s.template, s.tutorialGroup).sectionKey).join(', ') || 'none'}`);
  } catch (e) { console.log(`${tag} | ERROR ${e.message}`); }
}
await mongoose.disconnect();

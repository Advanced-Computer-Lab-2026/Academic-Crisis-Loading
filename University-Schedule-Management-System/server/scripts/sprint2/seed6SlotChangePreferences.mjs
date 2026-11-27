// Sprint 2 evaluation seed, part 6: slot-change requests in the shape the app creates (requirements 40 and 47).
// A student requests a change to one assigned slot and may add a preference note; the student cannot request a
// specific replacement group. The Advisor / Coordinator selects the exact replacement when approving.
// Ten requests stored a target group (toGroupNumber), which the app's own form never sets. For each one:
//   - toGroupNumber is cleared; when the student wrote no note, the preference becomes the note in the student's words;
//   - an approved request without a recorded replacement gets it from the course offering (the approved group).
// Run from server/:  node scripts/sprint2/seed6SlotChangePreferences.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, done, markDone } from './lib.mjs';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

await step('slot-change-preferences', async () => {
  for (const r of await db.collection('advisingslotchangerequests').find({ toGroupNumber: { $ne: null } }).toArray()) {
    const s = await db.collection('users').findOne({ _id: r.student }, { projection: { fullName: 1 } });
    const fields = { toGroupNumber: null };
    if (!String(r.preferenceNote || '').trim()) fields.preferenceNote = `I would prefer ${r.activityType} group ${r.toGroupNumber}.`;
    if (r.status === 'approved' && !r.replacementSlot) {
      const offering = await db.collection('courseofferings').findOne({ _id: r.courseOffering });
      const slot = (offering?.slots || []).find(x => x.type === r.activityType && Number(x.groupNumber) === Number(r.toGroupNumber));
      if (!slot) throw new Error(`${r._id}: approved group ${r.toGroupNumber} not found in its offering`);
      fields.replacementSlot = { groupNumber: slot.groupNumber, day: slot.day, startTime: slot.startTime, endTime: slot.endTime, room: slot.room || '' };
    }
    await setFields(db, 'advisingslotchangerequests', { _id: r._id }, fields,
      `${s?.fullName || r.student}: ${r.status} ${r.activityType} ${r.fromGroupNumber} -> ${r.toGroupNumber}: target group moved to the preference note${fields.replacementSlot ? ', approved replacement recorded' : ''}`);
  }
});

await mongoose.disconnect();

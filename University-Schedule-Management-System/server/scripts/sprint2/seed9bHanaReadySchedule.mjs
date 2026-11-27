// Follow-up to seed9: Hana Khaled Gamal's schedule is Ready for Student Review with 10 of 30 h, and her old
// groups (CSEN 501 L3/T1/B3, DE 101 T1) leave no clash-free way to reach 30 h. No request refers to those
// groups, so the schedule is moved to the clean A groups (clash-free by construction) and completed to 30 h.
// Undo with: node scripts/sprint2/undoSeed.mjs
//   node scripts/sprint2/seed9bHanaReadySchedule.mjs
import mongoose from 'mongoose';
import { connect, setFields, insert, done, markDone } from './lib.mjs';

const STEP = 'seed9b-hana-khaled-ready-schedule';
const db = await connect();
if (done(STEP)) { console.log('Already applied.'); await mongoose.disconnect(); process.exit(0); }
const { buildScheduleSnapshot, validateDraft, loadCatalog, creditSummary, unfilledAllowanceHours } = await import('../../src/services/advisingScheduleService.js');

const s = await db.collection('users').findOne({ studentId: '52-50219' });
const d = await db.collection('scheduledrafts').findOne({ student: s._id, academicYear: '2026/2027', term: 'Winter' });
const target = ['CSEN 501', 'CSEN 703', 'CSEN 704', 'DE 101', 'DE 202', 'DE 303', 'DE 404'];
const TYPES = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };

// Offering slots, edited in memory and written once per offering.
const offerings = new Map();
const offeringOf = async code => {
  if (!offerings.has(code)) offerings.set(code, await db.collection('courseofferings').findOne({ courseCode: code, academicYear: '2026/2027', term: 'Winter', status: 'published' }));
  return offerings.get(code);
};
const seats = (o, type, group, delta) => o.slots.forEach(x => { if (x.type === type && Number(x.groupNumber) === Number(group)) x.assignedCount = Math.max(0, (x.assignedCount ?? 0) + delta); });

// Release the old seats.
for (const e of d.entries) {
  const o = await offeringOf(e.courseCode);
  for (const [type, field] of Object.entries(TYPES)) if (e[field] != null) seats(o, type, e[field], -1);
}
// Group A of each required component = the second-highest group number of that type (seed9 appended A then B).
const entries = [];
for (const code of target) {
  const o = await offeringOf(code);
  const c = await db.collection('courses').findOne({ code });
  const groups = {};
  for (const type of Object.keys(TYPES)) {
    const numbers = [...new Set(o.slots.filter(x => x.type === type).map(x => Number(x.groupNumber)))].sort((a, b) => a - b);
    if (numbers.length >= 2) { groups[type] = numbers[numbers.length - 2]; seats(o, type, groups[type], +1); }
  }
  const old = d.entries.find(e => e.courseCode === code);
  entries.push({ course: c._id, courseCode: code, courseName: c.name, creditHours: c.creditHours, offering: o._id, isMandatory: old?.isMandatory ?? false,
    lectureGroup: groups.lecture ?? null, tutorialGroup: groups.tutorial ?? null, labGroup: groups.lab ?? null, addedBy: old?.addedBy ?? d.createdBy, addedAt: old?.addedAt ?? new Date() });
}
for (const o of offerings.values()) await setFields(db, 'courseofferings', { _id: o._id }, { slots: o.slots }, `${o.courseCode}: seats moved for Hana Khaled's completed schedule`);
await setFields(db, 'scheduledrafts', { _id: d._id }, { entries }, `Hana Khaled Gamal: Ready schedule moved to clean groups and completed to 30 h`);
for (const e of entries) {
  const groups = { lectureGroup: e.lectureGroup, tutorialGroup: e.tutorialGroup, labGroup: e.labGroup };
  const r = await db.collection('registered_courses').findOne({ student: s._id, course: e.course });
  if (r) await setFields(db, 'registered_courses', { _id: r._id }, groups, `${e.courseCode}: registration follows the completed schedule`);
  else await insert(db, 'registered_courses', { student: s._id, course: e.course, isFailed: false, advisorApproved: false, bachelorProject: false, projectTerm: null, ...groups }, `Hana Khaled Gamal: ${e.courseCode} registration`);
}
await setFields(db, 'users', { _id: s._id }, { schedule: await buildScheduleSnapshot(await db.collection('scheduledrafts').findOne({ _id: d._id })) }, 'Hana Khaled Gamal: read-only schedule copy refreshed');
markDone(STEP);

// Verify both Ready schedules with the app's own validation.
const catalog = await loadCatalog();
for (const draft of await db.collection('scheduledrafts').find({ academicYear: '2026/2027', term: 'Winter', status: 'Ready for Student Review' }).toArray()) {
  const st = await db.collection('users').findOne({ _id: draft.student });
  const { issues } = await validateDraft({ student: st, draft, catalog });
  const hours = await creditSummary(st, draft);
  const unfilled = await unfilledAllowanceHours(st, draft, catalog, hours);
  const blocking = issues.filter(i => i.severity === 'blocking');
  console.log(`${blocking.length || unfilled ? 'FAIL' : 'OK  '} ${st.fullName}: ${hours.selectedHours}/${hours.allowedHours} h, ${blocking.length} blocking issue(s)${blocking.map(i => `\n   - ${i.message}`).join('')}`);
}
await mongoose.disconnect();

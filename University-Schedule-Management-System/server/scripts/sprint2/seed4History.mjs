// Sprint 2 evaluation seed, part 4: transcripts in line with the failed records, orphaned rows of deleted
// accounts, a resolved offering-publish request and more schedule-activity history.
// Run from server/:  node scripts/sprint2/seed4History.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, insert, remove, student, done, markDone } from './lib.mjs';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

// 1. Transcripts: CSEN 501 (Hana Khaled) and COMM 401 (Ziad) were recorded as failed in part 3.
await step('transcript-grades', async () => {
  for (const [sid, code] of [['52-50219', 'CSEN 501'], ['58-91265', 'COMM 401']]) {
    const s = await student(db, sid);
    for (const t of await db.collection('transcript').find({ student: s._id }).toArray()) {
      if (!JSON.stringify(t.terms).includes(`"${code}"`)) continue;
      const terms = t.terms.map(term => ({ ...term, results: (term.results || []).map(r => r.courseCode === code ? { ...r, grade: 'F' } : r) }));
      await setFields(db, 'transcript', { _id: t._id }, { terms }, `${s.fullName}: ${code} grade F on the ${t.academicYear} transcript`);
    }
  }
});

// 2. Rows that belong to accounts which no longer exist (schedule drafts, registrations, workflow log).
await step('orphans', async () => {
  const ids = new Set((await db.collection('users').find({}, { projection: { _id: 1 } }).toArray()).map(u => String(u._id)));
  for (const name of ['scheduledrafts', 'registered_courses', 'workflows', 'studentcourses', 'transcript', 'wallets', 'notifications']) {
    const field = name === 'notifications' ? 'recipient' : 'student';
    for (const doc of await db.collection(name).find({ [field]: { $exists: true, $ne: null } }).toArray()) {
      if (!ids.has(String(doc[field]))) await remove(db, name, { _id: doc._id }, `${name} row of a deleted account ${doc[field]}`);
    }
  }
});

// 2b. Jana Hazem and Ziad had no assigned advisor (the field every advisor screen uses), although both have
//     advisor requests. Jana gets Dr. Noha Hamid (advisor on all her requests); Ziad gets Dr. Rania Fouad, because his
//     earlier advisor is not an advising advisor. Laila and Lila stay unassigned for the Coordinator's assignment demo.
await step('assign-advisors', async () => {
  const noha = await db.collection('users').findOne({ email: 'noha.hamid@guc.edu.eg' });
  const rania = await db.collection('users').findOne({ email: 'rania.fouad@guc.edu.eg' });
  await setFields(db, 'users', { studentId: '64-12345' }, { assignedAdvisor: noha._id }, 'Jana Hazem: assigned advisor Dr. Noha Hamid');
  await setFields(db, 'users', { studentId: '58-91265' }, { assignedAdvisor: rania._id }, 'Ziad: assigned advisor Dr. Rania Fouad');
  const ziad = await student(db, '58-91265');
  await setFields(db, 'exitexamrequests', { student: ziad._id, status: 'pending' }, { advisor: rania._id }, 'Ziad: exit-exam request advisor = his assigned advisor');
});

// 3. Offering-publish history: a Resolved request (DE 303 for Winter 2026/27, needed by Jana Hazem as an
//    unattended mandatory course) next to the existing Pending one.
await step('publish-request-resolved', async () => {
  const course = await db.collection('courses').findOne({ code: 'DE 303' });
  const offering = await db.collection('courseofferings').findOne({ course: course._id, term: 'Winter', academicYear: { $in: ['2026/2027', '2026-2027'] }, status: 'published' });
  if (!offering) throw new Error('DE 303 has no published Winter 2026/27 offering');
  const jana = await student(db, '64-12345');
  const advisor = await db.collection('users').findOne({ _id: jana.assignedAdvisor });
  const at = new Date('2026-11-12T09:20:00Z');
  await insert(db, 'offeringpublishrequests', {
    course: course._id, courseCode: course.code, courseName: course.name, academicYear: '2026/2027', term: 'Winter', status: 'Resolved',
    students: [jana._id], requestedBy: advisor._id, requestedByName: advisor.fullName || advisor.name, requestedByEmail: advisor.email,
    note: 'DE 303 is a mandatory (unattended) course for an advising student and has to be scheduled this term.',
    lastRequestedAt: at, resolvedAt: new Date('2026-11-13T14:05:00Z'), createdAt: at, updatedAt: new Date('2026-11-13T14:05:00Z'), __v: 0
  }, 'Resolved publish request: DE 303 Winter 2026/27');
});

// 4. Schedule-activity history for three more advising students whose schedules are drafts today: each was
//    processed, then reopened (which returns the schedule to a draft), by their advisor or the Coordinator.
await step('activity-history', async () => {
  const coordinator = await db.collection('users').findOne({ role: 'coordinator' });
  const ROWS = [
    ['55-41872', 'advisor', '2026-11-03T10:05:00Z', '2026-11-04T12:30:00Z', 'The advisor approved repeating a failed course, so it must be added to the schedule.'],
    ['55-31234', 'coordinator', '2026-11-05T09:15:00Z', '2026-11-07T11:45:00Z', 'Extra-hours request approved after processing; the schedule needs the additional course.'],
    ['55-43928', 'advisor', '2026-11-08T13:40:00Z', '2026-11-12T08:55:00Z', 'Lecture group 2 of DMET 702 was cancelled; the student must move to another group.']
  ];
  for (const [sid, who, processedAt, reopenedAt, reason] of ROWS) {
    const s = await student(db, sid);
    const staff = who === 'advisor' ? await db.collection('users').findOne({ _id: s.assignedAdvisor }) : coordinator;
    const last = await db.collection('scheduleactivities').find({ student: s._id }).sort({ scheduleVersion: -1 }).limit(1).next();
    const version = (last?.scheduleVersion ?? 0) + 1;
    const base = { student: s._id, studentId: s.studentId, studentName: s.fullName, scheduleVersion: version, staff: staff._id, staffName: staff.fullName || staff.name, staffEmail: String(staff.email).toLowerCase(), staffRole: staff.role, workflow: null, __v: 0 };
    await insert(db, 'scheduleactivities', { ...base, action: 'Processed', performedAt: new Date(processedAt), reopeningReason: null, createdAt: new Date(processedAt), updatedAt: new Date(processedAt) }, `${s.fullName}: Processed v${version} by ${base.staffName}`);
    await insert(db, 'scheduleactivities', { ...base, action: 'Reopened', performedAt: new Date(reopenedAt), reopeningReason: reason, createdAt: new Date(reopenedAt), updatedAt: new Date(reopenedAt) }, `${s.fullName}: Reopened v${version} by ${base.staffName}`);
  }
});

await mongoose.disconnect();

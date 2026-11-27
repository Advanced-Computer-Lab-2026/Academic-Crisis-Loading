// Sprint 2 evaluation seed, part 2: study groups, open swap requests and pending slot-change requests.
// Uses the app's own swap services, so the requests are exactly what the swap page would create.
// Run from server/:  node scripts/sprint2/seed2Requests.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, insert, student, done, markDone, trackInserts, snapshotWorkflow } from './lib.mjs';
import { getSwapTerm, loadProcessedSchedule, listEligibleSections, swapEvents } from '../../src/services/swapService.js';
import { SwapRequest } from '../../src/models/SwapRequest.js';
import { notifyUser } from '../../src/services/notificationService.js';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

// 1. Two normal students had study group "G2", which matches no schedule template, so their schedule page failed.
//    Their registrations say Farida is in lecture group 1 and Karim Samir in lecture group 2.
await step('normal-study-groups', async () => {
  await setFields(db, 'users', { studentId: '60-22232' }, { studyGroup: '1' }, 'Farida Ayman: study group G2 -> 1 (matches her registrations)');
  await setFields(db, 'users', { studentId: '62-33410' }, { studyGroup: '2' }, 'Karim Samir: study group G2 -> 2 (matches his registrations)');
});

// 2. Open swap requests: two with a matching student who can complete them, one that nobody can complete.
const SWAPS = [
  { sid: '61-11122', want: ['L1 G1'], note: 'Mariam (CSEN S3, L2 G3) wants L1 G1: Omar Yasser (L1 G1) can complete it' },
  { sid: '60-22231', want: ['L1 G1'], note: 'Adel (DMET S5, L2 G3) wants L1 G1: Yara, Dina and Farida (L1 G1) can complete it' },
  { sid: '61-11377', want: ['L3 G5'], note: 'Farah (CSEN S3, L2 G4) wants L3 G5: no student is in L3 G5, so nobody can complete it' }
];
await step('open-swaps', async () => {
  for (const { sid, want, note } of SWAPS) {
    const user = await student(db, sid);
    const termDoc = await getSwapTerm(user);
    const schedule = await loadProcessedSchedule(user, termDoc);
    if (!schedule.ok) throw new Error(`${sid}: ${schedule.reason}`);
    const allowed = (await listEligibleSections(user, termDoc, schedule)).map(s => s.key);
    if (!want.every(g => allowed.includes(g))) throw new Error(`${sid}: ${want} not among ${allowed}`);
    if (await SwapRequest.exists({ requester: user._id, status: 'Open' })) throw new Error(`${sid} already has an open request`);
    const since = new Date();
    await snapshotWorkflow(db, user._id, `${sid}: workflow before the swap request`);
    const doc = await SwapRequest.create({
      requester: user._id, term: termDoc._id, academicYear: termDoc.academicYear, season: termDoc.season,
      major: schedule.major, semester: schedule.semester, currentGroup: schedule.sectionKey,
      desiredGroups: want, courseKey: schedule.courseKey, schedule: schedule.courses
    });
    console.log(`  insert swap_requests ${doc._id}  ${note}`);
    await trackInserts(db, since, ['swap_requests'], note);
    const after = new Date();
    await swapEvents.submitted(user._id, doc, termDoc); // workflow log + notifications to the requester and matching students
    await trackInserts(db, after, ['workflows', 'notifications'], note);
  }
});

// 3. Pending slot-change requests (advisor review) in the current term, built like the student's own request
//    (routes/slotChangeRequests.js). Dana and Mazen's can be approved; Salma's target group clashes with her
//    timetable, so approval is blocked and it shows the reject path. Dana can withdraw her second one.
const SLOT_CHANGES = [
  { sid: '61-1234567', code: 'CSEN 501', type: 'tutorial', to: 3, reason: 'Tutorial group 1 overlaps with my part-time internship on Sunday mornings. Group 3 fits my schedule.' },
  { sid: '61-1234567', code: 'CSEN 502', type: 'tutorial', to: 2, reason: 'I would like to attend the same tutorial group as my project teammates.' },
  { sid: '55-41872', code: 'DMET 702', type: 'tutorial', to: 2, reason: 'I commute from 6th of October and group 2 starts later in the day.' },
  { sid: '55-31234', code: 'CSEN 501', type: 'tutorial', to: 2, reason: 'Group 2 has the teaching assistant I worked with in Data Structures.' }
];
const FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
await step('pending-slot-changes', async () => {
  const termDoc = await db.collection('terms').findOne({ season: 'Winter', academicYear: { $in: ['2026-2027', '2026/2027'] } });
  let day = 0;
  for (const { sid, code, type, to, reason } of SLOT_CHANGES) {
    const s = await student(db, sid);
    const course = await db.collection('courses').findOne({ code });
    const offering = await db.collection('courseofferings').find({ course: course._id, status: 'published' }).sort({ createdAt: -1 }).limit(1).next();
    const registration = await db.collection('registered_courses').findOne({ student: s._id, course: course._id });
    const from = registration[FIELD[type]];
    const current = offering.slots.find(x => x.type === type && Number(x.groupNumber) === Number(from));
    if (!offering.slots.some(x => x.type === type && Number(x.groupNumber) === to)) throw new Error(`${code} has no ${type} group ${to}`);
    const submittedAt = new Date(Date.UTC(2026, 10, 22 + day++, 9 + day, 10));
    const note = `${s.fullName} ${sid}: ${code} ${type} ${from} (prefers ${to}, pending)`;
    await insert(db, 'advisingslotchangerequests', {
      student: s._id, registration: registration._id, course: course._id, courseOffering: offering._id,
      activityType: type, fromGroupNumber: from, toGroupNumber: null, // the student cannot pick a group (req. 40): it is a preference note
      term: termDoc._id, academicYear: offering.academicYear, season: offering.term, courseCode: offering.courseCode || code, courseName: offering.courseName || course.name,
      currentSlot: current ? { groupNumber: current.groupNumber, day: current.day, startTime: current.startTime, endTime: current.endTime, room: current.room || '' } : undefined,
      preferenceNote: `I would prefer ${type} group ${to}.`, reason, status: 'pending', submittedAt, createdAt: submittedAt, updatedAt: submittedAt, __v: 0
    }, note);
    if (s.assignedAdvisor) {
      const since = new Date();
      await notifyUser(s.assignedAdvisor, { type: 'slot-change-submitted', title: 'Slot-change request submitted', message: `${s.fullName} (${s.studentId}) requested a slot change for ${code}.` });
      await trackInserts(db, since, ['notifications'], note);
    }
  }
});

await mongoose.disconnect();

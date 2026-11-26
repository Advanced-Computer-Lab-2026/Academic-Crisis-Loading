// Sprint 2 evaluation seed, part 1: deadlines, academic records and payments.
// Run from server/:  node scripts/sprint2/seed1Core.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, insert, student, done, markDone } from './lib.mjs';
import { loadExtraHoursFacts, evaluateExtraHours } from '../../src/services/extraHoursEligibility.js';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };

// 1. The current term's swap and advising deadlines had passed (24 and 30 Nov), which blocks every swap and
//    slot-change demo. Move both to the end of December, still inside the term (it ends 18 Feb 2027).
await step('term-deadlines', async () => {
  const deadline = new Date('2026-12-31T21:59:00Z'); // 31 Dec 2026, 23:59 Cairo time
  await setFields(db, 'terms', { season: 'Winter', academicYear: { $in: ['2026-2027', '2026/2027'] } },
    { swapDeadline: deadline, advisingDeadline: deadline }, 'Winter 2026/27 swap + advising deadline -> 31 Dec 2026');
});

// 2. Omar Ahmed Hassan had no academic standing recorded; his GPA (2.9, German scale) is good standing.
await step('omar-standing', async () => {
  await setFields(db, 'users', { studentId: '55-41999' }, { academicStanding: 'Good Academic Standing' }, 'Omar: academic standing recorded');
});

// 3. Exit-exam case: Hana Khaled Gamal failed CSEN 501. With that record the advisor's exit-exam placement check
//    (routes/advisors.js) finds no valid repeat placement in the next Winter/Spring/Summer, so she is eligible.
await step('hana-exit-exam', async () => {
  const hana = await student(db, '52-50219');
  const course = await db.collection('courses').findOne({ code: 'CSEN 501' });
  await setFields(db, 'studentcourses', { student: hana._id, course: course._id }, { status: 'failed' }, 'Hana Khaled: CSEN 501 passed -> failed');
  const fail = list => (list || []).map(c => (c.code || c.courseCode) === 'CSEN 501' ? { ...c, grade: 'F' } : c);
  await setFields(db, 'users', { _id: hana._id }, {
    completedCourses: fail(hana.completedCourses),
    'academicHistory.completedCourses': fail(hana.academicHistory?.completedCourses),
    completedHours: hana.completedHours - course.creditHours,
    'academicHistory.completedHours': hana.completedHours - course.creditHours
  }, 'Hana Khaled: CSEN 501 grade F in history, completed hours reduced');
});

// 4. Unattended mandatory course: Jana Hazem Hassan (semester 4) never took DE 303 (recommended semester 3;
//    she passed its prerequisite DE 202). It is published in Winter 2026/27, so it shows in her open draft.
await step('jana-unattended', async () => {
  const jana = await student(db, '64-12345');
  const course = await db.collection('courses').findOne({ code: 'DE 303' });
  if (await db.collection('studentcourses').findOne({ student: jana._id, course: course._id })) throw new Error('Jana already has a DE 303 record');
  await insert(db, 'studentcourses', { student: jana._id, course: course._id, status: 'unattended', hasApprovedRemoval: false, semester: '3' }, 'Jana Hazem: DE 303 unattended');
});

// 5. Sufficient-wallet case: every approved request awaiting payment belonged to a student whose wallet is short.
//    Jana Hossam Zaki (wallet EGP 54,000 from two refunds) gets an approved request for CSEN 1003 awaiting her choice.
await step('wallet-sufficient', async () => {
  const s = await student(db, '58-90127');
  const course = await db.collection('courses').findOne({ code: 'CSEN 1003' });
  const advisor = await db.collection('users').findOne({ _id: s.assignedAdvisor });
  const coordinator = await db.collection('users').findOne({ role: 'coordinator' });
  const term = { academicYear: '2027-2028', season: 'Winter' };
  const hours = course.creditHours;
  const facts = await loadExtraHoursFacts(s, { term, courses: [{ code: course.code }] });
  const eligibility = evaluateExtraHours(facts, hours);
  if (!eligibility.eligible) throw new Error(`Not eligible: ${eligibility.problems.join(' ')}`);
  const amount = hours * 800;
  const submittedAt = new Date('2026-11-18T10:15:00Z'), decidedAt = new Date('2026-11-21T09:30:00Z');
  const request = await insert(db, 'extrahoursrequests', {
    student: s._id, advisor: advisor._id, term,
    studentInfo: { studentId: s.studentId, name: s.fullName, email: s.email, major: s.major === 'CSEN' ? 'CS' : s.major, gpa: s.gpa, academicStanding: s.academicStanding },
    advisorInfo: { name: advisor.fullName || advisor.name, email: advisor.email },
    courses: [{ code: course.code, name: course.name, kind: 'new', hours }],
    eligibility: { eligible: true, graduatingWithinOneYear: eligibility.graduatingWithinOneYear, standardAllowance: eligibility.standardAllowance, requestedHours: hours, totalHoursAfter: eligibility.totalHoursAfter, checks: eligibility.checks },
    cost: { currency: 'EGP', items: [{ code: course.code, name: course.name, kind: 'new', hours, ratePerHour: 800, amount }], total: amount },
    decision: 'approved', decidedBy: coordinator._id, decidedAt, decisionNote: null,
    settlementOption: null, settlementStatus: 'awaiting-choice', submittedAt,
    approvalCheck: { verifiedAt: decidedAt, standingAtApproval: s.academicStanding, totalHoursAfter: eligibility.totalHoursAfter, costTotal: amount },
    createdAt: submittedAt, updatedAt: decidedAt, __v: 0
  }, `Jana Hossam: approved extra hours ${course.code} (EGP ${amount}) awaiting payment choice`);
  await insert(db, 'extrahoursfinancialrecords', {
    student: s._id, studentId: s.studentId, studentName: s.fullName, requestId: String(request._id), amountPiasters: amount * 100,
    settlementOption: null, paymentMethod: null, transactionReference: null, deferredChargeReference: null, date: decidedAt,
    status: 'Awaiting Payment Choice', requestCancelledAt: null, deferredChargePaidAt: null, reversal: null,
    courses: [{ courseCode: course.code, hours, hourType: 'new', pricePerHourPiasters: 80000 }],
    statusHistory: [{ status: 'Awaiting Payment Choice', at: decidedAt, note: 'Approved' }], __v: 0
  }, 'Jana Hossam: financial record awaiting payment choice');
});

await mongoose.disconnect();

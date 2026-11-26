// Sprint 2 evaluation seed, part 3: courses identical to the GUC MET/DMET curriculum PDF, test leftovers removed,
// exit-exam requests made consistent with the rule.
// Run from server/:  node scripts/sprint2/seed3Curriculum.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, insert, remove, student, done, markDone, exitContext } from './lib.mjs';
import { termLimits, assessExitExamPlacement } from '../../src/services/graduationPlanService.js';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };
const course = code => db.collection('courses').findOne({ code });

// 1. Courses that are not in the curriculum and that nothing references: a second "CSEN602" ("CSS", made while
//    testing the catalogue) and test courses MATHS204, AZZA 208/308/404.
await step('remove-test-courses', async () => {
  const ids = [];
  const dup = await db.collection('courses').findOne({ code: 'CSEN602', name: 'CSS' });
  if (dup) ids.push(dup._id);
  for (const code of ['MATHS204', 'AZZA 208', 'AZZA 308', 'AZZA 404']) { const c = await course(code); if (c) ids.push(c._id); }
  for (const id of ids) {
    const c = await db.collection('courses').findOne({ _id: id });
    for (const name of (await db.listCollections().toArray()).map(x => x.name).filter(n => n !== 'courses')) {
      const n = await db.collection(name).countDocuments({ $or: [{ course: id }, { courses: id }, { courseCode: c.code }, { 'course.code': c.code }, { prerequisites: c.code }] });
      if (n) throw new Error(`${c.code} is still referenced by ${name}`);
    }
    await remove(db, 'courses', { _id: id }, `course ${c.code} "${c.name}" (not in the curriculum, unreferenced)`);
  }
});

// 2. TEST 101 / TEST 102 ("Removal Test Course A/B") with the removal requests and course records made for them.
await step('remove-removal-test-courses', async () => {
  for (const code of ['TEST 101', 'TEST 102']) {
    const c = await course(code);
    if (!c) continue;
    for (const r of await db.collection('mandatorycourseremovalrequests').find({ 'course.code': code }).toArray()) await remove(db, 'mandatorycourseremovalrequests', { _id: r._id }, `removal request for test course ${code}`);
    for (const r of await db.collection('studentcourses').find({ course: c._id }).toArray()) await remove(db, 'studentcourses', { _id: r._id }, `course record for test course ${code}`);
    await remove(db, 'courses', { _id: c._id }, `course ${code} "${c.name}" (test data)`);
  }
});

// 3. Course details that differ from the PDF.
await step('curriculum-fields', async () => {
  await setFields(db, 'courses', { code: 'DE 202' }, { prerequisites: [] }, 'DE 202: no prerequisites (PDF)');
  await setFields(db, 'courses', { code: 'DE 303' }, { prerequisites: [] }, 'DE 303: no prerequisites (PDF)');
  await setFields(db, 'courses', { code: 'DE 404' }, { prerequisites: [] }, 'DE 404: no prerequisites (PDF)');
  await setFields(db, 'courses', { code: 'DMET 502' }, { majors: ['CSEN', 'DMET'], recommendedSemesterByMajor: { CSEN: 7, DMET: 5 } }, 'DMET 502: both majors, semester 5 for DMET and 7 for CSEN (PDF)');
  await setFields(db, 'courses', { code: 'DMET 901' }, { majors: ['CSEN', 'DMET'], recommendedSemesterByMajor: { CSEN: 9, DMET: 9 } }, 'DMET 901: both majors, semester 9 (PDF)');
});

// 4. "Chemistry (p)" / "Chemistry (t)" are both named "Chemistry" in the PDF: the course, its hours row and every
//    stored copy of the name (student histories, offerings, templates, ...).
await step('chemistry-name', async () => {
  const OLD = ['Chemistry (p)', 'Chemistry (t)'];
  const walk = v => Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof mongoose.Types.ObjectId) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : OLD.includes(v) ? 'Chemistry' : v;
  for (const name of (await db.listCollections().toArray()).map(x => x.name)) {
    for (const doc of await db.collection(name).find({}).toArray()) {
      const fields = {};
      for (const [k, v] of Object.entries(doc)) if (k !== '_id' && JSON.stringify(v).match(/Chemistry \([pt]\)/)) fields[k] = walk(v);
      if (Object.keys(fields).length) await setFields(db, name, { _id: doc._id }, fields, `Chemistry (p/t) -> Chemistry in ${Object.keys(fields).join(', ')}`);
    }
  }
});

// 5. Exit exam. Jana Hazem has three failed courses, so her two pending ELCT 201 requests (one a duplicate, neither
//    with placement evidence) break the "exactly one failed course" rule: reject the first, delete the duplicate.
//    Ziad Osama Hamdy failed COMM 401; with that record the placement check makes him eligible, and he gets a
//    pending request (with the evidence the advisor's form stores) for the Coordinator to approve or reject.
await step('exit-exam-consistency', async () => {
  const coordinator = await db.collection('users').findOne({ role: 'coordinator' });
  await setFields(db, 'exitexamrequests', { _id: new mongoose.Types.ObjectId('64e000000000000000000001') }, {
    status: 'rejected', decidedBy: coordinator._id, decidedAt: new Date('2026-11-05T11:00:00Z'),
    decisionNote: 'Rejected: the student has three failed courses; an exit exam requires exactly one remaining failed course.'
  }, 'Jana Hazem: ELCT 201 exit exam pending -> rejected (3 failed courses)');
  await remove(db, 'exitexamrequests', { _id: new mongoose.Types.ObjectId('6af07586c90dccf03f5f7b16') }, 'Jana Hazem: duplicate pending ELCT 201 exit exam');

  const ziad = await student(db, '58-91265');
  const comm = await course('COMM 401');
  await setFields(db, 'studentcourses', { student: ziad._id, course: comm._id }, { status: 'failed' }, 'Ziad: COMM 401 passed -> failed');
  const fail = list => (list || []).map(c => (c.code || c.courseCode) === 'COMM 401' ? { ...c, grade: 'F' } : c);
  const fresh = await student(db, '58-91265');
  await setFields(db, 'users', { _id: ziad._id }, {
    completedCourses: fail(fresh.completedCourses), 'academicHistory.completedCourses': fail(fresh.academicHistory?.completedCourses),
    completedHours: fresh.completedHours - comm.creditHours, 'academicHistory.completedHours': (fresh.academicHistory?.completedHours ?? fresh.completedHours) - comm.creditHours
  }, 'Ziad: COMM 401 grade F in history, completed hours reduced');

  const s = { ...(await student(db, '58-91265')), standardCreditHours: (await student(db, '58-91265')).standardCreditHours ?? 34 };
  const ctx = await exitContext(db, s);
  if (ctx.failed.length !== 1) throw new Error(`Ziad has ${ctx.failed.length} failed courses`);
  const approved = await db.collection('extrahoursrequests').find({ student: s._id, decision: 'approved' }).toArray();
  const a = assessExitExamPlacement('COMM 401', ctx.remaining, ctx.completed, ctx.courses, ctx.terms, termLimits(s, ctx.terms, approved, []));
  if (!a.eligible) throw new Error(`Ziad not eligible: ${a.reason}`);
  const at = new Date('2026-11-24T10:40:00Z');
  await insert(db, 'exitexamrequests', {
    student: s._id, advisor: s.assignedAdvisor, course: { code: comm.code, name: comm.name, creditHours: comm.creditHours },
    reason: 'COMM 401 is Ziad\'s only failed course. It cannot be repeated within the next Winter, Spring and Summer terms without delaying his graduation, so an exit exam is requested.',
    placementEvidence: { ...a.evidence, checkedAt: at }, status: 'pending', submittedAt: at, createdAt: at, updatedAt: at, __v: 0
  }, 'Ziad: pending COMM 401 exit exam (eligible, with placement evidence)');
});

await mongoose.disconnect();

// Sprint 2 evaluation seed, part 7: bachelor-project cases (requirement 60).
// Four eligible students; two assigned to Eng. Tarek Samy Ibrahim. Adding the project succeeds for two and is refused
// for two by the course rule (at most 4 courses with the project: 2 core and 2 humanities).
//   Adam Sherif Nabil 52-60733  -> Tarek; CSEN 901 + CSEN 903 (2 core)            -> succeeds
//   Lila Sherif Nabil 58-60777  -> Tarek; CSEN 901 + CSEN 903 + DMET 901 (3 core) -> refused (more than 2 core)
//   Hana Sherif Nabil 52-60777  (no advisor; the Coordinator adds it); DE 101     -> succeeds
//   Jana Hossam Zaki  58-90127  (unchanged) CSEN 701/702/703/704 (4 core)         -> refused (more than 2 core)
// Adam, Hana Sherif and Lila were blocked only by CSEN 503 (unattended): they now passed it in the Second Makeup.
// Run from server/:  node scripts/sprint2/seed7BachelorCases.mjs      (undo: node scripts/sprint2/undoSeed.mjs)
import mongoose from 'mongoose';
import { connect, setFields, insert, remove, student, done, markDone } from './lib.mjs';

const db = await connect();
const step = async (key, fn) => { if (done(key)) return console.log(`= ${key} (already applied)`); console.log(`> ${key}`); await fn(); markDone(key); };
const course = code => db.collection('courses').findOne({ code });

await step('bachelor-cases', async () => {
  const tarek = await db.collection('users').findOne({ email: 'tarek.ibrahim@guc.edu.eg' });
  const csen503 = await course('CSEN 503');
  const without503 = list => (list || []).filter(c => (c.code || c.courseCode) !== 'CSEN 503');
  const passed503 = list => (list || []).map(c => (c.code || c.courseCode) === 'CSEN 503' ? { ...c, grade: 'C' } : c);

  // 1. CSEN 503 passed (Second Makeup, grade C) for the three students.
  for (const sid of ['52-60733', '52-60777', '58-60777']) {
    const s = await student(db, sid);
    await setFields(db, 'studentcourses', { student: s._id, course: csen503._id }, { status: 'passed' }, `${s.fullName}: CSEN 503 course record unattended -> passed`);
    await setFields(db, 'users', { _id: s._id }, {
      completedCourses: passed503(s.completedCourses),
      'academicHistory.completedCourses': passed503(s.academicHistory?.completedCourses),
      remainingCourses: without503(s.remainingCourses),
      'academicHistory.remainingCourses': without503(s.academicHistory?.remainingCourses),
      completedHours: (s.completedHours || 0) + csen503.creditHours,
      'academicHistory.completedHours': (s.academicHistory?.completedHours ?? s.completedHours ?? 0) + csen503.creditHours,
      advisingReason: 'Transfer from another major/university'
    }, `${s.fullName}: CSEN 503 grade U -> C, removed from remaining courses, +4 completed hours, advising reason Unattended courses -> Transfer`);
    const t = await db.collection('transcript').findOne({ student: s._id, 'terms.term': 'Second Makeup' });
    const terms = t.terms.map(term => term.term !== 'Second Makeup' ? term : { ...term, results: term.results.map(r => r.courseCode === 'CSEN 503' ? { ...r, grade: 'C' } : r) });
    await setFields(db, 'transcript', { _id: t._id }, { terms }, `${s.fullName}: transcript ${t.academicYear} Second Makeup CSEN 503 U -> C`);
  }

  // 2. Adam: Eng. Tarek's advisee; CSEN 503 is passed, so its registration goes (CSEN 901 + CSEN 903 remain: 2 core).
  const adam = await student(db, '52-60733');
  await setFields(db, 'users', { _id: adam._id }, { assignedAdvisor: tarek._id }, 'Adam: assigned advisor Dr. Mona Hegazy -> Eng. Tarek Samy Ibrahim');
  await remove(db, 'registered_courses', { student: adam._id, course: csen503._id }, 'Adam: CSEN 503 registration (course now passed)');

  // 3. Lila: Eng. Tarek's advisee with three core courses registered for Winter 2026/27 (refused: more than 2 core).
  const lila = await student(db, '58-60777');
  await setFields(db, 'users', { _id: lila._id }, { assignedAdvisor: tarek._id }, 'Lila: assigned advisor none -> Eng. Tarek Samy Ibrahim');
  for (const code of ['CSEN 901', 'CSEN 903', 'DMET 901']) {
    const c = await course(code);
    await insert(db, 'registered_courses', { student: lila._id, course: c._id, isFailed: false, advisorApproved: false, lectureGroup: null, tutorialGroup: null, labGroup: null, bachelorProject: false, projectTerm: null, __v: 0 }, `Lila: registered in ${code} (Winter 2026/27)`);
  }

  // 4. Hana Sherif: her earlier bachelor project was added while she was not eligible; it is removed so it can be added again.
  const hana = await student(db, '52-60777');
  const project = await db.collection('bachelorprojects').findOne({ student: hana._id });
  if (project) {
    await remove(db, 'bachelorprojects', { _id: project._id }, `Hana Sherif: bachelor project record ${project.term} ${project.academicYear} (added while not eligible)`);
    await remove(db, 'registered_courses', { student: hana._id, course: project.course }, 'Hana Sherif: bachelor project registration');
  }
});

await mongoose.disconnect();

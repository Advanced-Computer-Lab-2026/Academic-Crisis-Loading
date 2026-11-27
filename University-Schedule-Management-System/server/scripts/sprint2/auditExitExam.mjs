// // Read-only: runs the advisor exit-exam eligibility check (same steps as routes/advisors.js) for every advising student.
// //   node scripts/sprint2/auditExitExam.mjs
// import 'dotenv/config';
// import mongoose from 'mongoose';
// import { Term } from '../../src/models/Term.js';
// import { StudentCourse } from '../../src/models/StudentCourse.js';
// import { Course } from '../../src/models/Course.js';
// import { codeKey } from '../../src/services/advisorPolicy.js';
// import { termLimits, assessExitExamPlacement } from '../../src/services/graduationPlanService.js';

// await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
// const db = mongoose.connection.db;
// const terms = await Term.find({ season: { $in: ['Winter', 'Spring', 'Summer'] }, termStart: { $gt: new Date() } }).sort({ termStart: 1 }).lean();
// const nextTerms = ['Winter', 'Spring', 'Summer'].map(s => terms.find(t => t.season === s)).filter(Boolean).sort((a, b) => a.termStart - b.termStart);
// console.log('next terms:', nextTerms.map(t => `${t.season} ${t.academicYear}`).join(', '));
// const courses = await Course.find().lean();
// for (const s of await db.collection('users').find({ studentType: 'advising' }).toArray()) {
//   s.standardCreditHours ??= 34;
//   const records = await StudentCourse.find({ student: s._id }).populate('course').lean();
//   const recordPassed = new Set(records.filter(r => r.status === 'passed').map(r => codeKey(r.course?.code)));
//   const recordUnpassed = new Set(records.filter(r => r.status !== 'passed').map(r => codeKey(r.course?.code)));
//   const history = s.completedCourses?.length ? s.completedCourses : s.academicHistory?.completedCourses || [];
//   const completed = [...history.filter(c => { const key = codeKey(c.code || c.courseCode); return recordPassed.has(key) || (!recordUnpassed.has(key) && !['F', 'FAIL', 'FAILED', 'UNATTENDED'].includes(String(c.grade || c.status || '').trim().toUpperCase())); }).map(c => c.code || c.courseCode), ...records.filter(r => r.status === 'passed').map(r => r.course?.code)].filter(Boolean);
//   const passed = new Set(completed.map(codeKey));
//   const remainingMap = new Map(((s.remainingCourses?.length ? s.remainingCourses : s.academicHistory?.remainingCourses) || []).map(c => [codeKey(c.code || c.courseCode), c]));
//   for (const r of records.filter(r => r.status !== 'passed' && r.course)) remainingMap.set(codeKey(r.course.code), r.course);
//   const remaining = [...remainingMap.values()].filter(c => !passed.has(codeKey(c.code || c.courseCode)));
//   const failed = [...new Map(records.filter(r => r.status === 'failed' && r.course && !passed.has(codeKey(r.course.code))).map(r => [codeKey(r.course.code), r.course])).values()];
//   let verdict = `failed=${failed.length}`;
//   if (failed.length === 1) {
//     const approved = await db.collection('extrahoursrequests').find({ student: s._id, decision: 'approved' }).toArray();
//     try { const a = assessExitExamPlacement(failed[0].code, remaining, completed, courses, nextTerms, termLimits(s, nextTerms, approved, [])); verdict += ` ${failed[0].code} -> ${a.eligible ? 'ELIGIBLE (' + a.evidence.type + ')' : 'not eligible: ' + a.reason}`; }
//     catch (e) { verdict += ` ${failed[0].code} -> error: ${e.message}`; }
//   }
//   console.log(`${s.studentId} ${(s.fullName || '').padEnd(22)} ${s.major} S${s.currentSemester} completed=${completed.length} remaining=${remaining.length} ${verdict}`);
// }
// await mongoose.disconnect();
// Read-only: runs the advisor exit-exam eligibility check (same steps as routes/advisors.js) for every advising student.
//   node scripts/sprint2/auditExitExam.mjs
import 'dotenv/config';
import mongoose from 'mongoose';
import { Term } from '../../src/models/Term.js';
import { StudentCourse } from '../../src/models/StudentCourse.js';
import { Course } from '../../src/models/Course.js';
import { CourseOffering } from '../../src/models/CourseOffering.js';
import { codeKey } from '../../src/services/advisorPolicy.js';
import { termLimits, assessExitExamPlacement } from '../../src/services/graduationPlanService.js';

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const terms = await Term.find({ season: { $in: ['Winter', 'Spring', 'Summer'] }, termStart: { $gt: new Date() } }).sort({ termStart: 1 }).lean();
const nextTerms = ['Winter', 'Spring', 'Summer'].map(s => terms.find(t => t.season === s)).filter(Boolean).sort((a, b) => a.termStart - b.termStart);
console.log('next terms:', nextTerms.map(t => `${t.season} ${t.academicYear}`).join(', '));
const courses = await Course.find().lean();
for (const s of await db.collection('users').find({ studentType: 'advising' }).toArray()) {
  s.standardCreditHours ??= 34;
  const records = await StudentCourse.find({ student: s._id }).populate('course').lean();
  const recordPassed = new Set(records.filter(r => r.status === 'passed').map(r => codeKey(r.course?.code)));
  const recordUnpassed = new Set(records.filter(r => r.status !== 'passed').map(r => codeKey(r.course?.code)));
  const history = s.completedCourses?.length ? s.completedCourses : s.academicHistory?.completedCourses || [];
  const completed = [...history.filter(c => { const key = codeKey(c.code || c.courseCode); return recordPassed.has(key) || (!recordUnpassed.has(key) && !['F', 'FA', 'FF', 'FAIL', 'FAILED', 'UNATTENDED'].includes(String(c.grade || c.status || '').trim().toUpperCase())); }).map(c => c.code || c.courseCode), ...records.filter(r => r.status === 'passed').map(r => r.course?.code)].filter(Boolean);
  const passed = new Set(completed.map(codeKey));
  const remainingMap = new Map(((s.remainingCourses?.length ? s.remainingCourses : s.academicHistory?.remainingCourses) || []).map(c => [codeKey(c.code || c.courseCode), c]));
  for (const r of records.filter(r => r.status !== 'passed' && r.course)) remainingMap.set(codeKey(r.course.code), r.course);
  const remaining = [...remainingMap.values()].filter(c => !passed.has(codeKey(c.code || c.courseCode)));
  const failedMap = new Map(records.filter(r => r.status === 'failed' && r.course && !passed.has(codeKey(r.course.code))).map(r => [codeKey(r.course.code), r.course]));
  for (const c of history.filter(c => ['F', 'FA', 'FF', 'FAIL', 'FAILED'].includes(String(c.grade || c.status || '').trim().toUpperCase()))) {
    const key = codeKey(c.code || c.courseCode);
    if (key && !passed.has(key)) failedMap.set(key, courses.find(course => codeKey(course.code) === key) || c);
  }
  const failed = [...failedMap.values()];
  let verdict = `failed=${failed.length}`;
  if (failed.length === 1) {
    const approved = await db.collection('extrahoursrequests').find({ student: s._id, decision: 'approved' }).toArray();
    const failedCourse = courses.find(course => codeKey(course.code) === codeKey(failed[0].code));
    const offeringYears = [...new Set(nextTerms.flatMap(term => [term.academicYear, String(term.academicYear).replaceAll('-', '/'), String(term.academicYear).replaceAll('/', '-')]))];
    const publishedOfferings = await CourseOffering.find({
      course: failedCourse?._id,
      academicYear: { $in: offeringYears },
      term: { $in: nextTerms.map(term => term.season) },
      status: 'published'
    }).select('term').lean();
    const offeringOverrides = new Map([[codeKey(failed[0].code), publishedOfferings.map(offering => offering.term)]]);
    try { const a = assessExitExamPlacement(failed[0].code, remaining, completed, courses, nextTerms, termLimits(s, nextTerms, approved, []), { offeringOverrides }); verdict += ` ${failed[0].code} -> ${a.eligible ? 'ELIGIBLE (' + a.evidence.type + ')' : 'not eligible: ' + a.reason}`; }
    catch (e) { verdict += ` ${failed[0].code} -> error: ${e.message}`; }
  }
  console.log(`${s.studentId} ${(s.fullName || '').padEnd(22)} ${s.major} S${s.currentSemester} completed=${completed.length} remaining=${remaining.length} ${verdict}`);
}
await mongoose.disconnect();

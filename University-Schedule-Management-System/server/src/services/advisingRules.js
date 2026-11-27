// Shared advising rules: credit-hour allowance and bachelor-project eligibility.

const noSpace = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase();

export const PROBATION_GPA = 3.7; // GUC scale: 3.70 or above is probation
export const PROBATION_FACTOR = 0.75; // probation students get 25% fewer hours
// English courses of the MET / DMET curriculum, including Research Paper Writing.
export const ENGLISH_CODES = ['AS 102', 'SM 101', 'CPS 402', 'RPW 401'];
const FAIL_GRADES = ['F', 'FA', 'FF', 'FAIL', 'FAILED'];
const UNATTENDED_GRADES = ['U', 'UNATTENDED'];
const MAJOR_KEY = { CS: 'CSEN', CSEN: 'CSEN', DMET: 'DMET' };

export const buildCourseIndex = (courses) => new Map(courses.map((c) => [noSpace(c.code), c]));

// Recommended semester of a course for the student's major (falls back to the general one).
export function semesterOfCourse(course, major) {
  if (!course) return null;
  const key = MAJOR_KEY[String(major || '').toUpperCase()];
  const by = course.recommendedSemesterByMajor;
  const value = key && by && by[key] !== undefined ? by[key] : course.recommendedSemester;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/* ---------- credit-hour allowance ---------- */
export function standardAllowance(semester) {
  if (!Number.isFinite(semester)) return null;
  if (semester >= 8) return 24;
  if (semester === 7) return 28;
  if (semester >= 5) return 30;
  if (semester >= 3) return 34;
  return null; // semesters 1-2 have no standard allowance in the rules
}

export function calculateAllowance(student) {
  const semester = Number(student.currentSemester);
  const gpa = student.gpa === null || student.gpa === undefined ? null : Number(student.gpa);
  const isProbation =
    (gpa !== null && Number.isFinite(gpa) && gpa >= PROBATION_GPA) || /probation/i.test(student.academicStanding || '');
  const standard = standardAllowance(semester);
  const creditHourAllowance = standard === null ? null : isProbation ? Math.ceil(standard * PROBATION_FACTOR) : standard;

  let note = '';
  if (standard === null) note = 'No standard allowance is defined for this semester.';
  else if (isProbation) note = `Probation: ${standard} standard hours reduced by 25% (rounded up). Extra hours cannot be added.`;
  return { semester: Number.isFinite(semester) ? semester : null, gpa, isProbation, standardAllowance: standard, creditHourAllowance, canReceiveExtraHours: !isProbation, note };
}

// Course records (studentcourses) of several students as { studentId(_id string) -> [{ code, status }] }.
export async function courseRecordsByStudent(db, studentIds) {
  const ids = studentIds.filter(Boolean);
  const byStudent = new Map(ids.map((id) => [String(id), []]));
  if (!ids.length) return byStudent;
  const rows = await db.collection('studentcourses').find({ student: { $in: ids } }).project({ student: 1, course: 1, status: 1 }).toArray();
  const codes = new Map((await db.collection('courses').find({ _id: { $in: rows.map((r) => r.course) } }).project({ code: 1 }).toArray()).map((c) => [String(c._id), c.code]));
  for (const r of rows) {
    const code = codes.get(String(r.course));
    if (code) byStudent.get(String(r.student))?.push({ code, status: r.status });
  }
  return byStudent;
}

/* ---------- bachelor-project eligibility ---------- */
// Requirement 59: completion of all courses from semesters 1-6 and all English courses including RPW. A student with
// only one or two FAILED courses from semesters 1-6 stays eligible when all English courses are complete.
// Unattended courses (grade U, or a course record marked unattended) and courses not yet taken are not completed.
// records: the student's course records [{ code, status: 'passed' | 'failed' | 'unattended' }] (studentcourses); they
// take precedence over the grades in the profile history, and a passed course always counts as completed.
export function bachelorEligibility(student, courseIndex, records = []) {
  const names = new Map();
  const passed = new Set();
  const failed = new Set();
  const unattended = new Set();

  for (const c of student.completedCourses || []) {
    const code = noSpace(c.code || c.courseCode);
    if (!code) continue;
    names.set(code, c.name || c.title || '');
    const grade = String(c.grade || c.status || '').trim().toUpperCase();
    if (FAIL_GRADES.includes(grade)) failed.add(code);
    else if (UNATTENDED_GRADES.includes(grade)) unattended.add(code);
    else if (grade) passed.add(code);
  }
  for (const r of records) {
    const code = noSpace(r.code);
    if (!code) continue;
    const status = String(r.status || '').toLowerCase();
    if (status === 'passed') passed.add(code);
    else if (status === 'failed') { failed.add(code); unattended.delete(code); }
    else if (status === 'unattended') { unattended.add(code); failed.delete(code); }
  }
  for (const code of passed) { failed.delete(code); unattended.delete(code); } // retaken and passed

  const describe = (code) => {
    const course = courseIndex.get(code);
    return { code: course?.code || code, name: course?.name || names.get(code) || '', semester: semesterOfCourse(course, student.major) };
  };
  const early = (x) => x.semester !== null && x.semester <= 6;

  const failedCourses = [...failed].map(describe).filter(early);

  // Not completed: unattended courses, and remaining courses that were never taken.
  const seen = new Set();
  const unattendedCourses = [];
  const addUnfinished = (code, fallbackName = '') => {
    if (!code || seen.has(code) || failed.has(code) || passed.has(code)) return;
    seen.add(code);
    const info = describe(code);
    if (!info.name) info.name = fallbackName;
    if (early(info)) unattendedCourses.push(info);
  };
  for (const code of unattended) addUnfinished(code);
  for (const r of student.remainingCourses || []) addUnfinished(noSpace(r.code || r.courseCode), r.name || r.title || '');

  const missingEnglish = ENGLISH_CODES.filter((code) => !passed.has(noSpace(code)))
    .map((code) => ({ code, name: courseIndex.get(noSpace(code))?.name || '' }));

  const reasons = [];
  if (missingEnglish.length) reasons.push(`English courses not completed: ${missingEnglish.map((c) => c.code).join(', ')}`);
  if (unattendedCourses.length) reasons.push(`Courses from semesters 1-6 not completed (unattended or not yet taken): ${unattendedCourses.map((c) => c.code).join(', ')}`);
  if (failedCourses.length > 2) reasons.push(`More than two failed courses from semesters 1-6 (${failedCourses.length}): ${failedCourses.map((c) => c.code).join(', ')}`);

  return { eligible: reasons.length === 0, reasons, failedCourses, unattendedCourses, missingEnglish };
}

/* ---------- courses taken with the bachelor project (requirement 60) ---------- */
// A bachelor student may take up to four courses with the project: at most two core courses and two humanities.
// Humanities are German courses, Seminar, Introduction to Management and Project Management; every other course
// counts towards the two core courses. These courses are extra hours and follow the extra-hours approval and payment flow.
export const BACHELOR_MAX_COURSES = 4;
export const BACHELOR_MAX_CORE = 2;
export const BACHELOR_MAX_HUMANITIES = 2;
const HUMANITIES_NAME = /german|seminar|introduction to management|project management/i;
const PROJECT_CODE = process.env.BACHELOR_PROJECT_CODE || '';

export const isProjectCourse = (course) =>
  Boolean(course) && (PROJECT_CODE ? noSpace(course.code) === noSpace(PROJECT_CODE) : /bachelor\s*project/i.test(course.name || course.courseName || ''));
export const isHumanities = (course) =>
  Boolean(course) && (course.courseType === 'huma' || HUMANITIES_NAME.test(course.name || course.courseName || ''));

// Problems with the courses taken together with the project ([] when they are within the limits).
export function bachelorLoadProblems(courses) {
  const others = courses.filter((course) => course && !isProjectCourse(course));
  const humanities = others.filter(isHumanities).length;
  const core = others.length - humanities;
  const problems = [];
  if (others.length > BACHELOR_MAX_COURSES) problems.push(`${others.length} courses (at most ${BACHELOR_MAX_COURSES})`);
  if (core > BACHELOR_MAX_CORE) problems.push(`${core} core courses (at most ${BACHELOR_MAX_CORE})`);
  if (humanities > BACHELOR_MAX_HUMANITIES) problems.push(`${humanities} humanities courses (at most ${BACHELOR_MAX_HUMANITIES})`);
  return { problems, total: others.length, core, humanities };
}

// The student's bachelor project in the draft's term and year (or the project entry of the draft itself), or null.
export async function bachelorProjectInTerm(db, studentId, draft) {
  if (!draft) return null;
  // An entry counts as the project by its flag or by its course (an entry added outside the bachelor-project flow).
  if ((draft.entries || []).some((entry) => entry.isBachelorProject || isProjectCourse(entry))) return { term: draft.term, academicYear: draft.academicYear };
  const year = String(draft.academicYear ?? '').replace('-', '/');
  return db.collection('bachelorprojects').findOne({
    student: studentId, term: draft.term, academicYear: { $in: [year, year.replace('/', '-')] }
  });
}

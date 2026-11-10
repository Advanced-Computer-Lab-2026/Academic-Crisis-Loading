// Shared advising rules: credit-hour allowance and bachelor-project eligibility.

const noSpace = (s) => String(s ?? '').replace(/\s+/g, '').toUpperCase();

export const PROBATION_GPA = 3.7; // GUC scale: 3.70 or above is probation
export const PROBATION_FACTOR = 0.75; // probation students get 25% fewer hours
export const ENGLISH_CODES = ['AS 102', 'CPS 402', 'RPW 401']; // English courses incl. Research Paper Writing
const FAIL_GRADES = ['F', 'U'];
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

/* ---------- bachelor-project eligibility ---------- */
// Eligible when: all English courses (incl. RPW) are passed, every course of semesters 1-6 has been taken,
// and at most two courses of semesters 1-6 are failed.
export function bachelorEligibility(student, courseIndex) {
  const names = new Map();
  const passed = new Set();
  const failed = new Set();

  for (const c of student.completedCourses || []) {
    const code = noSpace(c.code || c.courseCode);
    if (!code) continue;
    names.set(code, c.name || c.title || '');
    const grade = String(c.grade || '').toUpperCase();
    if (FAIL_GRADES.includes(grade)) failed.add(code);
    else if (grade) passed.add(code);
  }
  for (const code of passed) failed.delete(code); // retaken and passed

  const describe = (code) => {
    const course = courseIndex.get(code);
    return { code: course?.code || code, name: course?.name || names.get(code) || '', semester: semesterOfCourse(course, student.major) };
  };
  const early = (x) => x.semester !== null && x.semester <= 6;

  const failedCourses = [...failed].map(describe).filter(early);

  const seen = new Set();
  const unattendedCourses = [];
  for (const r of student.remainingCourses || []) {
    const code = noSpace(r.code || r.courseCode);
    if (!code || seen.has(code) || failed.has(code) || passed.has(code)) continue;
    seen.add(code);
    const info = describe(code);
    if (!info.name) info.name = r.name || r.title || '';
    if (early(info)) unattendedCourses.push(info);
  }

  const missingEnglish = ENGLISH_CODES.filter((code) => !passed.has(noSpace(code)))
    .map((code) => ({ code, name: courseIndex.get(noSpace(code))?.name || '' }));

  const reasons = [];
  if (missingEnglish.length) reasons.push(`English courses not completed: ${missingEnglish.map((c) => c.code).join(', ')}`);
  if (unattendedCourses.length) reasons.push(`Courses from semesters 1-6 not yet taken: ${unattendedCourses.map((c) => c.code).join(', ')}`);
  if (failedCourses.length > 2) reasons.push(`More than two failed courses from semesters 1-6 (${failedCourses.length}): ${failedCourses.map((c) => c.code).join(', ')}`);

  return { eligible: reasons.length === 0, reasons, failedCourses, unattendedCourses, missingEnglish };
}
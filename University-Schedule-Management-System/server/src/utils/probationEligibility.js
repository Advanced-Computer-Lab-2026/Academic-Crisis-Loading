// These are numbered student-progression semesters, not Term seasons or years.
// The caller must identify the completed semester; currentSemester may already
// refer to the next enrolled semester and is deliberately not used as a clock.
export function semesterNumber(value) {
  if (typeof value === 'string' && !/^[1-9]\d*$/.test(value)) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function qualifyingProbationSemester(student, finalizedSemester) {
  const semester = semesterNumber(finalizedSemester);
  if (!semester || student?.role !== 'advising_student' || student.academicStanding !== 'Probation') return null;
  if (!Array.isArray(student.probationHistory) || student.probationHistory.length < 2) return null;

  const seen = new Set();
  const history = [];
  for (const record of student.probationHistory) {
    const number = semesterNumber(record?.semester);
    // Ambiguous, duplicate, or malformed history must be corrected by the
    // finalization workflow, never silently repaired while sending an email.
    if (!number || seen.has(number) || typeof record.academicStanding !== 'string') return null;
    seen.add(number);
    history.push({ semester: number, academicStanding: record.academicStanding });
  }
  history.sort((a, b) => a.semester - b.semester);
  const [previous, latest] = history.slice(-2);
  if (latest.semester !== semester || previous.semester + 1 !== semester) return null;
  return previous.academicStanding === 'Probation' && latest.academicStanding === student.academicStanding
    ? semester : null;
}

export function hasTwoConsecutiveProbationSemesters(student, finalizedSemester) {
  return qualifyingProbationSemester(student, finalizedSemester) !== null;
}

export function latestRecordedProbationSemester(student) {
  if (!Array.isArray(student?.probationHistory) || !student.probationHistory.length) return null;
  const semesters = student.probationHistory.map(record => semesterNumber(record?.semester));
  if (semesters.some(semester => semester === null)) return null;
  return semesters.reduce((latest, semester) => Math.max(latest, semester), 0);
}

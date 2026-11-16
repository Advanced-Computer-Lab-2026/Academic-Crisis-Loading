import { StudentCourse } from '../models/StudentCourse.js';
import { Course } from '../models/Course.js';
import { Term } from '../models/Term.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';

const key = value => String(value ?? '').replace(/\s+/g, '').toUpperCase();
const year = value => String(value ?? '').replace('-', '/');
const codeOf = value => typeof value === 'string' ? value : value?.code || value?.courseCode;
export const removalReasonType = value => ({
  'completed-hours': 'deferral-157-hours',
  'restricted-pair': 'deferral-restricted-courses'
}[value] || value);

// One policy supplies both the disabled UI options and submission validation.
export function evaluateRemovalEligibility({ student, records, courses, terms, drafts = [], approvedRemovalCodes = [], now = new Date() }) {
  const byId = new Map(courses.map(course => [String(course._id), course]));
  const byCode = new Map(courses.map(course => [key(course.code), course]));
  const resolve = value => byCode.get(key(codeOf(value))) || byId.get(String(value?._id || value));
  const statuses = new Map();
  const explicit = new Set(records.map(record => key(resolve(record.course)?.code)).filter(Boolean));
  const history = student.completedCourses?.length ? student.completedCourses : student.academicHistory?.completedCourses || [];
  for (const row of history) {
    const course = resolve(row);
    if (course && !explicit.has(key(course.code))) {
      statuses.set(key(course.code), { course, status: /^(F|FAIL|FAILED)$/i.test(row.grade || row.status || '') ? 'failed' : 'passed' });
    }
  }
  for (const [field, status] of [['failedCourses', 'failed'], ['unattendedCourses', 'unattended']]) {
    for (const item of student[field] || []) {
      const course = resolve(item);
      if (course && !explicit.has(key(course.code)) && statuses.get(key(course.code))?.status !== 'passed') statuses.set(key(course.code), { course, status });
    }
  }
  for (const record of records) {
    const course = resolve(record.course);
    if (!course) continue;
    const previous = statuses.get(key(course.code));
    if (previous?.status === 'passed' && record.status !== 'passed') continue;
    statuses.set(key(course.code), { course, status: record.status, removed: record.hasApprovedRemoval === true || previous?.removed });
  }
  const failedCourseCount = [...statuses.values()].filter(row => row.status === 'failed').length;
  const completedHours = Number.isFinite(student.completedHours) ? student.completedHours
    : Number.isFinite(student.academicHistory?.completedHours) ? student.academicHistory.completedHours : null;
  const restrictedCoursePairs = (Array.isArray(student.restrictedCoursePairs) ? student.restrictedCoursePairs : [])
    .filter(pair => Array.isArray(pair) && pair.length === 2 && new Set(pair.map(key)).size === 2 && pair.every(code => /^(CS[A-Z]*|MATH|PHYS[A-Z]*)\d/.test(key(code))))
    .map(pair => pair.map(code => byCode.get(key(code))?.code || String(code)));
  const removed = new Set(approvedRemovalCodes.map(key));
  const mandatory = [...statuses.values()].filter(row => ['failed', 'unattended'].includes(row.status) && !row.removed && !removed.has(key(row.course.code)));
  const result = mandatory.map(({ course, status }) => ({
    code: course.code, name: course.name, status,
    terms: terms.map(term => {
      const termDrafts = drafts.filter(draft => year(draft.academicYear) === year(term.academicYear) && draft.term === term.season);
      const scheduled = new Set(termDrafts.flatMap(draft => (draft.entries || []).map(entry => key(entry.courseCode || resolve(entry.course)?.code))));
      // Untagged currentCourses belong only to the term in progress, never an arbitrary future term.
      if (term.termStart && term.termEnd && new Date(term.termStart) <= now && now <= new Date(term.termEnd)) {
        for (const item of student.currentCourses?.length ? student.currentCourses : student.academicHistory?.currentCourses || []) scheduled.add(key(codeOf(item)));
      }
      const pair = restrictedCoursePairs.find(pair => pair.some(code => key(code) === key(course.code)) && pair.every(code => key(code) === key(course.code) || scheduled.has(key(code))));
      const option = (value, label, eligible, explanation) => ({ value, label, eligible, explanation: eligible ? '' : explanation });
      return {
        termId: term._id ? String(term._id) : null, academicYear: term.academicYear, season: term.season,
        reasons: [
          option('first-makeup', 'First makeup eligibility', status === 'failed', 'First makeup applies to a failed course; this course is unattended.'),
          option('second-makeup', 'Second makeup eligibility', status === 'failed' && failedCourseCount >= 1 && failedCourseCount <= 2,
            status !== 'failed' ? 'Second makeup applies only to a failed course.' : `Second makeup requires one or two failed courses; this student has ${failedCourseCount}.`),
          option('deferral-157-hours', 'Completed more than 157 hours', completedHours !== null && completedHours > 157,
            completedHours === null ? 'Completed credit hours are not recorded.' : `Requires more than 157 completed hours; this student has ${completedHours}.`),
          option('deferral-restricted-courses', 'Restricted course pair', Boolean(pair),
            restrictedCoursePairs.length ? 'No restricted partner for this course is scheduled in the selected term.' : 'No restricted CS, Math or Physics course pairs are configured for this student.')
        ]
      };
    })
  }));
  return { failedCourseCount, completedHours, restrictedCoursePairs, firstMakeupEligible: true,
    secondMakeupEligible: failedCourseCount >= 1 && failedCourseCount <= 2, courses: result };
}

export async function loadRemovalEligibility(student, context = {}) {
  const [records, courses, terms, drafts, approved] = await Promise.all([
    context.records || StudentCourse.find({ student: student._id }).populate('course').lean(),
    context.courses || Course.find().lean(),
    context.terms || Term.find().lean(),
    ScheduleDraft.find({ student: student._id }).select('academicYear term entries').lean(),
    MandatoryCourseRemovalRequest.find({ student: student._id, status: 'approved' }).select('course').lean()
  ]);
  // A schedule draft carries a year and season; resolve the actual dates before
  // deciding whether the student's untagged current courses belong to that term.
  const storedTerms = terms.some(term => !term.termStart) ? await Term.find({
    season: { $in: terms.map(term => term.season) },
    academicYear: { $in: [...new Set(terms.flatMap(term => [year(term.academicYear), year(term.academicYear).replace('/', '-')]))] }
  }).lean() : [];
  const resolvedTerms = terms.map(term => ({
    ...storedTerms.find(stored => year(stored.academicYear) === year(term.academicYear) && stored.season === term.season),
    ...term
  }));
  return evaluateRemovalEligibility({ student, records, courses, terms: resolvedTerms, drafts, approvedRemovalCodes: approved.map(request => request.course?.code) });
}

export function checkRemovalReason(eligibility, courseCode, termId, reasonType, termInfo) {
  const course = eligibility.courses.find(course => key(course.code) === key(courseCode));
  if (!course) return 'Course is not mandatory, has already been removed, or has been passed.';
  const term = course.terms.find(term => termId ? term.termId === String(termId)
    : year(term.academicYear) === year(termInfo?.academicYear) && term.season === termInfo?.term);
  if (!term) return 'Choose a valid term before selecting a removal basis.';
  const reason = term.reasons.find(reason => reason.value === removalReasonType(reasonType));
  if (!reason) return 'Choose a removal basis.';
  return reason.eligible ? null : reason.explanation;
}

import GraduationPlan from '../models/GraduationPlan.js';
import { Registration } from '../models/Registration.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import { PROBATION_GPA } from './advisingRules.js';
import { norm, parseSemester, standardAllowance, toOfferingYear } from './advisingScheduleService.js';

// Requirement 83, in one place: the Advisor's request (83) and the Coordinator's approval (87) are checked by the same rules.
// Extra hours are added to the hours the student is registered in, not to the standard allowance (59): total = registered + requested.
// The allowance only sets how far that total may go: 3 hours above it, or 34 for a student graduating within one year.
export const MAX_TOTAL_HOURS = 34;
export const MAX_ABOVE_STANDARD_HOURS = 3;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const recorded = (value) => value !== null && value !== undefined && String(value).trim() !== '';

// What the rules need to know about a student.
export function extraHoursFacts(student, hasAcceptedPlan = false, registeredHours = 0) {
  const semester = parseSemester(student?.currentSemester);
  return {
    academicStanding: recorded(student?.academicStanding) ? student.academicStanding : null,
    gpa: recorded(student?.gpa) && Number.isFinite(Number(student.gpa)) ? Number(student.gpa) : null,
    semester,
    standardAllowance: semester === null ? null : standardAllowance(semester),
    graduatingWithinOneYear: student?.graduatingWithinOneYear === true || hasAcceptedPlan,
    registeredHours
  };
}

// The highest total the student may reach in a term with extra hours.
export function maxTotalHours({ standardAllowance: standard, graduatingWithinOneYear: graduating }) {
  if (graduating) return MAX_TOTAL_HOURS;
  return standard === null ? null : Math.min(MAX_TOTAL_HOURS, standard + MAX_ABOVE_STANDARD_HOURS);
}

// Students whose graduation plan the Coordinator accepted in the last year: acceptance confirms that they can
// complete the remaining requirements within one year (113).
export async function studentsWithAcceptedPlan(studentIds) {
  const ids = [...new Set(studentIds.filter(Boolean).map(String))];
  if (!ids.length) return new Set();
  const plans = await GraduationPlan.find({ student: { $in: ids }, status: 'approved', decidedAt: { $gte: new Date(Date.now() - YEAR_MS) } }).select('student').lean();
  return new Set(plans.map((plan) => String(plan.student)));
}

// The hours each request { student, term, courses } is added to: the student's registered courses together with the
// draft schedule of the requested term. Left out are courses that only belong to another term's schedule, and the
// requested courses themselves (they are the extra hours). Returns one number per request.
export async function registeredHoursFor(requests) {
  const ids = [...new Set(requests.map((r) => String(r.student ?? '')).filter(Boolean))];
  if (!ids.length) return requests.map(() => 0);
  const [registrations, drafts] = await Promise.all([
    Registration.find({ student: { $in: ids }, $or: [{ isFailed: { $ne: true } }, { advisorApproved: true }] }).populate('course', 'code creditHours').lean(),
    ScheduleDraft.find({ student: { $in: ids } }).select('student academicYear term entries').lean()
  ]);
  return requests.map(({ student, term, courses }) => {
    const own = (row) => String(row.student) === String(student);
    const inTerm = (d) => d.term === term?.season && toOfferingYear(d.academicYear) === toOfferingYear(term?.academicYear);
    const mine = drafts.filter(own);
    const here = new Map(mine.filter(inTerm).flatMap((d) => d.entries ?? []).map((e) => [norm(e.courseCode), Number(e.creditHours) || 0]));
    const elsewhere = new Set(mine.filter((d) => !inTerm(d)).flatMap((d) => d.entries ?? []).map((e) => norm(e.courseCode)));
    const hours = new Map(here);
    for (const { course } of registrations.filter(own)) {
      if (course && !here.has(norm(course.code)) && !elsewhere.has(norm(course.code))) hours.set(norm(course.code), Number(course.creditHours) || 0);
    }
    for (const c of courses ?? []) hours.delete(norm(c.code));
    return [...hours.values()].reduce((total, n) => total + n, 0);
  });
}

export async function loadExtraHoursFacts(student, request) {
  const [plans, [registeredHours]] = await Promise.all([
    studentsWithAcceptedPlan([student._id]),
    request ? registeredHoursFor([{ ...request, student: student._id }]) : [0]
  ]);
  return extraHoursFacts(student, plans.has(String(student._id)), registeredHours);
}

// requireFullAllowance: extra hours exist only on top of a full standard allowance; while the term's schedule
// is below it, courses are added to the schedule directly. Courses taken with the bachelor project are extra
// hours by definition (requirement 60), so that flow passes false.
export function evaluateExtraHours(facts, requestedHours, { requireFullAllowance = true } = {}) {
  const { academicStanding, gpa, standardAllowance: standard, graduatingWithinOneYear: graduating, registeredHours = 0 } = facts;
  const probation = /probation/i.test(academicStanding ?? '') || (gpa !== null && gpa >= PROBATION_GPA);
  const standingKnown = academicStanding !== null || gpa !== null;
  const total = registeredHours + requestedHours;
  const highest = standard === null ? null : standard + MAX_ABOVE_STANDARD_HOURS;

  const checks = [
    {
      key: 'not-on-probation',
      label: 'Not on academic probation',
      passed: standingKnown && !probation,
      detail: !standingKnown ? 'Academic standing and GPA are not recorded'
        : academicStanding !== null && !(probation && !/probation/i.test(academicStanding)) ? `Academic standing is ${academicStanding}` : `GPA is ${gpa}`
    },
    ...(requireFullAllowance ? [{
      key: 'standard-allowance-reached',
      label: 'Schedule already uses the full standard allowance',
      passed: standard !== null && registeredHours >= standard,
      detail: standard === null ? 'The current semester is not recorded, so the standard allowance is unknown'
        : `${registeredHours} of ${standard} standard hours are scheduled for this term` +
          (registeredHours >= standard ? '' : `; the remaining ${standard - registeredHours} hours are added to the schedule directly, not as extra hours`)
    }] : []),
    {
      key: 'within-max-total-hours',
      label: `Total hours do not exceed ${MAX_TOTAL_HOURS}`,
      passed: total <= MAX_TOTAL_HOURS,
      detail: `${registeredHours} registered + ${requestedHours} requested = ${total} of ${MAX_TOTAL_HOURS} maximum`
    },
    graduating
      ? {
          key: 'within-allowed-extra-hours',
          label: 'Extra hours within the allowed limit',
          passed: total <= MAX_TOTAL_HOURS,
          detail: `Graduating within one year: limited only by the ${MAX_TOTAL_HOURS}-hour maximum`
        }
      : {
          key: 'within-allowed-extra-hours',
          label: `At most ${MAX_ABOVE_STANDARD_HOURS} hours above the standard allowance`,
          passed: highest !== null && total <= highest,
          detail: highest === null ? 'The current semester is not recorded, so the standard allowance is unknown'
            : `Not graduating within one year: total of ${total} hours, at most ${highest} allowed (${standard} standard + ${MAX_ABOVE_STANDARD_HOURS})`
        }
  ];
  // The limit for a graduating student is the total itself: one message is enough.
  const problems = checks
    .filter((check) => !check.passed && !(graduating && check.key === 'within-allowed-extra-hours'))
    .map((check) => `${check.label}: ${check.detail}.`);

  return { eligible: problems.length === 0, problems, checks, standardAllowance: standard, graduatingWithinOneYear: graduating, registeredHours, requestedHours, totalHoursAfter: total, standing: academicStanding };
}

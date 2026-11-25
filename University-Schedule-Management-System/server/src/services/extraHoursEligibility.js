import GraduationPlan from '../models/GraduationPlan.js';
import { PROBATION_GPA } from './advisingRules.js';
import { parseSemester, standardAllowance } from './advisingScheduleService.js';

// Requirement 83, in one place: the Advisor's request (83) and the Coordinator's approval (87) are checked by the same rules.
// Extra hours are added on top of the student's standard allowance (59), so the total is allowance + requested hours.
export const MAX_TOTAL_HOURS = 34;
export const MAX_ABOVE_STANDARD_HOURS = 3;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const recorded = (value) => value !== null && value !== undefined && String(value).trim() !== '';

// What the rules need to know about a student.
export function extraHoursFacts(student, hasAcceptedPlan = false) {
  const semester = parseSemester(student?.currentSemester);
  return {
    academicStanding: recorded(student?.academicStanding) ? student.academicStanding : null,
    gpa: recorded(student?.gpa) && Number.isFinite(Number(student.gpa)) ? Number(student.gpa) : null,
    semester,
    standardAllowance: semester === null ? null : standardAllowance(semester),
    graduatingWithinOneYear: student?.graduatingWithinOneYear === true || hasAcceptedPlan
  };
}

// Students whose graduation plan the Coordinator accepted in the last year: acceptance confirms that they can
// complete the remaining requirements within one year (113).
export async function studentsWithAcceptedPlan(studentIds) {
  const ids = [...new Set(studentIds.filter(Boolean).map(String))];
  if (!ids.length) return new Set();
  const plans = await GraduationPlan.find({ student: { $in: ids }, status: 'approved', decidedAt: { $gte: new Date(Date.now() - YEAR_MS) } }).select('student').lean();
  return new Set(plans.map((plan) => String(plan.student)));
}

export async function loadExtraHoursFacts(student) {
  return extraHoursFacts(student, (await studentsWithAcceptedPlan([student._id])).has(String(student._id)));
}

export function evaluateExtraHours(facts, requestedHours) {
  const { academicStanding, gpa, standardAllowance: standard, graduatingWithinOneYear: graduating } = facts;
  const probation = /probation/i.test(academicStanding ?? '') || (gpa !== null && gpa >= PROBATION_GPA);
  const standingKnown = academicStanding !== null || gpa !== null;
  const total = standard === null ? null : standard + requestedHours;
  const sumText = `${standard} standard + ${requestedHours} requested = ${total} of ${MAX_TOTAL_HOURS} maximum`;
  const unknown = 'The current semester is not recorded, so the standard allowance is unknown';

  const checks = [
    {
      key: 'not-on-probation',
      label: 'Not on academic probation',
      passed: standingKnown && !probation,
      detail: !standingKnown ? 'Academic standing and GPA are not recorded'
        : academicStanding !== null && !(probation && !/probation/i.test(academicStanding)) ? `Academic standing is ${academicStanding}` : `GPA is ${gpa}`
    },
    {
      key: 'within-max-total-hours',
      label: `Total hours do not exceed ${MAX_TOTAL_HOURS}`,
      passed: total !== null && total <= MAX_TOTAL_HOURS,
      detail: total === null ? unknown : sumText
    },
    graduating
      ? {
          key: 'within-allowed-extra-hours',
          label: 'Extra hours within the allowed limit',
          passed: total !== null && total <= MAX_TOTAL_HOURS,
          detail: `Graduating within one year: limited only by the ${MAX_TOTAL_HOURS}-hour maximum`
        }
      : {
          key: 'within-allowed-extra-hours',
          label: `At most ${MAX_ABOVE_STANDARD_HOURS} hours above the standard allowance`,
          passed: requestedHours <= MAX_ABOVE_STANDARD_HOURS,
          detail: `Not graduating within one year: ${requestedHours} of ${MAX_ABOVE_STANDARD_HOURS} extra hours allowed`
        }
  ];
  // The limit for a graduating student is the total itself: one message is enough.
  const problems = checks
    .filter((check) => !check.passed && !(graduating && check.key === 'within-allowed-extra-hours'))
    .map((check) => `${check.label}: ${check.detail}.`);

  return { eligible: problems.length === 0, problems, checks, standardAllowance: standard, graduatingWithinOneYear: graduating, requestedHours, totalHoursAfter: total, standing: academicStanding };
}

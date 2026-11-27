// Requirement 60: the courses a bachelor student takes with the project are extra hours and follow the extra-hours
// approval and payment flow. This keeps one pending extra-hours request (the same kind of record as an Advisor's
// request, so the Coordinator decides it and the student pays or defers it as usual) listing every course taken with
// the project that no approved request of that term already covers. It is created when the project is added and is
// updated whenever the courses of that term change; when nothing is left to cover, the pending request is withdrawn.
import mongoose from 'mongoose';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { loadExtraHoursFacts, evaluateExtraHours } from './extraHoursEligibility.js';
import { notifyCoordinators, COORDINATOR_NOTIFICATION_TYPES } from './notificationService.js';
import { isProjectCourse } from './advisingRules.js';

export const BACHELOR_SOURCE = 'bachelor-project';
const RATE = { new: 800, repeated: 1000 };
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const yearVariants = (year) => { const slash = String(year ?? '').replace('-', '/'); return [slash, slash.replace('/', '-')]; };
const FAIL_GRADES = ['F', 'FA', 'FF', 'FAIL', 'FAILED'];

// studentId: the student's _id; season / academicYear: the project's term; courseIds: the student's courses of that term
// (the project itself is ignored); actorId: who changed the courses (used when the student has no assigned advisor).
export async function syncBachelorExtraHours({ studentId, season, academicYear, courseIds, actorId }) {
  const db = mongoose.connection.db;
  const student = await db.collection('users').findOne({ _id: studentId });
  if (!student) return { action: 'none' };
  const termDoc = await db.collection('terms').findOne({ season, academicYear: { $in: yearVariants(academicYear) } });
  const term = { season, academicYear: termDoc?.academicYear || String(academicYear) };

  const ids = [...new Set((courseIds || []).map(String))].filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id));
  const courses = (await db.collection('courses').find({ _id: { $in: ids } }).toArray()).filter((course) => !isProjectCourse(course));

  const requests = await ExtraHoursRequest.find({ student: studentId, 'term.season': season, 'term.academicYear': { $in: yearVariants(academicYear) } }).lean();
  const isAuto = (request) => request.eligibility?.source === BACHELOR_SOURCE;
  const live = (request) => !['cancelled', 'refunded'].includes(request.settlementStatus);
  // Covered: approved requests (paid, deferred or awaiting the student's choice) and other pending requests.
  const covered = new Set(requests
    .filter((request) => live(request) && (request.decision === 'approved' || (request.decision === 'pending' && !isAuto(request))))
    .flatMap((request) => (request.courses || []).map((course) => norm(course.code))));
  const auto = requests.find((request) => request.decision === 'pending' && isAuto(request));
  const needed = courses.filter((course) => !covered.has(norm(course.code)));

  if (!needed.length) {
    if (auto) await ExtraHoursRequest.updateOne({ _id: auto._id }, { $set: { decision: 'withdrawn', decisionNote: 'No courses left to cover: every course taken with the bachelor project is already covered.' } });
    return { action: auto ? 'withdrawn' : 'none' };
  }

  // A course the student failed before is a repeated course (EGP 1,000 an hour); otherwise it is new (EGP 800).
  const failedRecords = await db.collection('studentcourses').find({ student: studentId, status: 'failed' }).project({ course: 1 }).toArray();
  const failed = new Set([
    ...(await db.collection('courses').find({ _id: { $in: failedRecords.map((r) => r.course) } }).project({ code: 1 }).toArray()).map((c) => norm(c.code)),
    ...(student.completedCourses || []).filter((c) => FAIL_GRADES.includes(String(c.grade || '').toUpperCase())).map((c) => norm(c.code || c.courseCode))
  ]);
  const items = needed.map((course) => ({ code: course.code, name: course.name, kind: failed.has(norm(course.code)) ? 'repeated' : 'new', hours: Number(course.creditHours) || 0 }));
  const requestedHours = items.reduce((total, item) => total + item.hours, 0);

  const facts = await loadExtraHoursFacts(student, { term, courses: items });
  const result = evaluateExtraHours(facts, requestedHours, { requireFullAllowance: false });
  const eligibility = {
    source: BACHELOR_SOURCE,
    note: 'Courses taken with the bachelor project are extra hours (requirement 60).',
    eligible: result.eligible,
    standardAllowance: result.standardAllowance,
    graduatingWithinOneYear: result.graduatingWithinOneYear,
    registeredHours: result.registeredHours,
    requestedHours,
    totalHoursAfter: result.totalHoursAfter,
    checks: result.checks,
    problems: result.problems || []
  };
  const cost = {
    currency: 'EGP',
    total: items.reduce((total, item) => total + item.hours * RATE[item.kind], 0),
    items: items.map((item) => ({ code: item.code, kind: item.kind, hours: item.hours, ratePerHour: RATE[item.kind], amount: item.hours * RATE[item.kind] }))
  };
  const reason = `Courses taken with the bachelor project (${season} ${term.academicYear}) are extra hours: ${items.map((item) => item.code).join(', ')}.`;
  const who = `${student.fullName || student.name || 'Student'} (${student.studentId || ''})`;

  if (auto) {
    await ExtraHoursRequest.updateOne({ _id: auto._id }, { $set: { courses: items, eligibility, cost, reason } });
    await notifyCoordinators({ type: COORDINATOR_NOTIFICATION_TYPES.EXTRA_HOURS, title: 'Extra-hours request updated', message: `The bachelor-project extra hours of ${who} changed: ${requestedHours} hours (${items.map((item) => item.code).join(', ')}).` });
    return { action: 'updated', requestId: auto._id, requestedHours };
  }
  const created = await ExtraHoursRequest.create({
    student: studentId,
    advisor: student.assignedAdvisor || actorId,
    term,
    reason,
    courses: items,
    eligibility,
    cost,
    decision: 'pending',
    settlementStatus: 'unpaid',
    submittedAt: new Date()
  });
  await notifyCoordinators({ type: COORDINATOR_NOTIFICATION_TYPES.EXTRA_HOURS, title: 'Extra-hours request', message: `Bachelor project: extra-hours request for ${who}: ${requestedHours} hours (${items.map((item) => item.code).join(', ')}).` });
  return { action: 'created', requestId: created._id, requestedHours };
}

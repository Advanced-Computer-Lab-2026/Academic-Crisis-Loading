import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import StudentProfile from '../src/models/Student.js';
import { StudentCourse } from '../src/models/StudentCourse.js';
import { Course } from '../src/models/Course.js';
import { Term } from '../src/models/Term.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { Registration } from '../src/models/Registration.js';
import Removal from '../src/models/MandatoryCourseRemovalRequest.js';
import { AdvisorRequest, ExtraHoursRecord, ExitExamRequest, GraduationPlan } from '../src/models/AdvisorRequest.js';
import { evaluateRemovalEligibility, checkRemovalReason } from '../src/services/mandatoryRemovalPolicy.js';
import { createRemovalRequest } from '../src/services/advisingScheduleService.js';
import { buildFilter } from '../src/controllers/coordinatorRemovalRequestController.js';

const advisorId = 'a'.repeat(24), studentId = 'b'.repeat(24), termId = 'c'.repeat(24);
const courses = ['CSEN 101', 'CSEN 201', 'MATH 101', 'PHYS 101', 'ELCT 201'].map((code, index) => ({
  _id: String(index + 1).repeat(24), code, name: code, creditHours: 4
}));
const terms = [{ _id: termId, academicYear: '2026-2027', season: 'Spring', termStart: new Date('2027-02-01'), termEnd: new Date('2027-06-01') }];
const failed = count => courses.slice(0, count).map(course => ({ course, status: 'failed' }));
const evaluate = (overrides = {}) => evaluateRemovalEligibility({ student: { completedHours: 157 }, records: failed(1), courses, terms, ...overrides });
const allowed = (result, reason, code = 'CSEN 101') => !checkRemovalReason(result, code, termId, reason);

describe('Mandatory course removal policy', () => {
  it('always allows first makeup for a failed course, including more than two failures', () => {
    assert.equal(allowed(evaluate({ records: failed(4) }), 'first-makeup'), true);
  });
  it('allows second makeup for one or two unique failures, not three', () => {
    for (const count of [1, 2, 3]) assert.equal(allowed(evaluate({ records: failed(count) }), 'second-makeup'), count <= 2);
    const repeated = evaluate({ records: [...failed(2), ...failed(2)] });
    assert.equal(repeated.failedCourseCount, 2);
    assert.equal(allowed(repeated, 'second-makeup'), true);
  });
  it('does not grant makeup removal for unattended or passed courses', () => {
    const result = evaluate({ records: [{ course: courses[0], status: 'unattended' }] });
    assert.equal(allowed(result, 'first-makeup'), false);
    assert.equal(allowed(result, 'second-makeup'), false);
    assert.equal(evaluate({ records: [...failed(1), { course: courses[0], status: 'passed' }] }).courses.length, 0);
  });
  it('requires strictly more than 157 completed hours and accepts the stored history fallback', () => {
    assert.equal(allowed(evaluate(), 'deferral-157-hours'), false);
    assert.equal(allowed(evaluate({ student: { completedHours: 158 } }), 'completed-hours'), true);
    assert.equal(allowed(evaluate({ student: { academicHistory: { completedHours: 158 } } }), 'deferral-157-hours'), true);
    assert.equal(allowed(evaluate({ student: {} }), 'deferral-157-hours'), false);
  });
  it('requires a configured CS, Math or Physics pair with a partner in the selected term', () => {
    const student = { restrictedCoursePairs: [['CSEN 101', 'MATH 101']] };
    const drafts = [{ academicYear: '2026/2027', term: 'Spring', entries: [{ courseCode: 'MATH 101' }] }];
    assert.equal(allowed(evaluate({ student, drafts }), 'restricted-pair'), true);
    assert.equal(allowed(evaluate({ student }), 'restricted-pair'), false);
    assert.equal(allowed(evaluate({ student, drafts: [{ ...drafts[0], term: 'Winter' }] }), 'restricted-pair'), false);
    assert.equal(allowed(evaluate({ student: {}, drafts }), 'restricted-pair'), false);
    assert.equal(allowed(evaluate({ student: { restrictedCoursePairs: [['CSEN 101', 'ELCT 201']] }, drafts: [{ ...drafts[0], entries: [{ courseCode: 'ELCT 201' }] }] }), 'restricted-pair'), false);
  });
  it('does not assume current courses are scheduled in a future term', () => {
    const student = { restrictedCoursePairs: [['CSEN 101', 'MATH 101']], currentCourses: [{ code: 'MATH 101' }] };
    assert.equal(allowed(evaluate({ student, now: new Date('2026-11-16') }), 'restricted-pair'), false);
    assert.equal(allowed(evaluate({ student, now: new Date('2027-03-01') }), 'restricted-pair'), true);
  });
  it('rejects already removed courses, unknown reasons, missing terms and missing courses', () => {
    assert.equal(evaluate({ approvedRemovalCodes: ['csen101'] }).courses.length, 0);
    assert.equal(evaluate({ records: [{ ...failed(1)[0], hasApprovedRemoval: true }] }).courses.length, 0);
    assert.equal(allowed(evaluate(), undefined), false);
    assert.equal(allowed(evaluate(), 'unoffered'), false);
    assert.ok(checkRemovalReason(evaluate(), 'CSEN 101', 'd'.repeat(24), 'first-makeup'));
    assert.ok(checkRemovalReason(evaluate(), 'MATH 101', termId, 'first-makeup'));
  });
  it('keeps a coordinator deep link restricted to its student and rejects malformed scopes', () => {
    assert.equal(buildFilter({ student: studentId }).match.student, studentId);
    assert.ok(buildFilter({ student: { $ne: null } }).error);
  });
});

const chain = data => ({ select() { return this; }, sort() { return this; }, populate() { return this; }, lean: async () => data });
describe('Removal API validation and student-specific history authorization', () => {
  let server, base, student, records, drafts, created, originalDb, historyFilters;
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await new Promise(resolve => server.close(resolve)); });
  beforeEach(() => {
    student = { _id: studentId, role: 'advising_student', studentType: 'advising', assignedAdvisor: advisorId, completedHours: 157, completedCourses: [], remainingCourses: [] };
    records = failed(3); drafts = []; created = []; historyFilters = [];
    originalDb = mongoose.connection.db;
    mongoose.connection.db = { collection: () => ({ findOne: async filter => ({ _id: filter._id, role: String(filter._id) === advisorId ? 'advisor' : 'coordinator' }) }) };
    mock.method(User, 'findById', async () => ({ _id: advisorId, role: 'advisor', isActive: true, isAdvisingAdvisor: true }));
    mock.method(User, 'findOne', () => chain(student));
    mock.method(User, 'find', () => chain([]));
    mock.method(StudentProfile, 'findOne', async () => student);
    mock.method(Term, 'find', () => chain(terms));
    mock.method(StudentCourse, 'find', () => chain(records));
    mock.method(Course, 'find', () => chain(courses));
    mock.method(Registration, 'find', () => chain([]));
    mock.method(ScheduleDraft, 'find', () => chain(drafts));
    mock.method(Removal, 'find', filter => {
      historyFilters.push(filter);
      if (filter.status === 'approved') return chain([]);
      const all = [advisorId, 'e'.repeat(24)].map((advisor, index) => ({ _id: String(index + 7).repeat(24), student: studentId, advisor: { _id: advisor, name: 'Advisor' }, course: { code: 'CSEN 101' }, status: 'pending' }));
      return chain(all.filter(request => !filter.advisor || request.advisor._id === String(filter.advisor)));
    });
    mock.method(Removal, 'exists', async () => false);
    mock.method(Removal, 'findOne', () => chain(null));
    mock.method(Removal, 'create', async data => { created.push(data); return { toObject: () => data }; });
  });
  afterEach(() => { mock.restoreAll(); mongoose.connection.db = originalDb; });
  async function request(route, body, actor = advisorId, token = true) {
    const response = await fetch(base + route, { method: body ? 'POST' : 'GET', headers: {
      ...(token ? { Authorization: 'Bearer ' + jwt.sign({ id: actor }, process.env.JWT_SECRET || 'supersecretkey123') } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  const submission = reasonType => ({ type: 'mandatory-removal', term: termId, courseCode: 'CSEN 101', reasonType, reason: 'Incorrect mandatory designation.' });
  const submitPath = `/api/advisors/students/${studentId}/sprint2/requests`;
  it('rejects forged inapplicable reasons on the server', async () => {
    for (const reason of ['second-makeup', 'completed-hours', 'restricted-pair']) assert.equal((await request(submitPath, submission(reason))).status, 400);
    assert.equal(created.length, 0);
  });
  it('provides the same course-specific eligibility and student facts in the workspace', async () => {
    for (const model of [AdvisorRequest, ExtraHoursRecord, ExitExamRequest, GraduationPlan]) mock.method(model, 'find', () => chain([]));
    const result = await request(`/api/advisors/students/${studentId}/sprint2/workspace`);
    assert.equal(result.status, 200);
    assert.equal(result.body.removalEligibility.failedCourseCount, 3);
    assert.equal(result.body.removalEligibility.completedHours, 157);
    const reasons = result.body.removalEligibility.courses[0].terms[0].reasons;
    assert.equal(reasons.find(reason => reason.value === 'first-makeup').eligible, true);
    assert.equal(reasons.find(reason => reason.value === 'second-makeup').eligible, false);
    assert.equal(reasons.find(reason => reason.value === 'deferral-157-hours').eligible, false);
  });
  it('persists canonical reason values and the chosen term for eligible requests', async () => {
    student.completedHours = 158;
    assert.equal((await request(submitPath, submission('completed-hours'))).status, 201);
    assert.equal(created[0].reasonType, 'deferral-157-hours');
    assert.deepEqual(created[0].term, { academicYear: '2026-2027', season: 'Spring' });
  });
  it('allows first makeup despite three failed courses', async () => {
    assert.equal((await request(submitPath, submission('first-makeup'))).status, 201);
  });
  it('also rejects inapplicable reasons through the schedule-builder submission service', async () => {
    for (const reasonType of ['second-makeup', 'deferral-157-hours', 'deferral-restricted-courses', undefined]) {
      const result = await createRemovalRequest({ course: courses[0], student, draft: { academicYear: '2026/2027', term: 'Spring' }, actor: { _id: advisorId }, reason: 'A proposed removal.', reasonType });
      assert.equal(result.error.status, 400);
    }
    assert.equal(created.length, 0);
  });
  it('stores the validated reason through the schedule-builder path too', async () => {
    student.completedHours = 158;
    const result = await createRemovalRequest({ course: courses[0], student, draft: { academicYear: '2026/2027', term: 'Spring' }, actor: { _id: advisorId }, reason: 'Defer this mandatory course.', reasonType: 'deferral-157-hours' });
    assert.equal(result.error, undefined);
    assert.equal(created[0].reasonType, 'deferral-157-hours');
    assert.equal(created[0].courseStatus, 'failed');
  });
  it('returns only the signed-in advisor’s requests and ignores a forged advisor parameter', async () => {
    const result = await request(`/api/advising-schedules/students/${studentId}/removal-requests?advisor=${'e'.repeat(24)}`);
    assert.equal(result.status, 200); assert.equal(result.body.requests.length, 1);
    assert.equal(String(historyFilters.at(-1).advisor), advisorId);
    assert.equal(String(historyFilters.at(-1).student), studentId);
  });
  it('allows coordinators to see all requests for the selected student', async () => {
    const result = await request(`/api/advising-schedules/students/${studentId}/removal-requests`, undefined, 'f'.repeat(24));
    assert.equal(result.status, 200); assert.equal(result.body.requests.length, 2);
    assert.equal(historyFilters.at(-1).advisor, undefined);
  });
  it('does not allow anonymous history access through viewerId', async () => {
    assert.equal((await request(`/api/advising-schedules/students/${studentId}/removal-requests?viewerId=${advisorId}`, undefined, advisorId, false)).status, 401);
  });
});

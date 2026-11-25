import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Request from '../src/models/ExtraHoursRequest.js';
import Finance from '../src/models/Extrahoursfinancialrecord.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { Notification } from '../src/models/Notification.js';
import { evaluateExtraHours, extraHoursFacts } from '../src/services/extraHoursEligibility.js';

const id = (value) => value.repeat(24);
const student = (patch = {}) => ({ _id: id('1'), fullName: 'Student', studentId: '55-12345', gpa: 2.4, academicStanding: 'Good Academic Standing', currentSemester: '5', ...patch });
const course = (hours, kind = 'new') => ({ code: `C${hours}`, kind, hours });
// As the advisor route stored it before the fix: allowance 34 for everyone, total counted from the registered hours.
function request(courses, patch = {}) {
  const items = courses.map((c) => { const ratePerHour = c.kind === 'repeated' ? 1000 : 800; return { ...c, ratePerHour, amount: c.hours * ratePerHour }; });
  const requestedHours = courses.reduce((n, c) => n + c.hours, 0);
  return { _id: id('3'), student: id('1'), advisor: id('2'), term: { season: 'Winter', academicYear: '2026/2027' }, courses,
    eligibility: { eligible: true, standardAllowance: 34, graduatingWithinOneYear: false, requestedHours, totalHoursAfter: 20 + requestedHours },
    cost: { currency: 'EGP', items, total: items.reduce((n, i) => n + i.amount, 0) }, decision: 'pending', settlementStatus: 'unpaid', submittedAt: new Date(), ...patch };
}
const query = (value) => ({ select() { return this; }, sort() { return this; }, lean: async () => structuredClone(value), then: (yes, no) => Promise.resolve(structuredClone(value)).then(yes, no) });

describe('Extra-hours rules (requirement 83)', () => {
  const check = (patch, hours, plan) => evaluateExtraHours(extraHoursFacts(student(patch), plan), hours);
  it('uses the allowance of the semester, not one number for everyone', () => {
    for (const [semester, standard] of [['3', 34], ['4', 34], ['5', 30], ['6th', 30], ['7', 28], ['8', 24], ['10', 24]]) assert.equal(check({ currentSemester: semester }, 1).standardAllowance, standard);
  });
  it('allows at most three hours above the allowance before the last year', () => {
    assert.equal(check({}, 3).eligible, true);
    assert.equal(check({}, 3).totalHoursAfter, 33);
    assert.equal(check({}, 4).eligible, false);
    assert.equal(check({ currentSemester: '9' }, 4).eligible, false);
  });
  it('allows up to 34 hours in the last year', () => {
    assert.equal(check({ currentSemester: '9', graduatingWithinOneYear: true }, 10).eligible, true);
    assert.equal(check({ currentSemester: '9', graduatingWithinOneYear: true }, 11).eligible, false);
    assert.equal(check({ currentSemester: '9' }, 10, true).eligible, true); // accepted graduation plan
  });
  it('never exceeds 34 hours', () => assert.equal(check({ currentSemester: '4' }, 1).eligible, false));
  it('refuses probation by standing or by GPA', () => {
    assert.equal(check({ academicStanding: 'Probation' }, 1).eligible, false);
    assert.equal(check({ gpa: 3.7 }, 1).eligible, false);
    assert.equal(check({ gpa: 3.69 }, 1).eligible, true);
  });
  it('needs the semester and the standing', () => {
    assert.equal(check({ currentSemester: undefined }, 1).eligible, false);
    assert.equal(check({ academicStanding: undefined, gpa: undefined }, 1).eligible, false);
    assert.equal(check({ academicStanding: undefined }, 1).eligible, true);
  });
});

describe('Coordinator decision on an extra-hours request (requirement 87)', () => {
  let server, base, row, learner, plans, updates;
  before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api/coordinator/extra-hours-requests`; });
  after(() => new Promise((r) => server.close(r)));
  afterEach(() => mock.restoreAll());
  beforeEach(() => {
    learner = student(); plans = []; updates = []; row = request([course(3)]);
    mock.method(User, 'find', () => query([learner, { _id: id('2'), name: 'Advisor' }]));
    mock.method(User, 'findById', (who) => query(String(who) === id('1') ? { ...learner, role: 'advising-student' } : { _id: who, role: 'coordinator', isActive: true }));
    mock.method(User, 'findOne', () => query(null));
    mock.method(Request, 'find', () => query([row]));
    mock.method(Request, 'findById', () => query(row));
    mock.method(Request, 'aggregate', async () => []);
    mock.method(Request, 'updateOne', async (filter, update) => { updates.push(update.$set); Object.assign(row, update.$set); return { matchedCount: 1 }; });
    mock.method(Finance, 'find', () => query([]));
    mock.method(GraduationPlan, 'find', () => query(plans));
    mock.method(Notification, 'create', async () => ({}));
    mock.method(Notification, 'insertMany', async () => []);
  });
  async function call(path = '', options = {}) {
    const response = await fetch(base + path, { ...options, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt.sign({ id: id('4'), role: 'coordinator' }, process.env.JWT_SECRET || 'supersecretkey123') } });
    return { status: response.status, body: await response.json() };
  }
  const decide = (decision = 'approved', note = '') => call(`/${id('3')}/decision`, { method: 'PATCH', body: JSON.stringify({ decision, note }) });

  it('approves a valid request that was stored with the old figures, and corrects them', async () => {
    const { status, body } = await decide();
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.decision.status, 'approved');
    assert.equal(updates[0].settlementStatus, 'awaiting-choice');
    assert.equal(updates[0].eligibility.standardAllowance, 30);
    assert.equal(updates[0].eligibility.totalHoursAfter, 33);
  });
  it('still refuses what the requirement forbids, with every reason once', async () => {
    row = request([course(4)]);
    const { status, body } = await decide();
    assert.equal(status, 422);
    assert.equal(body.message, 'This request cannot be approved.');
    assert.deepEqual(body.problems, ['At most 3 hours above the standard allowance: Not graduating within one year: 4 of 3 extra hours allowed.']);
    assert.equal(updates.length, 0);
  });
  it('lets a student with an accepted graduation plan go up to 34 hours', async () => {
    row = request([course(4)]); plans = [{ student: id('1') }];
    assert.equal((await decide()).status, 200);
  });
  it('refuses a student who entered probation after the request', async () => {
    learner = student({ academicStanding: 'Probation' });
    assert.equal((await decide()).status, 422);
  });
  it('refuses a changed cost or changed hours', async () => {
    row.cost.total = 1;
    assert.equal((await decide()).status, 422);
    row = request([course(3)]); row.eligibility.requestedHours = 2;
    assert.equal((await decide()).status, 422);
  });
  it('shows the coordinator the checks before deciding', async () => {
    row = request([course(4)]);
    const { body } = await call(`/${id('3')}`);
    assert.equal(body.eligibility.eligible, false);
    assert.equal(body.eligibility.standardAllowance, 30);
    assert.equal(body.eligibility.totalHoursAfter, 34);
    assert.equal(body.eligibility.checks.length, 3);
    assert.equal((await call()).body.requests[0].eligibility.eligible, false);
  });
  it('rejects only with a note', async () => {
    assert.equal((await decide('rejected')).status, 400);
    assert.equal((await decide('rejected', 'No')).status, 200);
    assert.equal(row.eligibility.standardAllowance, 34);
  });
});

describe('Advisor extra-hours request (requirement 83)', () => {
  let server, base, learner, created;
  const chain = (value) => ({ select() { return this; }, populate() { return this; }, sort() { return this; }, lean: async () => value });
  const courses = [{ code: 'A', creditHours: 2 }, { code: 'B', creditHours: 4 }].map((c) => ({ ...c, name: c.code, prerequisites: [], offeringSeasons: ['Winter'] }));
  const terms = [{ _id: id('7'), season: 'Winter', academicYear: '2027-2028', termStart: new Date('2027-01-01') }];
  before(async () => {
    const { default: router } = await import('../src/routes/advisors.js');
    const { default: express } = await import('express');
    const own = express(); own.use(express.json()); own.use('/api/advisors', router);
    server = own.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/api/advisors/students/${id('1')}/sprint2`;
  });
  after(() => new Promise((r) => server.close(r)));
  afterEach(() => mock.restoreAll());
  beforeEach(async () => {
    const [{ Term }, { Course }, { StudentCourse }, { Registration }, { AdvisorRequest }] = await Promise.all(['Term', 'Course', 'StudentCourse', 'Registration', 'AdvisorRequest'].map((name) => import(`../src/models/${name}.js`)));
    created = null;
    learner = student({ role: 'advising_student', assignedAdvisor: id('2'), standardCreditHours: 34, remainingCourses: courses.map((c) => ({ code: c.code })) });
    mock.method(User, 'findById', async () => ({ _id: id('2'), role: 'advisor', isAdvisingAdvisor: true }));
    mock.method(User, 'findOne', () => chain(learner));
    mock.method(User, 'find', () => chain([]));
    mock.method(Term, 'find', () => chain(terms));
    mock.method(Course, 'find', () => chain(courses));
    mock.method(StudentCourse, 'find', () => chain([]));
    mock.method(Registration, 'find', () => chain([{ course: { creditHours: 20 } }]));
    mock.method(GraduationPlan, 'find', () => chain([]));
    mock.method(AdvisorRequest, 'exists', async () => null);
    mock.method(Request, 'exists', async () => null);
    mock.method(Request, 'create', async (value) => { created = value; return { toObject: () => value }; });
  });
  async function submit(codes) {
    const response = await fetch(base + '/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt.sign({ id: id('2') }, process.env.JWT_SECRET || 'supersecretkey123') }, body: JSON.stringify({ type: 'extra-hours', term: id('7'), courses: codes, reason: 'Needed to graduate.' }) });
    return { status: response.status, body: await response.json() };
  }
  it('stores the same figures the approval checks', async () => {
    const { status, body } = await submit(['A']);
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(created.eligibility.standardAllowance, 30);
    assert.equal(created.eligibility.totalHoursAfter, 32);
    assert.equal(created.eligibility.checks.length, 3);
    assert.equal(created.cost.total, 1600);
  });
  it('refuses at once what could never be approved', async () => {
    const { status, body } = await submit(['B']);
    assert.equal(status, 400);
    assert.match(body.message, /4 of 3 extra hours allowed/);
    assert.equal(created, null);
  });
});

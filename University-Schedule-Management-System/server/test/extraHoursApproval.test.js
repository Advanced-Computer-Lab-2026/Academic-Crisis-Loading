import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Request from '../src/models/ExtraHoursRequest.js';
import Finance from '../src/models/Extrahoursfinancialrecord.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { Notification } from '../src/models/Notification.js';
import { Registration } from '../src/models/Registration.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { evaluateExtraHours, extraHoursFacts, registeredHoursFor } from '../src/services/extraHoursEligibility.js';
import { creditSummary } from '../src/services/advisingScheduleService.js';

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
const registered = (hours, code = 'R1') => ({ student: id('1'), course: { code, creditHours: hours } });
const query = (value) => ({ select() { return this; }, populate() { return this; }, sort() { return this; }, lean: async () => structuredClone(value), then: (yes, no) => Promise.resolve(structuredClone(value)).then(yes, no) });

describe('Extra-hours rules (requirement 83)', () => {
  const check = (patch, hours, plan, registeredHours) => evaluateExtraHours(extraHoursFacts(student(patch), plan, registeredHours), hours);
  it('uses the allowance of the semester, not one number for everyone', () => {
    for (const [semester, standard] of [['3', 34], ['4', 34], ['5', 30], ['6th', 30], ['7', 28], ['8', 24], ['10', 24]]) assert.equal(check({ currentSemester: semester }, 1).standardAllowance, standard);
  });
  const byKey = (result, key) => result.checks.find((c) => c.key === key);
  it('allows extra hours only once the schedule uses the full standard allowance', () => {
    const below = check({}, 3, false, 20); // allowance 30, only 20 scheduled
    assert.equal(below.eligible, false);
    assert.match(below.problems.join(), /Schedule already uses the full standard allowance: 20 of 30 standard hours/);
    assert.match(byKey(below, 'standard-allowance-reached').detail, /remaining 10 hours are added to the schedule directly/);
    assert.equal(check({}, 3, false, 30).eligible, true);
    // Courses taken with the bachelor project are extra hours by definition.
    assert.equal(evaluateExtraHours(extraHoursFacts(student(), false, 20), 3, { requireFullAllowance: false }).eligible, true);
  });
  it('adds the request to the registered hours, not to the allowance', () => {
    const result = check({}, 3, false, 30); // allowance 30, registered in 30
    assert.equal(result.eligible, true);
    assert.equal(result.totalHoursAfter, 33);
    assert.equal(result.standardAllowance, 30);
    assert.match(byKey(result, 'within-max-total-hours').detail, /30 registered \+ 3 requested = 33 of 34/);
  });
  it('allows a total of at most three hours above the allowance before the last year', () => {
    assert.equal(check({}, 3, false, 30).eligible, true); // 33
    assert.equal(check({}, 4, false, 30).eligible, false); // 34
    assert.equal(check({ currentSemester: '9' }, 3, false, 24).eligible, true); // 24 + 3
    assert.equal(check({ currentSemester: '9' }, 4, false, 24).eligible, false);
  });
  it('allows up to 34 hours in the last year', () => {
    assert.equal(check({ currentSemester: '9', graduatingWithinOneYear: true }, 10, false, 24).eligible, true);
    assert.equal(check({ currentSemester: '9', graduatingWithinOneYear: true }, 11, false, 24).eligible, false);
    assert.equal(check({ currentSemester: '9' }, 10, true, 24).eligible, true); // accepted graduation plan
  });
  it('never exceeds 34 hours', () => {
    assert.equal(check({ currentSemester: '4', graduatingWithinOneYear: true }, 1, false, 34).eligible, false);
    assert.equal(check({ currentSemester: '4' }, 1, false, 34).eligible, false);
  });
  it('refuses probation by standing or by GPA', () => {
    assert.equal(check({ academicStanding: 'Probation' }, 1, false, 30).eligible, false);
    assert.equal(check({ gpa: 3.7 }, 1, false, 30).eligible, false);
    assert.equal(check({ gpa: 3.69 }, 1, false, 30).eligible, true);
  });
  it('needs the semester and the standing', () => {
    assert.equal(check({ currentSemester: undefined }, 1, false, 30).eligible, false);
    assert.equal(check({ academicStanding: undefined, gpa: undefined }, 1, false, 30).eligible, false);
    assert.equal(check({ academicStanding: undefined }, 1, false, 30).eligible, true);
  });
});

describe('Coordinator decision on an extra-hours request (requirement 87)', () => {
  let server, base, row, learner, plans, updates, registrations;
  before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api/coordinator/extra-hours-requests`; });
  after(() => new Promise((r) => server.close(r)));
  afterEach(() => mock.restoreAll());
  beforeEach(() => {
    learner = student(); plans = []; updates = []; row = request([course(3)]); registrations = [registered(30)];
    mock.method(Registration, 'find', () => query(registrations));
    mock.method(ScheduleDraft, 'find', () => query([]));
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
    assert.deepEqual(body.problems, ['At most 3 hours above the standard allowance: Not graduating within one year: total of 34 hours, at most 33 allowed (30 standard + 3).']);
    assert.equal(updates.length, 0);
  });
  it('lets a student with an accepted graduation plan go up to 34 hours', async () => {
    row = request([course(4)]); plans = [{ student: id('1') }];
    assert.equal((await decide()).status, 200);
  });
  it('counts the hours the student is registered in now', async () => {
    registrations = [registered(30)]; row = request([course(3)]);
    assert.equal((await call(`/${id('3')}`)).body.eligibility.totalHoursAfter, 33);
    assert.equal((await decide()).status, 200);
    assert.equal(updates[0].eligibility.registeredHours, 30);
    row = request([course(3)]); registrations = [registered(31)];
    assert.equal((await decide()).status, 422);
    row = request([course(3)]); registrations = [registered(29)]; // below the allowance: no extra hours
    assert.equal((await decide()).status, 422);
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
    assert.equal(body.eligibility.checks.length, 4);
    assert.equal((await call()).body.requests[0].eligibility.eligible, false);
  });
  it('rejects only with a note', async () => {
    assert.equal((await decide('rejected')).status, 400);
    assert.equal((await decide('rejected', 'No')).status, 200);
    assert.equal(row.eligibility.standardAllowance, 34);
  });
});

describe('Advisor extra-hours request (requirement 83)', () => {
  let server, base, learner, created, registrations;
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
    created = null; registrations = [registered(30)];
    learner = student({ role: 'advising_student', assignedAdvisor: id('2'), standardCreditHours: 34, remainingCourses: courses.map((c) => ({ code: c.code })) });
    mock.method(User, 'findById', async () => ({ _id: id('2'), role: 'advisor', isAdvisingAdvisor: true }));
    mock.method(User, 'findOne', () => chain(learner));
    mock.method(User, 'find', () => chain([]));
    mock.method(Term, 'find', () => chain(terms));
    mock.method(Term, 'findOne', () => chain(null)); // no term in progress
    mock.method(Course, 'find', () => chain(courses));
    mock.method(StudentCourse, 'find', () => chain([]));
    mock.method(Registration, 'find', () => chain(registrations));
    mock.method(ScheduleDraft, 'find', () => chain([]));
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
    assert.equal(created.eligibility.checks.length, 4);
    assert.equal(created.cost.total, 1600);
  });
  it('adds the courses to the registered hours and charges repeated courses as repeated', async () => {
    // Semester 8 (allowance 24) graduating within a year: the full allowance plus both courses stays within 34.
    registrations = [registered(24)]; learner.currentSemester = '8'; learner.graduatingWithinOneYear = true; learner.completedCourses = [{ code: 'A', grade: 'F' }];
    const { status, body } = await submit(['A', 'B']);
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(created.eligibility.totalHoursAfter, 30);
    assert.equal(created.eligibility.registeredHours, 24);
    assert.equal(created.cost.total, 2 * 1000 + 4 * 800);
  });
  it('refuses extra hours while the schedule is below the standard allowance', async () => {
    registrations = [registered(20)];
    const { status, body } = await submit(['A']);
    assert.equal(status, 400);
    assert.match(body.message, /Schedule already uses the full standard allowance: 20 of 30/);
    assert.equal(created, null);
  });
  it('refuses at once what could never be approved', async () => {
    const { status, body } = await submit(['B']);
    assert.equal(status, 400);
    assert.match(body.message, /total of 34 hours, at most 33 allowed/);
    assert.equal(created, null);
  });
});

describe('Registered hours of the requested term', () => {
  afterEach(() => mock.restoreAll());
  const term = { season: 'Winter', academicYear: '2026/2027' };
  const draft = (season, entries) => ({ student: id('1'), term: season, academicYear: '2026/2027', entries });
  it('joins the registered courses with the draft of the term, without other terms or the requested courses', async () => {
    mock.method(Registration, 'find', () => query([registered(10, 'A 1'), registered(4, 'B1'), registered(6, 'C1'), registered(5, 'X1')]));
    mock.method(ScheduleDraft, 'find', () => query([draft('Winter', [{ courseCode: 'B1', creditHours: 4 }, { courseCode: 'D1', creditHours: 2 }]), draft('Spring', [{ courseCode: 'C1', creditHours: 6 }])]));
    const [hours, other] = await registeredHoursFor([{ student: id('1'), term: { season: 'Winter', academicYear: '2026-2027' }, courses: [{ code: 'X 1' }] }, { student: id('9'), term, courses: [] }]);
    assert.equal(hours, 16); // A1 10 + B1 4 + D1 2
    assert.equal(other, 0);
  });
});

describe('Schedule limit with settled extra hours', () => {
  let records, requests, plans;
  afterEach(() => mock.restoreAll());
  beforeEach(() => {
    plans = [];
    requests = [{ _id: id('3'), term: { season: 'Winter', academicYear: '2026-2027' } }];
    records = [{ requestId: id('3'), status: 'Paid', settlementOption: 'pay-now', paymentMethod: 'wallet', transactionReference: 'W-1', courses: [{ courseCode: 'X1', hours: 10 }] }];
    mock.method(Finance, 'find', () => query(records));
    mock.method(Request, 'find', () => query(requests));
    mock.method(GraduationPlan, 'find', () => query(plans));
  });
  const summary = (hours, extra = [], patch = {}) => creditSummary(student(patch), { term: 'Winter', academicYear: '2026/2027', entries: [{ courseCode: 'R1', creditHours: hours }, ...extra] });
  it('adds them to the other courses, not to the allowance', async () => {
    assert.equal((await summary(20)).totalAllowedHours, 30);
    const full = await summary(20, [{ courseCode: 'X 1', creditHours: 10 }]);
    assert.equal(full.totalAllowedHours, 30);
    assert.equal(full.remainingHours, 0);
  });
  it('never goes more than three hours above the allowance, or above 34 in the last year', async () => {
    assert.equal((await summary(30)).totalAllowedHours, 33);
    plans = [{ student: id('1') }];
    assert.equal((await summary(30)).totalAllowedHours, 34);
  });
  it('gives only the hours that were settled', async () => {
    records[0].courses[0].hours = 2;
    assert.equal((await summary(30)).totalAllowedHours, 32);
    assert.equal((await summary(32)).overLimitBy, 0);
    assert.equal((await summary(33)).overLimitBy, 1);
  });
  it('ignores another term, unsettled requests and probation', async () => {
    requests[0].term.season = 'Spring';
    assert.equal((await summary(30)).totalAllowedHours, 30);
    requests[0].term.season = 'Winter'; records[0].transactionReference = null;
    assert.equal((await summary(30)).totalAllowedHours, 30);
    records[0].transactionReference = 'W-1';
    assert.equal((await summary(20, [], { academicStanding: 'Probation' })).totalAllowedHours, 23);
  });
});

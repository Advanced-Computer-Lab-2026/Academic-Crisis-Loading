import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { User } from '../src/models/User.js';

let server;
let baseUrl;
let users;
let previousTestMode;
let previousNodeEnv;
const studentId = '1'.repeat(24);
const firstAdvisorId = '2'.repeat(24);
const secondAdvisorId = '3'.repeat(24);
const assignment = {
  studentEmail: 'test.student@student.guc.edu.eg',
  advisorEmail: 'first.advisor@guc.edu.eg'
};

function matches(user, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some(condition => matches(user, condition));
    if (value instanceof RegExp) return typeof user[key] === 'string' && value.test(user[key]);
    if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(user[key]);
    return (user[key] ?? null) === value;
  });
}

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

async function assign(body = assignment) {
  return request('/api/advisors/assignments', { method: 'POST', body });
}

describe('Requirement 14 advisor assignment and reassignment', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    previousTestMode = process.env.ADVISOR_TEST_MODE;
    previousNodeEnv = process.env.NODE_ENV;
    process.env.ADVISOR_TEST_MODE = 'true';
    process.env.NODE_ENV = 'test';
    users = [
      { _id: studentId, name: 'Test Advising Student', email: assignment.studentEmail,
        password: 'stored-hash', role: 'advising-student', isActive: true,
        schedule: { version: 2, slots: ['existing-slot'] },
        requests: [{ status: 'pending' }], plans: [{ status: 'draft' }],
        academicHistory: [{ course: 'CSEN 102', grade: 'A' }] },
      { _id: firstAdvisorId, name: 'First Advisor', email: assignment.advisorEmail,
        role: 'advisor', isActive: true, isAdvisingAdvisor: true },
      { _id: secondAdvisorId, name: 'Second Advisor', email: 'second.advisor@guc.edu.eg',
        role: 'advisor', isActive: true, isAdvisingAdvisor: true }
    ];
    mock.method(User, 'findOne', async filter => {
      const user = users.find(user => matches(user, filter));
      return user ? structuredClone(user) : null;
    });
    mock.method(User, 'findById', async id => {
      const user = users.find(user => user._id === id.toString());
      return user ? structuredClone(user) : null;
    });
    mock.method(User, 'find', filter => {
      let results = users.filter(user => matches(user, filter)).map(user => structuredClone(user));
      const query = {
        select() { return query; },
        sort() { results.sort((a, b) => a.email.localeCompare(b.email)); return query; },
        limit(count) { return Promise.resolve(results.slice(0, count)); }
      };
      return query;
    });
    mock.method(User, 'findOneAndUpdate', async (filter, update, options) => {
      assert.deepEqual(Object.keys(update).sort(), ['$push', '$set']);
      assert.deepEqual(Object.keys(update.$set), ['assignedAdvisor']);
      assert.deepEqual(Object.keys(update.$push), ['advisorHistory']);
      assert.equal(options.new, true);
      assert.equal(options.runValidators, true);
      const user = users.find(user => matches(user, filter));
      if (!user) return null;
      Object.assign(user, update.$set);
      (user.advisorHistory ||= []).push(update.$push.advisorHistory);
      return structuredClone(user);
    });
  });

  afterEach(() => {
    mock.restoreAll();
    if (previousTestMode === undefined) delete process.env.ADVISOR_TEST_MODE;
    else process.env.ADVISOR_TEST_MODE = previousTestMode;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  it('shows an unassigned student without requiring login', async () => {
    const response = await request(`/api/advisors/assignments?studentEmail=${assignment.studentEmail}`);
    assert.equal(response.status, 200);
    assert.equal(response.body.student.assignedAdvisor, null);
    assert.deepEqual(response.body.student.advisorHistory, []);
    assert.equal('password' in response.body.student, false);
  });

  it('searches advising students by partial name, email and student ID without exposing passwords', async () => {
    users[0].studentId = '64-12345';
    users.push({ _id: '4'.repeat(24), name: 'Test Normal Student',
      email: 'normal@student.guc.edu.eg', role: 'normal-student' });
    for (const q of ['Advising', 'TEST.STUDENT@', '64-12345']) {
      const response = await request(`/api/advisors/students/search?q=${encodeURIComponent(q)}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.students.length, 1);
      assert.equal(response.body.students[0].email, assignment.studentEmail);
      assert.equal('password' in response.body.students[0], false);
    }
    assert.deepEqual((await request('/api/advisors/students/search?q=missing')).body.students, []);
    assert.equal((await request('/api/advisors/students/search')).status, 400);
  });

  it('assigns and reassigns by case-insensitive full advisor name', async () => {
    const first = await assign({ studentEmail: assignment.studentEmail, advisorName: ' first advisor ' });
    assert.equal(first.status, 200);
    assert.equal(first.body.student.assignedAdvisor.email, assignment.advisorEmail);
    const second = await assign({ studentEmail: assignment.studentEmail, advisorName: 'Second Advisor' });
    assert.equal(second.status, 200);
    assert.equal(second.body.student.assignedAdvisor.id, secondAdvisorId);
    assert.equal(second.body.student.advisorHistory.length, 2);
  });

  it('rejects ambiguous advisor names without changing the assignment', async () => {
    users[2].name = users[1].name;
    const response = await assign({ studentEmail: assignment.studentEmail, advisorName: 'First Advisor' });
    assert.equal(response.status, 409);
    assert.match(response.body.message, /advisorEmail/);
    assert.equal(users[0].assignedAdvisor, undefined);
    assert.equal((await assign()).status, 200);
  });

  it('matches literal full names and excludes advisors not in the advising system', async () => {
    assert.equal((await assign({ studentEmail: assignment.studentEmail, advisorName: 'First' })).status, 404);
    assert.equal((await assign({ studentEmail: assignment.studentEmail, advisorName: '.*' })).status, 404);
    users[1].fullName = 'Dr. First (Advisor)';
    delete users[1].name;
    assert.equal((await assign({ studentEmail: assignment.studentEmail,
      advisorName: 'Dr. First (Advisor)' })).status, 200);
    users[2].isAdvisingAdvisor = false;
    assert.equal((await assign({ studentEmail: assignment.studentEmail, advisorName: 'Second Advisor' })).status, 404);
  });

  it('requires exactly one advisor identifier', async () => {
    assert.equal((await assign({ ...assignment, advisorName: 'First Advisor' })).status, 400);
    assert.equal((await assign({ studentEmail: assignment.studentEmail, advisorName: ' ' })).status, 400);
  });

  it('assigns an advisor and saves a dated history entry without changing student data', async () => {
    const previous = structuredClone(users[0]);
    const response = await assign();
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.student.assignedAdvisor, {
      id: firstAdvisorId, name: 'First Advisor', email: assignment.advisorEmail
    });
    assert.equal(users[0].assignedAdvisor, firstAdvisorId);
    assert.equal(users[0].advisorHistory.length, 1);
    const entry = users[0].advisorHistory[0];
    assert.equal(entry.previousAdvisor, null);
    assert.equal(entry.advisor, firstAdvisorId);
    assert.equal(entry.assignedBy, null);
    assert.ok(entry.assignedAt instanceof Date);
    const { assignedAdvisor, advisorHistory, ...preserved } = users[0];
    assert.deepEqual(preserved, previous);
  });

  it('reassigns through PATCH while preserving all earlier advisor history, schedules, requests and plans', async () => {
    await assign();
    const firstEntry = structuredClone(users[0].advisorHistory[0]);
    const previousSchedule = structuredClone(users[0].schedule);
    const previousRequests = structuredClone(users[0].requests);
    const previousPlans = structuredClone(users[0].plans);
    const response = await request('/api/advisors/assignments', {
      method: 'PATCH', body: { studentEmail: assignment.studentEmail, advisorName: users[2].name }
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.student.assignedAdvisor.id, secondAdvisorId);
    assert.deepEqual(users[0].advisorHistory[0], firstEntry);
    assert.equal(users[0].advisorHistory[1].previousAdvisor, firstAdvisorId);
    assert.equal(users[0].advisorHistory[1].advisor, secondAdvisorId);
    assert.deepEqual(users[0].schedule, previousSchedule);
    assert.deepEqual(users[0].requests, previousRequests);
    assert.deepEqual(users[0].plans, previousPlans);
    const lookup = await request(`/api/advisors/assignments?studentEmail=${assignment.studentEmail}`);
    assert.equal(lookup.body.student.assignedAdvisor.id, secondAdvisorId);
    assert.equal(lookup.body.student.advisorHistory.length, 2);
    const duplicate = await request('/api/advisors/assignments', {
      method: 'PATCH', body: { studentEmail: assignment.studentEmail, advisorName: users[2].name }
    });
    assert.equal(duplicate.status, 409);
    assert.equal(users[0].advisorHistory.length, 2);
  });

  it('does not add a history entry when assigning the same advisor again', async () => {
    await assign();
    const response = await assign();
    assert.equal(response.status, 409);
    assert.equal(users[0].advisorHistory.length, 1);
  });

  it('rejects advisors who have not been added through requirement 11', async () => {
    users[1].isAdvisingAdvisor = false;
    const response = await assign();
    assert.equal(response.status, 409);
    assert.equal(users[0].assignedAdvisor, undefined);
    assert.equal(users[0].advisorHistory, undefined);
  });

  it('rejects unknown students and normal students', async () => {
    assert.equal((await assign({ ...assignment, studentEmail: 'missing@student.guc.edu.eg' })).status, 404);
    users[0].role = 'normal-student';
    assert.equal((await assign()).status, 404);
    assert.equal((await request(`/api/advisors/assignments?studentEmail=${assignment.studentEmail}`)).status, 404);
  });

  it('rejects unknown advisors and non-advisor accounts', async () => {
    assert.equal((await assign({ ...assignment, advisorEmail: 'missing@guc.edu.eg' })).status, 404);
    users[1].role = 'coordinator';
    assert.equal((await assign()).status, 404);
  });

  it('validates required fields, email domains and unknown fields', async () => {
    for (const body of [{}, { studentEmail: assignment.studentEmail },
      { ...assignment, studentEmail: 'student@guc.edu.eg' },
      { ...assignment, advisorEmail: 'advisor@student.guc.edu.eg' },
      { ...assignment, advisorEmail: 'advisor@example.com' },
      { ...assignment, schedule: { overwrite: true } }]) {
      assert.equal((await assign(body)).status, 400);
    }
    assert.equal((await request('/api/advisors/assignments')).status, 400);
  });

  it('normalizes email input and supports the team database fullName and advising_student fields', async () => {
    users[0].role = 'advising_student';
    users[0].fullName = users[0].name;
    delete users[0].name;
    users[1].fullName = users[1].name;
    delete users[1].name;
    const response = await assign({
      studentEmail: ` ${assignment.studentEmail.toUpperCase()} `,
      advisorEmail: ` ${assignment.advisorEmail.toUpperCase()} `
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.student.name, 'Test Advising Student');
    assert.equal(response.body.student.assignedAdvisor.name, 'First Advisor');
    assert.equal(users[0].advisorHistory[0].advisorName, 'First Advisor');
  });

  it('retains advisor name and email snapshots when the advisor account later changes', async () => {
    await assign();
    users[1].name = 'Changed Name';
    const response = await request(`/api/advisors/assignments?studentEmail=${assignment.studentEmail}`);
    assert.equal(response.body.student.assignedAdvisor.name, 'Changed Name');
    assert.equal(response.body.student.advisorHistory[0].advisorName, 'First Advisor');
  });

  it('rejects a stale concurrent assignment rather than losing advisor history', async () => {
    let release;
    const barrier = new Promise(resolve => { release = resolve; });
    let reads = 0;
    mock.method(User, 'findOne', async filter => {
      const user = users.find(user => matches(user, filter));
      const result = user ? structuredClone(user) : null;
      if (filter.role?.$in) {
        reads += 1;
        if (reads === 2) release();
        await barrier;
      }
      return result;
    });
    const responses = await Promise.all([
      assign(), assign({ ...assignment, advisorEmail: users[2].email })
    ]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
    assert.equal(users[0].advisorHistory.length, 1);
    assert.equal(users[0].advisorHistory[0].advisor, users[0].assignedAdvisor);
  });

  it('allows anonymous assignment operations regardless of local test mode', async () => {
    process.env.ADVISOR_TEST_MODE = 'false';
    assert.equal((await assign()).status, 200);
    assert.equal((await request(`/api/advisors/assignments?studentEmail=${assignment.studentEmail}`)).status, 200);
  });

  it('validates assignment history with the actual Mongoose schema', async () => {
    const student = new User({
      name: 'Test Student', email: assignment.studentEmail, password: 'stored-hash',
      role: 'advising-student', assignedAdvisor: firstAdvisorId,
      advisorHistory: [{
        previousAdvisor: null, advisor: firstAdvisorId, advisorName: 'First Advisor',
        advisorEmail: assignment.advisorEmail, assignedAt: new Date(), assignedBy: null
      }]
    });
    await student.validate();
    assert.equal(student.assignedAdvisor.toString(), firstAdvisorId);
    assert.equal(student.advisorHistory[0].advisor.toString(), firstAdvisorId);
  });
});

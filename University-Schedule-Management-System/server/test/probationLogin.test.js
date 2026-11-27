import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ProbationHistory from '../src/models/ProbationHistory.js';

const studentId = '1'.repeat(24);
const email = 'probation.test@student.guc.edu.eg';
const password = 'Test-login-password';
const clone = value => JSON.parse(JSON.stringify(value));
const get = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);
const equal = (a, b) => a == null && b == null || JSON.stringify(a) === JSON.stringify(b);
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) =>
  equal(get(doc, key), value && typeof value === 'object' && '$eq' in value ? value.$eq : value));
let server, base, hash, student, messages, deliveryMode, previousEnv, failTracking, pendingDelivery, historyRows;

async function login(credentials = { email, password }) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials)
  });
  return { status: response.status, body: await response.json() };
}

describe('Requirement 118 warning on successful Advising Student login', () => {
  before(async () => {
    previousEnv = Object.fromEntries(['NODE_ENV', 'EMAIL_USER', 'EMAIL_PASS'].map(key => [key, process.env[key]]));
    // Exercise the actual mail adapter with a mocked transport, never SMTP.
    process.env.NODE_ENV = 'development';
    process.env.EMAIL_USER = 'mock-sender@example.com';
    process.env.EMAIL_PASS = 'mock-password';
    hash = await bcrypt.hash(password, 4);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  beforeEach(() => {
    student = { _id: studentId, name: 'Probation Student', email, password: hash,
      gpa: 3.85, role: 'advising_student', isActive: true, academicStanding: 'Probation', currentSemester: '5',
      probationHistory: [{ semester: 4, academicStanding: 'Probation' }, { semester: 3, academicStanding: 'Probation' }] };
    messages = [];
    historyRows = [];
    deliveryMode = 'accepted';
    failTracking = false;
    mock.method(ProbationHistory, 'find', filter => ({
      select() { return this; },
      sort() { return this; },
      async lean() { return historyRows.filter(row => String(row.student) === String(filter.student)); }
    }));
    mock.method(nodemailer, 'createTransport', () => ({ async sendMail(message) {
      messages.push(message);
      if (deliveryMode === 'pending') await pendingDelivery;
      if (deliveryMode === 'rejected') throw Object.assign(new Error('Authentication rejected'), { code: 'EAUTH' });
      if (deliveryMode === 'uncertain') throw Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT', command: 'DATA' });
      return { accepted: [message.to], messageId: 'mock-login-warning' };
    } }));
    mock.method(User.collection, 'findOne', async filter => matches(student, filter) ? clone(student) : null);
    mock.method(User.collection, 'updateOne', async (filter, update) => {
      if (!matches(student, filter)) return { matchedCount: 0 };
      if (failTracking && update.$set['probationWarning.emailSent']) throw new Error('Tracking unavailable');
      for (const [path, value] of Object.entries(update.$set)) {
        const keys = path.split('.');
        const key = keys.pop();
        const parent = keys.reduce((doc, part) => doc[part] ||= {}, student);
        parent[key] = clone(value);
      }
      return { matchedCount: 1 };
    });
  });
  afterEach(() => mock.restoreAll());

  it('sends the actual email adapter one warning to the saved student email after correct login', async () => {
    const response = await login();
    assert.equal(response.status, 200);
    assert.ok(response.body.token);
    assert.deepEqual(response.body.probationWarning, { status: 'sent', semester: 4 });
    assert.equal(messages.length, 1);
    assert.equal(messages[0].to, email);
    assert.equal(messages[0].subject, 'Academic Probation Warning \u2013 GUC');
    assert.match(messages[0].text, /may be exposed to termination/);
    assert.equal(student.probationWarning.lastWarningSemester, 4);
    assert.equal(student.probationWarning.emailSent, true);
    assert.ok(student.probationWarning.sentAt);
  });

  it('sends on every qualifying login, including when the same semester was already warned', async () => {
    assert.equal((await login()).body.probationWarning.status, 'sent');
    const savedWarning = clone(student.probationWarning);
    for (let i = 0; i < 3; i++) assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 4);
    assert.notEqual(student.probationWarning.delivery.token, savedWarning.delivery.token);
  });

  it('sends at every login when completed semesters are stored in the separate probation_history collection', async () => {
    historyRows = student.probationHistory.map(row => ({ ...row, student: studentId }));
    delete student.probationHistory;
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 2);
    assert.equal(messages[0].to, email);
    assert.equal(student.probationHistory, undefined);
    assert.equal(student.probationWarning.lastWarningSemester, 4);
  });

  it('waits for eligibility and sends at the first login after the second probation semester is recorded', async () => {
    student.probationHistory = [{ semester: 3, academicStanding: 'Probation' }];
    assert.equal((await login()).body.probationWarning.status, 'not-eligible');
    assert.equal(messages.length, 0);
    student.probationHistory.push({ semester: 4, academicStanding: 'Probation' });
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 2);
  });

  it('continues sending at login after another consecutive probation semester is recorded', async () => {
    assert.equal((await login()).body.probationWarning.status, 'sent');
    student.probationHistory.push({ semester: 5, academicStanding: 'Probation' });
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 2);
    assert.equal(student.probationWarning.lastWarningSemester, 5);
  });

  it('stops warning on login after the student recovers from probation', async () => {
    assert.equal((await login()).body.probationWarning.status, 'sent');
    student.gpa = 3.7;
    student.academicStanding = 'Good Academic Standing';
    student.probationHistory.push({ semester: 5, academicStanding: 'Good Academic Standing' });
    assert.equal((await login()).body.probationWarning.status, 'not-eligible');
    assert.equal(messages.length, 1);
  });

  it('checks the GPA boundary even if saved standing and history still say Probation', async () => {
    for (const gpa of [3.7, 3.6, undefined]) {
      student.gpa = gpa;
      assert.equal((await login()).body.probationWarning.status, 'not-eligible');
    }
    assert.equal(messages.length, 0);
  });

  it('warns Advising Students using the hyphenated role too', async () => {
    student.role = 'advising-student';
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 1);
  });

  it('does not send on wrong credentials, unknown accounts, or inactive accounts', async () => {
    assert.equal((await login({ email, password: 'wrong-password' })).status, 400);
    assert.equal((await login({ email: 'missing@student.guc.edu.eg', password })).status, 400);
    student.isActive = false;
    assert.equal((await login()).status, 403);
    assert.equal(messages.length, 0);
    assert.equal(User.collection.updateOne.mock.calls.length, 0);
  });

  it('allows login without warning for insufficient, recovered, duplicate, gapped, or inconsistent history', async () => {
    for (const history of [undefined, [], [{ semester: 4, academicStanding: 'Probation' }],
      [{ semester: 3, academicStanding: 'Good Academic Standing' }, { semester: 4, academicStanding: 'Probation' }],
      [{ semester: 2, academicStanding: 'Probation' }, { semester: 4, academicStanding: 'Probation' }],
      [{ semester: 4, academicStanding: 'Probation' }, { semester: 4, academicStanding: 'Probation' }]]) {
      student.probationHistory = history;
      const response = await login();
      assert.equal(response.status, 200);
      assert.equal(response.body.probationWarning.status, 'not-eligible');
    }
    student.academicStanding = 'Good Academic Standing';
    student.probationHistory = [{ semester: 3, academicStanding: 'Probation' }, { semester: 4, academicStanding: 'Probation' }];
    assert.equal((await login()).body.probationWarning.status, 'not-eligible');
    assert.equal(messages.length, 0);
  });

  it('does not send for other roles even when their probation history matches', async () => {
    for (const role of ['normal_student', 'normal-student', 'advisor', 'coordinator', 'administrator']) {
      student.role = role;
      const response = await login();
      assert.equal(response.status, 200);
      assert.equal(response.body.probationWarning, undefined);
    }
    assert.equal(messages.length, 0);
  });

  it('allows successful login during a confirmed SMTP failure and retries at the next login', async () => {
    deliveryMode = 'rejected';
    const failed = await login();
    assert.equal(failed.status, 200);
    assert.ok(failed.body.token);
    assert.equal(failed.body.probationWarning.status, 'failed');
    assert.equal(student.probationWarning.emailSent, false);
    deliveryMode = 'accepted';
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 3);
  });

  it('keeps login successful and still warns on the next login after an unconfirmed SMTP delivery', async () => {
    deliveryMode = 'uncertain';
    assert.equal((await login()).body.probationWarning.status, 'uncertain');
    const repeated = await login();
    assert.equal(repeated.status, 200);
    // An unconfirmed delivery must not stop every later warning: the next login sends again.
    assert.equal(repeated.body.probationWarning.status, 'uncertain');
    assert.equal(messages.length, 2);
  });

  it('preserves successful login and the delivery claim if acceptance tracking cannot be saved', async () => {
    failTracking = true;
    const response = await login();
    assert.equal(response.status, 200);
    assert.equal(response.body.probationWarning.status, 'unavailable');
    assert.equal(student.probationWarning.delivery.state, 'sending');
    assert.equal((await login()).body.probationWarning.status, 'reconciliation-required');
    assert.equal(messages.length, 1);
  });

  it('prevents overlapping sends while an email is still in flight', async () => {
    let releaseDelivery, sevenFinished, timeout;
    pendingDelivery = new Promise(resolve => { releaseDelivery = resolve; });
    const waiting = new Promise(resolve => { sevenFinished = resolve; });
    deliveryMode = 'pending';
    let finished = 0;
    const attempts = Array.from({ length: 8 }, () => login().then(response => {
      if (++finished === 7) sevenFinished();
      return response;
    }));
    try {
      await Promise.race([waiting, new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Overlapping logins did not complete')), 5000);
      })]);
    } finally {
      clearTimeout(timeout);
      releaseDelivery();
    }
    const responses = await Promise.all(attempts);
    assert.equal(responses.every(response => response.status === 200), true);
    assert.equal(responses.filter(response => response.body.probationWarning.status === 'sent').length, 1);
    assert.equal(messages.length, 1);
    deliveryMode = 'accepted';
    assert.equal((await login()).body.probationWarning.status, 'sent');
    assert.equal(messages.length, 2);
  });
});

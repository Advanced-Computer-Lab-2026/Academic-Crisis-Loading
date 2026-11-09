import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import app from '../src/app.js';
import { User } from '../src/models/User.js';

const studentId = '1'.repeat(24);
const email = 'probation.test@student.guc.edu.eg';
const password = 'Test-login-password';
const clone = value => JSON.parse(JSON.stringify(value));
const get = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);
const equal = (a, b) => a == null && b == null || JSON.stringify(a) === JSON.stringify(b);
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) =>
  equal(get(doc, key), value && typeof value === 'object' && '$eq' in value ? value.$eq : value));
let server, base, hash, student, messages, deliveryMode, previousEnv, failTracking;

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
      role: 'advising_student', isActive: true, academicStanding: 'Probation', currentSemester: '5',
      probationHistory: [{ semester: 4, academicStanding: 'Probation' }, { semester: 3, academicStanding: 'Probation' }] };
    messages = [];
    deliveryMode = 'accepted';
    failTracking = false;
    mock.method(nodemailer, 'createTransport', () => ({ async sendMail(message) {
      messages.push(message);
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

  it('does not resend on repeated logins with the same qualifying probation history', async () => {
    assert.equal((await login()).body.probationWarning.status, 'sent');
    for (let i = 0; i < 3; i++) assert.equal((await login()).body.probationWarning.status, 'already-sent');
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
    for (const role of ['normal_student', 'normal-student', 'advising-student', 'advisor', 'coordinator', 'administrator']) {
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
    assert.equal((await login()).body.probationWarning.status, 'already-sent');
    assert.equal(messages.length, 2);
  });

  it('keeps login successful but prevents blind resends after ambiguous SMTP delivery', async () => {
    deliveryMode = 'uncertain';
    assert.equal((await login()).body.probationWarning.status, 'uncertain');
    const repeated = await login();
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.probationWarning.status, 'reconciliation-required');
    assert.equal(messages.length, 1);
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

  it('deduplicates simultaneous successful logins', async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, () => login()));
    assert.equal(responses.every(response => response.status === 200), true);
    assert.equal(responses.filter(response => response.body.probationWarning.status === 'sent').length, 1);
    assert.equal(messages.length, 1);
  });
});

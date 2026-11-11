import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { User } from '../src/models/User.js';
import { updateUser } from '../src/controllers/userController.js';
import { processLoginProbationWarning } from '../src/services/probationWarningService.js';

const id = '1'.repeat(24);
const get = (doc, key) => key.split('.').reduce((value, part) => value?.[part], doc);
const equal = (a, b) => a == null && b == null || JSON.stringify(a) === JSON.stringify(b);
function apply(doc, changes) {
  for (const [key, value] of Object.entries(changes)) {
    const keys = key.split('.');
    const last = keys.pop();
    keys.reduce((target, part) => target[part] ||= {}, doc)[last] = structuredClone(value);
  }
}
let student, emails, previousEnv;
async function update(body) {
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; } };
  await updateUser({ params: { id }, body }, response, error => { throw error; });
  return response;
}

describe('Requirement 118 GPA updates wait for a qualifying login', () => {
  before(() => {
    previousEnv = Object.fromEntries(['NODE_ENV', 'EMAIL_USER', 'EMAIL_PASS'].map(key => [key, process.env[key]]));
    process.env.NODE_ENV = 'development';
    process.env.EMAIL_USER = 'mock-sender@example.com';
    process.env.EMAIL_PASS = 'mock-password';
  });
  after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  beforeEach(() => {
    student = { _id: id, name: 'Student', role: 'advising_student', email: 'student@student.guc.edu.eg',
      gpa: 3.9, academicStanding: 'Probation', academicHistory: { gpa: 3.9, completedHours: 30 },
      probationHistory: [1, 2].map(semester => ({ semester, academicStanding: 'Probation' })) };
    emails = [];
    mock.method(User, 'findOne', async () => structuredClone(student));
    mock.method(User, 'findByIdAndUpdate', (userId, update) => ({ async populate() {
      apply(student, update.$set);
      return structuredClone(student);
    } }));
    mock.method(User, 'findById', () => ({ select() { return this; }, async lean() { return structuredClone(student); } }));
    mock.method(User.collection, 'updateOne', async (filter, update) => {
      if (!Object.entries(filter).every(([key, value]) => equal(get(student, key), value && typeof value === 'object' && '$eq' in value ? value.$eq : value))) return { matchedCount: 0 };
      apply(student, update.$set);
      return { matchedCount: 1 };
    });
    mock.method(nodemailer, 'createTransport', () => ({ async sendMail(message) {
      emails.push(message);
      return { accepted: [message.to], messageId: 'mock-gpa-warning' };
    } }));
  });
  afterEach(() => mock.restoreAll());

  for (const body of [{ gpa: 3.71 }, { academicHistory: { gpa: 3.71 } }]) {
    it('saves ' + JSON.stringify(body) + ' and standing without sending or claiming a warning', async () => {
      student.academicStanding = 'Good Academic Standing';
      const result = await update(body);
      assert.equal(result.statusCode, 200);
      assert.equal(result.body.probationWarning, undefined);
      assert.equal(student.gpa, 3.71);
      assert.equal(student.academicHistory.gpa, 3.71);
      assert.equal(student.academicHistory.completedHours, 30);
      assert.equal(student.academicStanding, 'Probation');
      assert.equal(emails.length, 0);
      assert.equal(User.findById.mock.calls.length, 0);
      assert.equal(User.collection.updateOne.mock.calls.length, 0);
    });
  }
  for (const gpa of [0, 3.69, 3.7]) it('does not warn at GPA ' + gpa, async () => {
    const result = await update({ gpa });
    assert.equal(student.academicStanding, 'Good Academic Standing');
    assert.equal(result.body.probationWarning, undefined);
    assert.equal(emails.length, 0);
  });
  it('does not invent completed semesters from repeated GPA saves', async () => {
    student.probationHistory = [{ semester: 1, academicStanding: 'Probation' }];
    for (const gpa of [3.8, 3.9, 4]) assert.equal((await update({ gpa })).body.probationWarning, undefined);
    assert.equal(student.probationHistory.length, 1);
    assert.equal(emails.length, 0);
  });
  it('sends at each qualifying login and does not send on GPA changes', async () => {
    assert.equal((await update({ gpa: 3.8 })).body.probationWarning, undefined);
    assert.equal((await update({ academicHistory: { gpa: 3.9 } })).body.probationWarning, undefined);
    assert.equal(emails.length, 0);
    assert.equal((await processLoginProbationWarning(student)).status, 'sent');
    const savedWarning = structuredClone(student.probationWarning);
    await update({ gpa: 3.85 });
    assert.deepEqual(student.probationWarning, savedWarning);
    assert.equal((await processLoginProbationWarning(student)).status, 'sent');
    assert.equal(emails.length, 2);
  });
  it('supports the hyphenated Advising Student role', async () => {
    student.role = 'advising-student';
    assert.equal((await update({ gpa: 3.8 })).body.probationWarning, undefined);
    assert.equal(student.academicStanding, 'Probation');
    assert.equal(emails.length, 0);
  });
  it('does not trigger a warning for unrelated updates or other roles', async () => {
    assert.equal((await update({ major: 'MET' })).body.probationWarning, undefined);
    student.role = 'normal-student';
    assert.equal((await update({ gpa: 3.9 })).body.probationWarning, undefined);
    assert.equal(emails.length, 0);
  });
  it('rejects conflicting GPA fields and invalid GPA without saving', async () => {
    for (const body of [{ gpa: 3.9, academicHistory: { gpa: 3.6 } }, { gpa: 'invalid' }, { gpa: 4.1 }]) {
      assert.equal((await update(body)).statusCode, 400);
    }
    assert.equal(User.findByIdAndUpdate.mock.calls.length, 0);
    assert.equal(emails.length, 0);
  });
  it('preserves unresolved delivery metadata without retrying on a GPA update', async () => {
    student.probationWarning = { emailSent: false, delivery: { state: 'uncertain', token: 'existing-claim' } };
    const savedWarning = structuredClone(student.probationWarning);
    const result = await update({ gpa: 3.8 });
    assert.equal(result.statusCode, 200);
    assert.equal(student.gpa, 3.8);
    assert.deepEqual(student.probationWarning, savedWarning);
    assert.equal(User.collection.updateOne.mock.calls.length, 0);
    assert.equal(emails.length, 0);
  });
});

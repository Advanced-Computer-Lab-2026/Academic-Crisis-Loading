import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { User } from '../src/models/User.js';
import { sendProbationWarningEmail } from '../src/services/emailService.js';
import { createProbationWarningService, inspectProbationWarning } from '../src/services/probationWarningService.js';
import { hasTwoConsecutiveProbationSemesters, qualifyingProbationSemester } from '../src/utils/probationEligibility.js';

const id = '1'.repeat(24);
const record = (semester, academicStanding = 'Probation') => ({ semester, academicStanding });
const student = (history = [record(1), record(2)]) => ({
  _id: id, role: 'advising_student', email: 'student@student.guc.edu.eg',
  academicStanding: 'Probation', currentSemester: '3', probationHistory: history,
  gpa: 3.85, academicHistory: { completedHours: 30 }
});
const at = new Date('2026-11-09T10:00:00Z');
const get = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);
const equal = (a, b) => a == null && b == null || JSON.stringify(a) === JSON.stringify(b);
const matches = (doc, query) => Object.entries(query).every(([path, value]) =>
  equal(get(doc, path), value && typeof value === 'object' && '$eq' in value ? value.$eq : value));

// In-memory atomic compare-and-set with the same missing/null and whole-document
// equality rules used by the delivery claim. No database or SMTP connection.
function repository(initial = student()) {
  const repo = { doc: structuredClone(initial), writes: [], beforeClaim: null, failCompletion: false, historyRows: [], historyReads: [] };
  repo.model = {
    findById(userId) { return {
      select() { return this; },
      async lean() { return String(userId) === repo.doc?._id ? structuredClone(repo.doc) : null; }
    }; },
    collection: { async updateOne(filter, update) {
      repo.writes.push({ filter: structuredClone(filter), update: structuredClone(update) });
      if (update.$set.probationWarning && repo.beforeClaim) repo.beforeClaim(repo.doc);
      if (!matches(repo.doc, filter)) return { matchedCount: 0 };
      if (repo.failCompletion && update.$set['probationWarning.emailSent']) throw new Error('Database unavailable after SMTP acceptance');
      for (const [path, value] of Object.entries(update.$set)) {
        const keys = path.split('.');
        const key = keys.pop();
        const parent = keys.reduce((doc, part) => doc[part] ||= {}, repo.doc);
        parent[key] = structuredClone(value);
      }
      return { matchedCount: 1 };
    } }
  };
  return repo;
}

function setup(initial, deliver) {
  const repo = repository(initial);
  const histories = {
    find(filter) {
      repo.historyReads.push(String(filter.student));
      return {
        select() { return this; },
        sort() { return this; },
        async lean() {
          return structuredClone(repo.historyRows.filter(row => String(row.student) === String(filter.student)))
            .sort((a, b) => a.semester - b.semester);
        }
      };
    }
  };
  const emails = [];
  const sendEmail = async email => {
    emails.push(email);
    return deliver ? deliver(email) : { accepted: [email], messageId: 'mock-message-id' };
  };
  return { repo, emails, process: createProbationWarningService({ users: repo.model, histories, sendEmail, now: () => at }) };
}

describe('Requirement 118 probation chronology and finalized academic standing', () => {
  const cases = [
    ['one probation semester', [record(1)], 1, false],
    ['semesters 1 and 2 on probation', [record(1), record(2)], 2, true],
    ['recovered in semester 2', [record(1), record(2, 'Good Academic Standing')], 2, false],
    ['recovery between probation semesters', [record(1), record(2, 'Good Academic Standing'), record(3)], 3, false],
    ['semesters 2 and 3 on probation', [record(2), record(3)], 3, true],
    ['numeric rather than lexical order', [record(10), record(9)], 10, true],
    ['unsorted history and numeric strings', [record('4'), record('3')], '4', true],
    ['nonconsecutive probation semesters', [record(2), record(4)], 4, false],
    ['duplicate semester alone', [record(1), record(1)], 1, false],
    ['duplicate latest semester', [record(1), record(2), record(2)], 2, false],
    ['conflicting duplicate semester', [record(1), record(1, 'Good Academic Standing'), record(2)], 2, false],
    ['older qualifying pair with a newer recovery', [record(1), record(2), record(3, 'Good Academic Standing')], 3, false],
    ['history newer than the finalized semester', [record(1), record(2), record(3)], 2, false],
    ['history older than the finalized semester', [record(1), record(2)], 3, false],
    ['empty history', [], 2, false],
    ['missing history', undefined, 2, false],
    ['malformed semester', [record('Semester 1'), record(2)], 2, false],
    ['fractional semester', [record(1.5), record(2.5)], 2.5, false],
    ['wrong probation capitalization', [record(1, 'probation'), record(2)], 2, false]
  ];
  for (const [name, history, semester, expected] of cases) it(name, () => {
    const doc = { ...student(), probationHistory: history };
    assert.equal(hasTwoConsecutiveProbationSemesters(doc, semester), expected);
    assert.equal(qualifyingProbationSemester(doc, semester), expected ? Number(semester) : null);
  });

  it('requires an advising student role, finalized semester and consistent saved standing', () => {
    for (const role of ['normal_student', 'normal-student', 'advisor', 'coordinator', 'administrator']) {
      assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), role }, 2), false);
    }
    assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), academicStanding: 'Good Academic Standing' }, 2), false);
    assert.equal(hasTwoConsecutiveProbationSemesters(student()), false);
    // currentSemester may be the upcoming enrolled semester, not the completed one.
    assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), currentSemester: '99' }, 2), true);
  });
});

describe('Requirement 118 GPA eligibility', () => {
  for (const gpa of [0, 3.69, 3.7, undefined, null, NaN, '3.9']) it('rejects nonqualifying or unknown GPA: ' + gpa, () => {
    assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), gpa }, 2), false);
  });
  it('uses academic-history GPA when stored, matching the academic history view', () => {
    assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), academicHistory: { gpa: 3.7 } }, 2), false);
    assert.equal(hasTwoConsecutiveProbationSemesters({ ...student(), gpa: 3, academicHistory: { gpa: 3.8 } }, 2), true);
  });
  for (const field of ['gpa', 'academicHistory.gpa']) it('does not send when ' + field + ' changes before the claim', async () => {
    const context = setup();
    context.repo.beforeClaim = doc => {
      if (field === 'gpa') doc.gpa = 3.7; else doc.academicHistory.gpa = 3.7;
    };
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'changed-or-claimed');
    assert.equal(context.emails.length, 0);
  });
});

describe('Requirement 118 email claims, successful tracking and safe retries', () => {
  it('loads separate probation_history records without copying them into the user document', async () => {
    const doc = student();
    delete doc.probationHistory;
    const context = setup(doc);
    context.repo.historyRows = [record(3), record(4)].map(row => ({ ...row, student: id }));
    assert.equal((await context.process(id, { finalizedSemester: 4 })).status, 'sent');
    assert.equal(context.emails.length, 1);
    assert.equal(context.repo.doc.probationHistory, undefined);
    assert.equal(context.repo.doc.probationWarning.lastWarningSemester, 4);
    assert.equal((await context.process(id, { finalizedSemester: 4 })).status, 'sent');
    assert.equal(context.emails.length, 2);
    assert.ok(context.repo.historyReads.every(value => value === id));
  });

  it('never combines separate history belonging to different students', async () => {
    const doc = student();
    delete doc.probationHistory;
    const context = setup(doc);
    context.repo.historyRows = [
      { ...record(3), student: id },
      { ...record(4), student: '2'.repeat(24) }
    ];
    assert.equal((await context.process(id, { finalizedSemester: 4 })).status, 'not-eligible');
    assert.equal(context.emails.length, 0);
    assert.equal(context.repo.writes.length, 0);
  });

  it('does not send when separate history is corrected before the delivery claim', async () => {
    const doc = student();
    delete doc.probationHistory;
    const context = setup(doc);
    context.repo.historyRows = [record(3), record(4)].map(row => ({ ...row, student: id }));
    context.repo.beforeClaim = () => {
      context.repo.historyRows.push({ ...record(5, 'Good Academic Standing'), student: id });
    };
    assert.equal((await context.process(id, { finalizedSemester: 4 })).status, 'changed-or-claimed');
    assert.equal(context.emails.length, 0);
    assert.equal(context.repo.doc.probationWarning.delivery.lastErrorCode, 'ACADEMIC_HISTORY_CHANGED');
  });

  it('sends to the saved student GUC email and records the actual qualifying semester only after acceptance', async () => {
    let context;
    context = setup(student([record(3), record(4)]), email => {
      assert.equal(context.repo.doc.probationWarning.emailSent, false);
      assert.equal(context.repo.doc.probationWarning.sentAt, null);
      assert.equal(context.repo.doc.probationWarning.delivery.state, 'sending');
      return { accepted: [email], messageId: 'provider-confirmed' };
    });
    const previous = structuredClone(context.repo.doc);
    assert.deepEqual(await context.process(id, { finalizedSemester: 4 }), { status: 'sent', semester: 4 });
    assert.deepEqual(context.emails, ['student@student.guc.edu.eg']);
    assert.equal(context.repo.doc.probationWarning.lastWarningSemester, 4);
    assert.equal(context.repo.doc.probationWarning.emailSent, true);
    assert.deepEqual(context.repo.doc.probationWarning.sentAt, at);
    assert.equal(context.repo.doc.probationWarning.delivery.messageId, 'provider-confirmed');
    const { probationWarning, ...unchanged } = context.repo.doc;
    assert.deepEqual(unchanged, previous);
  });

  it('does not write or send for missing history, recovery, gaps, duplicates, other roles or missing users', async () => {
    for (const doc of [student([]), student([record(1)]), student([record(1), record(3)]),
      student([record(1), record(2, 'Good Academic Standing')]), student([record(1), record(1)]),
      { ...student(), role: 'normal_student' }, { ...student(), probationHistory: undefined }]) {
      const context = setup(doc);
      assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'not-eligible');
      assert.equal(context.emails.length, 0);
      assert.equal(context.repo.writes.length, 0);
    }
    assert.equal((await setup().process('9'.repeat(24), { finalizedSemester: 2 })).status, 'not-found');
  });

  it('sends again after a completed warning and refreshes its delivery tracking', async () => {
    const context = setup();
    await context.process(id, { finalizedSemester: 2 });
    const previousWarning = structuredClone(context.repo.doc.probationWarning);
    const previousWrites = context.repo.writes.length;
    for (let i = 0; i < 3; i++) {
      assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'sent');
    }
    assert.equal(context.emails.length, 4);
    assert.notEqual(context.repo.doc.probationWarning.delivery.token, previousWarning.delivery.token);
    assert.ok(context.repo.writes.length > previousWrites);
    const legacy = setup({ ...student(), probationWarning: { lastWarningSemester: 2, emailSent: true, sentAt: at } });
    assert.equal((await legacy.process(id, { finalizedSemester: 2 })).status, 'sent');
    assert.equal(legacy.emails.length, 1);
    const delivered = setup({ ...student(), probationWarning: { delivery: { state: 'sent', semester: 2 } } });
    assert.equal((await delivered.process(id, { finalizedSemester: 2 })).status, 'sent');
    assert.equal(delivered.emails.length, 1);
  });

  it('blocks an unresolved resend even when an earlier warning for that semester succeeded', async () => {
    const context = setup();
    await context.process(id, { finalizedSemester: 2 });
    context.repo.doc.probationWarning.delivery.state = 'uncertain';
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'reconciliation-required');
    assert.equal(context.emails.length, 1);
  });

  it('atomically allows one email among concurrent processing attempts', async () => {
    const context = setup();
    const results = await Promise.all(Array.from({ length: 25 }, () => context.process(id, { finalizedSemester: 2 })));
    assert.equal(context.emails.length, 1);
    assert.equal(results.filter(result => result.status === 'sent').length, 1);
    assert.equal(context.repo.doc.probationWarning.emailSent, true);
  });

  it('does not send if academic data changes after evaluation but before the atomic claim', async () => {
    const context = setup();
    context.repo.beforeClaim = doc => { doc.academicStanding = 'Good Academic Standing'; };
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'changed-or-claimed');
    assert.equal(context.emails.length, 0);
    assert.equal(context.repo.doc.probationWarning, undefined);
  });

  it('retries a confirmed SMTP failure without marking the failed attempt as sent', async () => {
    let fail = true;
    const context = setup(student(), email => {
      if (fail) throw Object.assign(new Error('SMTP authentication rejected'), { code: 'EAUTH' });
      return { accepted: [email] };
    });
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'failed');
    assert.equal(context.repo.doc.probationWarning.emailSent, false);
    assert.equal(context.repo.doc.probationWarning.sentAt, null);
    assert.equal(context.repo.doc.probationWarning.lastWarningSemester, null);
    fail = false;
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'sent');
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'sent');
    assert.equal(context.emails.length, 3);
  });

  it('treats explicit recipient rejection as retryable, and missing recipient confirmation as uncertain', async () => {
    for (const [info, expected] of [[{ accepted: [], rejected: ['student@student.guc.edu.eg'] }, 'failed'],
      [{ accepted: ['someone-else@student.guc.edu.eg'] }, 'uncertain']]) {
      const context = setup(student(), () => info);
      assert.equal((await context.process(id, { finalizedSemester: 2 })).status, expected);
      assert.equal(context.repo.doc.probationWarning.emailSent, false);
    }
  });

  it('holds ambiguous post-submission timeouts for reconciliation and never blindly retries', async () => {
    const context = setup(student(), () => { throw Object.assign(new Error('SMTP timed out'), { code: 'ETIMEDOUT', command: 'DATA' }); });
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'uncertain');
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'reconciliation-required');
    assert.equal(context.emails.length, 1);
    assert.equal(context.repo.doc.probationWarning.emailSent, false);
  });

  it('retains a sending claim if saving acceptance fails, blocking a duplicate on retry', async () => {
    const context = setup();
    context.repo.failCompletion = true;
    await assert.rejects(context.process(id, { finalizedSemester: 2 }), /Database unavailable/);
    assert.equal(context.repo.doc.probationWarning.delivery.state, 'sending');
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'reconciliation-required');
    assert.equal(context.emails.length, 1);
  });

  it('preserves earlier successful tracking when a later warning fails', async () => {
    const doc = student([record(1), record(2), record(3)]);
    doc.probationWarning = { lastWarningSemester: 2, emailSent: true, sentAt: at };
    const context = setup(doc, () => { throw Object.assign(new Error('Not accepted'), { responseCode: 550 }); });
    assert.equal((await context.process(id, { finalizedSemester: 3 })).status, 'failed');
    assert.equal(context.repo.doc.probationWarning.lastWarningSemester, 2);
    assert.equal(context.repo.doc.probationWarning.emailSent, true);
    assert.deepEqual(context.repo.doc.probationWarning.sentAt, at);
    assert.equal(context.emails.length, 1);
    assert.equal(context.repo.doc.probationWarning.delivery.semester, 3);
  });

  it('supports missing/null warning metadata and raw numeric-string history without rewriting history', async () => {
    const doc = student([record('3'), record('4')]);
    doc.probationWarning = null;
    const context = setup(doc);
    assert.equal((await context.process(id, { finalizedSemester: '4' })).status, 'sent');
    assert.deepEqual(context.repo.doc.probationHistory, doc.probationHistory);
  });

  it('validates and normalizes the existing GUC email without accepting an external address', async () => {
    for (const email of ['student@gmail.com', 'advisor@guc.edu.eg', 'invalid', '', undefined]) {
      const context = setup({ ...student(), email });
      assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'invalid-email');
      assert.equal(context.emails.length, 0);
    }
    const context = setup({ ...student(), email: ' STUDENT@STUDENT.GUC.EDU.EG ' });
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'sent');
    assert.deepEqual(context.emails, ['student@student.guc.edu.eg']);
  });

  it('does not persist a successful warning when the shared email service only simulated delivery', async () => {
    const context = setup(student(), email => ({ accepted: [email], messageId: 'email-skipped-in-test' }));
    assert.equal((await context.process(id, { finalizedSemester: 2 })).status, 'failed');
    assert.equal(context.repo.doc.probationWarning.emailSent, false);
    assert.equal(context.repo.doc.probationWarning.sentAt, null);
  });

  it('previewing eligibility neither sends nor writes tracking', () => {
    const doc = student();
    const previous = structuredClone(doc);
    assert.deepEqual(inspectProbationWarning(doc, 2), { status: 'eligible', semester: 2 });
    assert.deepEqual(doc, previous);
  });
});

describe('Requirement 118 schema and existing email infrastructure', () => {
  afterEach(() => mock.restoreAll());
  it('preserves legacy users and supports strict probation history/tracking fields', async () => {
    const values = { name: 'Student', email: 'student@student.guc.edu.eg', password: 'test-hash', role: 'advising_student' };
    const legacy = new User(values);
    await legacy.validate();
    assert.equal(legacy.probationHistory, undefined);
    assert.equal(legacy.probationWarning, undefined);
    const updated = new User({ ...values, probationHistory: [record(3), record(4)],
      probationWarning: { lastWarningSemester: 4, emailSent: true, sentAt: at,
        delivery: { state: 'sent', semester: 4, token: 'claim-token', startedAt: at, messageId: 'provider-id' } } });
    await updated.validate();
    assert.equal(updated.toObject().probationWarning.delivery.state, 'sent');
    assert.equal(updated.toObject().probationHistory[1].semester, 4);
    await assert.rejects(new User({ ...values, probationHistory: [record(1.5)] }).validate());
  });

  it('sends the exact warning subject and body through a mocked Nodemailer transport', async () => {
    const keys = ['NODE_ENV', 'EMAIL_USER', 'EMAIL_PASS'];
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    try {
      process.env.NODE_ENV = 'development';
      process.env.EMAIL_USER = 'test-sender@example.com';
      process.env.EMAIL_PASS = 'mock-password';
      let message;
      mock.method(nodemailer, 'createTransport', () => ({ sendMail: async value => {
        message = value;
        return { accepted: [value.to], messageId: 'mock-transport' };
      } }));
      await sendProbationWarningEmail('student@student.guc.edu.eg');
      assert.equal(message.subject, 'Academic Probation Warning \u2013 GUC');
      assert.equal(message.to, 'student@student.guc.edu.eg');
      assert.equal(message.text, `Dear Student,

We would like to inform you that you have remained on academic probation for two consecutive semesters.

Please be advised that if you do not improve your academic standing and leave probation in the following semester, you may be exposed to termination from the university.

We strongly encourage you to contact your academic advisor to discuss your academic progress and the necessary steps to improve your standing.

Best regards,
Academic Advising Office
German University in Cairo`);
    } finally {
      for (const key of keys) if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });
});

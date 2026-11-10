import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Term } from '../src/models/Term.js';
import GraduationPlan from '../src/models/GraduationPlan.js';

const studentId = '1'.repeat(24);
const otherId = '2'.repeat(24);
const advisorId = '3'.repeat(24);
const coordinatorId = '4'.repeat(24);
const planId = '5'.repeat(24);
let server, base, users, plans;

function token(id = studentId, role = 'advising-student', expiresIn = '1h') {
  return jwt.sign({ id, role }, process.env.JWT_SECRET || 'supersecretkey123', { expiresIn });
}

async function request(path = '/api/graduation-plans/mine', options = {}) {
  const response = await fetch(`${base}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.token === null ? {} : { Authorization: `Bearer ${options.token ?? token()}` }),
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
}

const matches = (doc, filter) => Object.entries(filter).every(([key, value]) =>
  value?.$in ? value.$in.includes(doc[key]) : String(doc[key]) === String(value));

describe('Advising student accepted graduation plan', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });
  beforeEach(() => {
    users = [
      { _id: studentId, role: 'advising-student', name: 'Student One', isActive: true },
      { _id: otherId, role: 'advising_student', name: 'Student Two', isActive: true },
      { _id: advisorId, role: 'advisor', fullName: 'Assigned Advisor', email: 'advisor@guc.edu.eg', password: 'secret' },
      { _id: coordinatorId, role: 'coordinator', name: 'Coordinator' }
    ];
    plans = [{
      _id: planId, student: studentId, advisor: advisorId, status: 'approved',
      decidedAt: new Date('2026-11-01T10:00:00Z'), decidedBy: coordinatorId,
      decisionNote: 'Accepted plan note', decisionHistory: [{ decision: 'rejected', note: 'Private old feedback' }],
      terms: [
        { season: 'Winter', academicYear: '2026-2027', totalCreditHours: 6, courses: [
          { code: 'CSEN 901', name: 'Course One', creditHours: 6 }
        ] },
        { season: 'Spring', academicYear: '2026-2027', courses: [
          { code: 'CSEN 902', name: 'Course Two', creditHours: 3 }
        ] }
      ],
      exitExam: { request: '6'.repeat(24), course: { code: 'MATH 101', name: 'Mathematics', creditHours: 4 } }
    }];
    mock.method(User, 'findById', id => ({
      select() { return this; },
      async lean() { return structuredClone(users.find(user => user._id === String(id)) || null); }
    }));
    mock.method(User, 'find', filter => ({
      select() { return this; },
      async lean() { return structuredClone(users.filter(user => filter._id.$in.map(String).includes(user._id))); }
    }));
    mock.method(Term, 'find', () => ({ lean: async () => [] }));
    mock.method(GraduationPlan, 'findOne', filter => {
      let sort = {}, populated = false;
      return {
        sort(value) { sort = value; return this; },
        populate() { populated = true; return this; },
        async lean() {
          const found = plans.filter(doc => matches(doc, filter)).sort((a, b) => {
            for (const [key, direction] of Object.entries(sort)) {
              if (a[key] > b[key]) return direction;
              if (a[key] < b[key]) return -direction;
            }
            return 0;
          })[0];
          if (!found) return null;
          const doc = structuredClone(found);
          if (populated) doc.advisor = structuredClone(users.find(user => user._id === doc.advisor) || null);
          return doc;
        }
      };
    });
    mock.method(GraduationPlan, 'findById', id => ({ lean: async () => structuredClone(plans.find(doc => doc._id === String(id)) || null) }));
    mock.method(GraduationPlan, 'updateOne', async (filter, update) => {
      const doc = plans.find(doc => matches(doc, filter));
      if (!doc) return { matchedCount: 0 };
      Object.assign(doc, structuredClone(update.$set));
      if (update.$push?.decisionHistory) (doc.decisionHistory ||= []).push(update.$push.decisionHistory);
      return { matchedCount: 1 };
    });
    mock.method(GraduationPlan, 'create', () => assert.fail('Viewing must not create plans'));
  });
  afterEach(() => mock.restoreAll());

  it('returns the signed-in student plan, terms, credits, advisor and exit exam without private review data', async () => {
    const response = await request();
    assert.equal(response.status, 200);
    assert.equal(response.cache, 'no-store');
    const { plan } = response.body;
    assert.equal(plan.id, planId);
    assert.equal(plan.status, 'approved');
    assert.equal(plan.acceptedAt, '2026-11-01T10:00:00.000Z');
    assert.equal(plan.totalCreditHours, 9);
    assert.equal(plan.coursesCount, 2);
    assert.equal(plan.terms[1].totalCreditHours, 3);
    assert.equal(plan.terms[0].courses[0].code, 'CSEN 901');
    assert.deepEqual(plan.advisor, { name: 'Assigned Advisor', email: 'advisor@guc.edu.eg' });
    assert.deepEqual(plan.exitExam, { course: { code: 'MATH 101', name: 'Mathematics', creditHours: 4 } });
    assert.equal(plan.acceptanceNote, 'Accepted plan note');
    assert.equal('decisionHistory' in plan, false);
    assert.equal(JSON.stringify(plan).includes('Private old feedback'), false);
    assert.equal(JSON.stringify(plan).includes('secret'), false);
  });

  it('hides drafts, submitted plans, rejected plans and plans accepted for another student', async () => {
    const original = structuredClone(plans[0]);
    for (const status of ['draft', 'submitted', 'rejected']) {
      plans = [{ ...original, status }, { ...original, _id: '7'.repeat(24), student: otherId }];
      const response = await request();
      assert.equal(response.status, 200);
      assert.equal(response.body.plan, null);
      assert.match(response.body.message, /after Coordinator acceptance/);
      assert.equal(JSON.stringify(response.body).includes('CSEN 901'), false);
    }
    plans = [];
    assert.equal((await request()).body.plan, null);
  });

  it('becomes visible only after acceptance through the existing Coordinator decision endpoint', async () => {
    plans[0].status = 'submitted';
    delete plans[0].exitExam;
    assert.equal((await request()).body.plan, null);
    const decision = await request(`/api/coordinator/graduation-plans/${planId}/decision`, {
      method: 'PATCH', token: token(coordinatorId, 'coordinator'), body: { decision: 'accepted' }
    });
    assert.equal(decision.status, 200);
    const response = await request();
    assert.equal(response.body.plan.id, planId);
    assert.equal(response.body.plan.status, 'approved');
    assert.ok(response.body.plan.acceptedAt);
  });

  it('keeps a plan private when the Coordinator rejects it', async () => {
    plans[0].status = 'submitted';
    const decision = await request(`/api/coordinator/graduation-plans/${planId}/decision`, {
      method: 'PATCH', token: token(coordinatorId, 'coordinator'), body: { decision: 'rejected', note: 'Revise the courses.' }
    });
    assert.equal(decision.status, 200);
    assert.equal(plans[0].status, 'draft');
    assert.equal((await request()).body.plan, null);
  });

  it('selects the latest accepted plan even when a newer draft or submitted plan exists', async () => {
    const original = structuredClone(plans[0]);
    plans.push(
      { ...original, _id: '6'.repeat(24), decidedAt: new Date('2026-11-02T10:00:00Z') },
      { ...original, _id: '7'.repeat(24), status: 'draft', decidedAt: new Date('2026-11-03T10:00:00Z') },
      { ...original, _id: '8'.repeat(24), status: 'submitted', decidedAt: new Date('2026-11-04T10:00:00Z') }
    );
    assert.equal((await request()).body.plan.id, '6'.repeat(24));
  });

  it('isolates two signed-in student accounts and rejects client-supplied student/status selectors', async () => {
    plans.push({ ...structuredClone(plans[0]), _id: '6'.repeat(24), student: otherId });
    assert.equal((await request()).body.plan.id, planId);
    assert.equal((await request(undefined, { token: token(otherId, 'advising_student') })).body.plan.id, '6'.repeat(24));
    for (const query of [`studentId=${otherId}`, 'studentEmail=other@student.guc.edu.eg', 'status=draft', `student[$ne]=${studentId}`]) {
      assert.equal((await request(`/api/graduation-plans/mine?${query}`)).status, 400);
    }
  });

  it('requires a valid unexpired login and an existing active student account', async () => {
    for (const auth of [null, 'invalid', token(studentId, 'advising-student', -1), token('bad-id'), token('9'.repeat(24))]) {
      assert.equal((await request(undefined, { token: auth })).status, 401);
    }
    users[0].isActive = false;
    assert.equal((await request()).status, 401);
    assert.equal(GraduationPlan.findOne.mock.calls.length, 0);
  });

  it('uses the current account role, supports both advising spellings, and refuses all other roles', async () => {
    for (const role of ['normal-student', 'normal_student', 'advisor', 'coordinator', 'administrator']) {
      users[0].role = role;
      assert.equal((await request()).status, 403);
    }
    assert.equal(GraduationPlan.findOne.mock.calls.length, 0);
    for (const role of ['advising-student', 'advising_student']) {
      users[0].role = role;
      assert.equal((await request()).status, 200);
    }
  });

  it('handles an accepted plan with no advisor, terms, acceptance date or exit exam', async () => {
    plans[0] = { _id: planId, student: studentId, status: 'approved' };
    const { body } = await request();
    assert.deepEqual(body.plan.terms, []);
    assert.equal(body.plan.totalCreditHours, 0);
    assert.equal(body.plan.advisor, null);
    assert.equal(body.plan.acceptedAt, null);
    assert.equal(body.plan.exitExam, null);
  });

  it('keeps student viewing read-only and prevents students accepting their own plan', async () => {
    const previous = structuredClone(plans);
    await request();
    await request();
    assert.deepEqual(plans, previous);
    assert.equal(GraduationPlan.updateOne.mock.calls.length, 0);
    for (const method of ['POST', 'PATCH', 'DELETE']) assert.equal((await request(undefined, { method })).status, 404);
    assert.equal((await request(`/api/coordinator/graduation-plans/${planId}/decision`, {
      method: 'PATCH', body: { decision: 'accepted' }
    })).status, 403);
  });
});

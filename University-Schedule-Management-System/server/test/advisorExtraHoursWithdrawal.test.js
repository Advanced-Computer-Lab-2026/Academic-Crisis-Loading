import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { AdvisorRequest, ExtraHoursRecord } from '../src/models/AdvisorRequest.js';

const id = value => value.repeat(24);
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) =>
  value?.$nin ? !value.$nin.includes(doc[key]) : String(doc[key]) === String(value));
let server, base, advisor, student, request, lastFilter;

async function withdraw({ requestId = id('a'), studentId = '52-50219', authenticated = true } = {}) {
  const token = jwt.sign({ id: id('3'), role: 'advisor' }, process.env.JWT_SECRET || 'supersecretkey123');
  const response = await fetch(`${base}/api/advisors/students/${studentId}/sprint2/requests/${requestId}/withdraw`, {
    method: 'POST', headers: authenticated ? { Authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
}

describe('Advisor withdrawal from extra-hours request history', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise(resolve => server.close(resolve)));
  afterEach(() => mock.restoreAll());
  beforeEach(() => {
    advisor = { _id: id('3'), role: 'advisor', isAdvisingAdvisor: true, isActive: true };
    student = { _id: id('1'), studentId: '52-50219', assignedAdvisor: id('3'), role: 'advising_student' };
    request = { _id: id('a'), student: id('1'), advisor: id('3'), decision: 'pending', settlementStatus: 'unpaid', reason: 'Graduation courses', cost: { total: 7200 } };
    lastFilter = null;
    mock.method(User, 'findById', async () => advisor);
    mock.method(User, 'findOne', filter => ({ select: () => ({ lean: async () => matches(student, filter) ? student : null }) }));
    mock.method(ExtraHoursRecord, 'findOneAndUpdate', async (filter, update) => {
      lastFilter = filter;
      if (!matches(request, filter)) return null;
      Object.assign(request, update.$set);
      return { toObject: () => structuredClone(request) };
    });
    mock.method(AdvisorRequest, 'findOneAndUpdate', async () => null);
  });

  it('withdraws an owned pending request without changing its course charges', async () => {
    const result = await withdraw();
    assert.equal(result.status, 200);
    assert.equal(result.body.request.status, 'withdrawn');
    assert.equal(request.decision, 'withdrawn');
    assert.equal(request.cost.total, 7200);
    assert.equal(request.settlementStatus, 'unpaid');
    assert.equal(String(lastFilter.advisor), id('3'));
    assert.equal(String(lastFilter.student), id('1'));
    assert.equal(lastFilter.decision, 'pending');
    assert.equal((await withdraw()).status, 409);
  });

  it('rejects a request already approved, rejected or withdrawn', async () => {
    for (const decision of ['approved', 'rejected', 'withdrawn']) {
      request.decision = decision;
      assert.equal((await withdraw()).status, 409, decision);
      assert.equal(request.decision, decision);
    }
  });

  it('rejects settled, refunded and cancelled requests even with a stale pending decision', async () => {
    for (const status of ['paid', 'deferred', 'refunded', 'cancelled']) {
      request.settlementStatus = status;
      assert.equal((await withdraw()).status, 409, status);
      assert.equal(request.decision, 'pending');
    }
  });

  it('protects other advisors and students from cross-request withdrawal', async () => {
    request.advisor = id('4');
    assert.equal((await withdraw()).status, 409);
    request.advisor = id('3');
    request.student = id('2');
    assert.equal((await withdraw()).status, 409);
    assert.equal((await withdraw({ studentId: 'different-student' })).status, 404);
    assert.equal(request.decision, 'pending');
  });

  it('requires authentication and an active advising advisor', async () => {
    assert.equal((await withdraw({ authenticated: false })).status, 401);
    for (const change of [{ role: 'coordinator' }, { role: 'advising_student' }, { isActive: false }, { isAdvisingAdvisor: false }]) {
      advisor = { _id: id('3'), role: 'advisor', isAdvisingAdvisor: true, isActive: true, ...change };
      assert.equal((await withdraw()).status, 403);
    }
    assert.equal(request.decision, 'pending');
  });

  it('allows only one of two simultaneous withdrawals', async () => {
    const results = await Promise.all([withdraw(), withdraw()]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    assert.equal(request.decision, 'withdrawn');
  });

  it('rejects malformed request identifiers without updating a request', async () => {
    assert.equal((await withdraw({ requestId: 'invalid' })).status, 400);
    assert.equal(lastFilter, null);
    assert.equal(request.decision, 'pending');
  });
});

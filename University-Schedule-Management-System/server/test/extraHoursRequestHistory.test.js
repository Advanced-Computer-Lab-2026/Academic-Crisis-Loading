import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Finance from '../src/models/Extrahoursfinancialrecord.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import { Registration } from '../src/models/Registration.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';

const id = value => value.repeat(24);
const secret = process.env.JWT_SECRET || 'supersecretkey123';
const token = (value, role = 'coordinator', options = {}) => jwt.sign({ id: id(value), role }, secret, options);
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) => value?.$in
  ? value.$in.map(String).includes(String(doc[key])) : String(doc[key]) === String(value));
let server, base, users, requests, records, requestFilter;

async function get(path = '/history', who = '1', auth = undefined) {
  const response = await fetch(`${base}/api/extra-hours-requests${path}`, {
    headers: auth === null ? {} : { Authorization: `Bearer ${auth || token(who)}` }
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

describe('Extra-hours request status and decision history for three roles', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise(resolve => server.close(resolve)));
  afterEach(() => mock.restoreAll());
  beforeEach(() => {
    users = [
      { _id: id('1'), role: 'advising_student', name: 'Student One', studentId: '64-10001', currentSemester: '5', academicStanding: 'Good Academic Standing', isActive: true },
      { _id: id('2'), role: 'advising-student', name: 'Student Two', isActive: true },
      { _id: id('3'), role: 'advisor', name: 'Advisor One', isActive: true },
      { _id: id('4'), role: 'advisor', name: 'Advisor Two', isActive: true },
      { _id: id('5'), role: 'coordinator', name: 'Coordinator One', isActive: true },
      { _id: id('6'), role: 'normal-student', isActive: true },
      { _id: id('7'), role: 'advising_student', isActive: false },
      { _id: id('8'), role: 'administrator', isActive: true }
    ];
    requests = [{
      _id: id('a'), student: id('1'), advisor: id('3'), decision: 'approved', decidedBy: id('5'),
      decidedAt: new Date('2026-11-02T10:00:00Z'), decisionNote: 'Approved by Coordinator.',
      submittedAt: new Date('2026-11-01T10:00:00Z'), term: { season: 'Winter', academicYear: '2026-2027' },
      settlementStatus: 'awaiting-choice',
      courses: [{ code: 'CSEN 101', hours: 1, kind: 'new' }, { code: 'MATH 101', hours: 1, kind: 'repeated' }],
      eligibility: { standardAllowance: 30, requestedHours: 2, totalHoursAfter: 32, graduatingWithinOneYear: false },
      cost: { currency: 'EGP', total: 1800, items: [
        { code: 'CSEN 101', hours: 1, kind: 'new', ratePerHour: 800, amount: 800 },
        { code: 'MATH 101', hours: 1, kind: 'repeated', ratePerHour: 1000, amount: 1000 }
      ] }
    }, { _id: id('b'), student: id('2'), advisor: id('4'), decision: 'pending', submittedAt: new Date('2026-11-03T10:00:00Z'), courses: [] }];
    records = [{
      _id: id('c'), student: id('1'), requestId: id('a'), courseIndex: 0, courses: [{ courseCode: 'CSEN 101' }],
      status: 'Paid', settlementOption: 'pay-now', amountPiasters: 80000,
      date: new Date('2026-11-04T10:00:00Z'), transactionReference: 'TXN-101', gatewayCheckoutSessionId: 'PRIVATE-CHECKOUT',
      statusHistory: [{ status: 'Awaiting Payment Choice', at: new Date('2026-11-02T10:00:00Z') }, { status: 'Paid', at: new Date('2026-11-04T10:00:00Z') }]
    }, {
      _id: id('d'), student: id('1'), requestId: id('a'), courseIndex: 1, courses: [{ courseCode: 'MATH 101' }],
      status: 'Deferred to Next Installment', settlementOption: 'next-installment', amountPiasters: 100000,
      date: new Date('2026-11-05T10:00:00Z'), deferredChargeReference: 'DEF-101',
      statusHistory: [{ status: 'Deferred to Next Installment', at: new Date('2026-11-05T10:00:00Z') }]
    }];
    requestFilter = null;
    mock.method(User, 'findById', value => ({ select: () => ({ lean: async () => users.find(user => user._id === String(value)) || null }) }));
    mock.method(User, 'find', filter => ({ select: () => ({ lean: async () => users.filter(user => matches(user, filter)) }) }));
    mock.method(ExtraHoursRequest, 'find', filter => {
      requestFilter = filter;
      return { sort: () => ({ lean: async () => requests.filter(request => matches(request, filter)) }) };
    });
    mock.method(ExtraHoursRequest, 'findOne', filter => ({ lean: async () => requests.find(request => matches(request, filter)) || null }));
    mock.method(ExtraHoursRequest, 'findById', value => ({ lean: async () => requests.find(request => request._id === String(value)) || null }));
    mock.method(ExtraHoursRequest, 'updateOne', async (filter, update) => {
      const request = requests.find(request => matches(request, filter));
      if (!request) return { matchedCount: 0 };
      Object.assign(request, update.$set || {});
      return { matchedCount: 1 };
    });
    mock.method(GraduationPlan, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
    // The student's schedule already uses the full standard allowance (30 h in semester 5), so extra hours can be approved.
    mock.method(Registration, 'find', () => ({ populate: () => ({ lean: async () => [{ student: id('1'), course: { code: 'R1', creditHours: 30 } }] }) }));
    mock.method(ScheduleDraft, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
    mock.method(Finance, 'find', filter => ({ lean: async () => records.filter(record => matches(record, filter)) }));
  });

  it('scopes students to their requests, advisors to their submissions, and coordinators to all requests', async () => {
    assert.deepEqual((await get()).body.requests.map(request => request.id), [id('a')]);
    assert.deepEqual(requestFilter, { student: id('1') });
    assert.deepEqual((await get('/history', '2')).body.requests.map(request => request.id), [id('b')]);
    assert.deepEqual((await get('/history', '3')).body.requests.map(request => request.id), [id('a')]);
    assert.deepEqual(requestFilter, { advisor: id('3') });
    assert.equal((await get('/history', '5')).body.requests.length, 2);
    assert.deepEqual(requestFilter, {});
  });

  it('shows the Coordinator decision, response, date and mixed per-course settlement states', async () => {
    const response = await get(`/${id('a')}/history`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const request = response.body.request;
    assert.deepEqual(request.decision, { status: 'approved', at: '2026-11-02T10:00:00.000Z', coordinator: 'Coordinator One', note: 'Approved by Coordinator.' });
    assert.deepEqual(request.currentStatuses, ['Paid', 'Deferred to Next Installment']);
    assert.equal(request.courses[0].status, 'Paid');
    assert.equal(request.courses[1].status, 'Deferred to Next Installment');
    assert.ok(request.history.some(event => event.kind === 'decision' && event.actor === 'Coordinator One'));
    assert.ok(!JSON.stringify(request).includes('PRIVATE-CHECKOUT'));
    const dates = request.history.map(event => new Date(event.at).getTime());
    assert.deepEqual(dates, [...dates].sort((a, b) => a - b));
  });

  it('includes all six payment states and preserves paid/deferred history after refund and cancellation', async () => {
    requests[0].settlementStatus = 'paid';
    requests[0].settlementHistory = [{ courseIndex: 0, courseCode: 'CSEN 101', status: 'Failed', at: new Date('2026-11-03T10:00:00Z'), note: 'Insufficient wallet balance.' }];
    records[0].status = 'Refunded';
    records[0].statusHistory.push({ status: 'Refunded', at: new Date('2026-11-06T10:00:00Z'), note: 'Refund approved.' });
    records[1].status = 'Cancelled';
    records[1].statusHistory.push({ status: 'Cancelled', at: new Date('2026-11-07T10:00:00Z') });
    const { request } = (await get(`/${id('a')}/history`)).body;
    assert.deepEqual(request.currentStatuses, ['Refunded', 'Cancelled']);
    for (const status of ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded']) {
      assert.ok(request.history.some(event => event.status === status), status);
    }
  });

  it('does not label a partially settled request as fully paid', async () => {
    records.pop();
    const { request } = (await get(`/${id('a')}/history`)).body;
    assert.deepEqual(request.currentStatuses, ['Paid', 'Awaiting Payment Choice']);
  });

  it('keeps a confirmed paid course current when a competing attempt fails later', async () => {
    requests[0].settlementHistory = [{ courseIndex: 0, courseCode: 'CSEN 101', status: 'Failed', at: new Date('2026-11-08T10:00:00Z') }];
    const { request } = (await get(`/${id('a')}/history`)).body;
    assert.equal(request.courses[0].status, 'Paid');
    assert.ok(request.history.some(event => event.status === 'Failed'));
  });

  it('uses current financial states in the existing Coordinator details as well', async () => {
    records[0].status = 'Refunded';
    records[0].statusHistory.push({ status: 'Refunded', at: new Date('2026-11-06T10:00:00Z') });
    const response = await fetch(`${base}/api/coordinator/extra-hours-requests/${id('a')}`, {
      headers: { Authorization: `Bearer ${token('5')}` }
    });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).settlement.statuses, ['Refunded', 'Deferred to Next Installment']);
  });

  it('reads the actual Coordinator decision endpoint and then exposes its result in history', async () => {
    requests[0].decision = 'pending';
    records = [];
    const response = await fetch(`${base}/api/coordinator/extra-hours-requests/${id('a')}/decision`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${token('5')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', note: 'Reviewed and approved.' })
    });
    assert.equal(response.status, 200);
    const { request } = (await get(`/${id('a')}/history`)).body;
    assert.equal(request.decision.note, 'Reviewed and approved.');
    assert.deepEqual(request.currentStatuses, ['Awaiting Payment Choice']);
    assert.equal(request.history.filter(event => event.kind === 'decision').length, 1);
  });

  it('shows pending, rejected and withdrawn requests without inventing settlement', async () => {
    records = [];
    for (const decision of ['pending', 'rejected', 'withdrawn']) {
      requests[0].decision = decision;
      const { request } = (await get(`/${id('a')}/history`)).body;
      assert.equal(request.decision.status, decision);
      assert.deepEqual(request.currentStatuses, []);
      if (decision === 'pending') assert.equal(request.decision.note, null);
    }
  });

  it('retains legacy finance records whose current status has no saved status-history entry', async () => {
    records[0].statusHistory = [];
    const { request } = (await get(`/${id('a')}/history`)).body;
    assert.ok(request.history.some(event => event.status === 'Paid' && event.recordId === id('c')));
  });

  it('returns 404 for requests outside the viewer scope and excludes mismatched finance ownership', async () => {
    assert.equal((await get(`/${id('b')}/history`)).status, 404);
    assert.equal((await get(`/${id('a')}/history`, '4')).status, 404);
    assert.equal((await get(`/${id('a')}/history`, '3')).status, 200);
    records[0].student = id('2');
    assert.equal((await get(`/${id('a')}/history`)).body.request.courses[0].status, 'Awaiting Payment Choice');
  });

  it('checks authentication, current roles, activation, identifiers and student-selector injection', async () => {
    assert.equal((await get('/history', '1', null)).status, 401);
    assert.equal((await get('/history', '1', token('1', 'coordinator', { expiresIn: -1 }))).status, 401);
    for (const value of ['6', '8']) assert.equal((await get('/history', value)).status, 403);
    assert.equal((await get('/history', '7')).status, 401);
    assert.equal((await get('/history', '9')).status, 401);
    assert.equal((await get('/invalid/history')).status, 400);
    assert.equal((await get(`/history?student=${id('2')}`)).status, 400);
    // The student token claims Coordinator; the database role still scopes it.
    assert.equal((await get()).body.requests.length, 1);
  });

  it('returns empty history lists and never changes requests or financial records when read', async () => {
    const before = structuredClone({ requests, records });
    await get();
    await get(`/${id('a')}/history`, '3');
    assert.deepEqual({ requests, records }, before);
    requests = [];
    assert.deepEqual((await get()).body, { requests: [] });
  });
});

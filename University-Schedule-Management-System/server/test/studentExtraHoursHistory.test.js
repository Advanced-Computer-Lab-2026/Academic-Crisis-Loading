import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../src/models/Extrahoursfinancialrecord.js';

const id = value => value.repeat(24);
const studentId = id('1');
const otherStudentId = id('2');
const secret = process.env.JWT_SECRET || 'supersecretkey123';
const tokenFor = (accountId, options = {}) => jwt.sign({ id: accountId, role: 'coordinator' }, secret, options);
const endpoint = '/api/extra-hours-requests/me/payment-history';
let server, baseUrl, users, finance, requests, financeFilter, requestFilter, sort;

async function get(query = '', token = tokenFor(studentId)) {
  const response = await fetch(`${baseUrl}${endpoint}${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return { response, status: response.status, body: await response.json() };
}

describe('Advising Student extra-hours payment and deferred-charge history', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise(resolve => server.close(resolve)));
  afterEach(() => mock.restoreAll());

  beforeEach(() => {
    users = {
      [studentId]: { role: 'advising-student', isActive: true },
      [otherStudentId]: { role: 'advising_student', isActive: true }
    };
    requests = [
      { _id: id('a'), student: studentId, decision: 'approved', term: { season: 'Winter', academicYear: '2026-2027' } },
      { _id: id('b'), student: studentId, decision: 'withdrawn', term: { season: 'Spring', academicYear: '2025-2026' } },
      { _id: id('c'), student: studentId, decision: 'approved', term: { season: 'Winter', academicYear: '2025-2026' } },
      { _id: id('d'), student: otherStudentId, term: { season: 'Summer', academicYear: '2027-2028' } }
    ];
    finance = [
      { _id: id('6'), student: studentId, requestId: id('c'), amountPiasters: 300000, settlementOption: 'next-installment', status: 'Deferred to Next Installment', date: new Date('2025-10-20T10:00:00Z'), courses: [{ courseCode: 'CSEN 301', hours: 3 }] },
      { _id: id('4'), student: studentId, requestId: id('a'), courseIndex: 0, amountPiasters: 300000, settlementOption: 'pay-now', status: 'Paid', date: new Date('2026-10-15T10:00:00Z'), courses: [{ courseCode: 'MATH 101', hours: 1 }, { courseCode: 'MATH 201', hours: 2 }], studentName: 'Private name', reversal: { reason: 'Staff-only reason' } },
      { _id: id('5'), student: studentId, requestId: id('b'), amountPiasters: 200000, settlementOption: 'next-installment', status: 'Deferred to Next Installment', date: new Date('2026-03-10T10:00:00Z'), courses: [{ courseCode: 'CSEN 201', hours: 2 }] },
      { _id: id('7'), student: otherStudentId, requestId: id('d'), amountPiasters: 999999, settlementOption: 'pay-now', status: 'Paid', date: new Date('2026-11-11T10:00:00Z'), courses: [] }
    ];
    financeFilter = null;
    requestFilter = null;
    mock.method(User, 'findById', accountId => ({ select: () => ({ lean: async () => users[accountId] || null }) }));
    mock.method(ExtraHoursFinancialRecord, 'find', filter => {
      financeFilter = filter;
      return { select: () => ({ sort: order => {
        sort = order;
        return { lean: async () => finance.filter(record => record.student === filter.student)
          .sort((a, b) => Number(b.date) - Number(a.date) || String(b._id).localeCompare(String(a._id))) };
      } }) };
    });
    mock.method(ExtraHoursRequest, 'find', filter => {
      requestFilter = filter;
      return { select: () => ({ lean: async () => requests.filter(request =>
        request.student === filter.student && filter._id.$in.includes(request._id)
      ) }) };
    });
  });

  it('returns newest-first records, credit hours, amounts, settlement options, statuses and accurate totals', async () => {
    const { status, body, response } = await get();
    assert.equal(status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(financeFilter, { student: studentId });
    assert.deepEqual(sort, { date: -1, _id: -1 });
    assert.deepEqual(body.summary, { total: 3, paid: 1, deferred: 2 });
    assert.deepEqual(body.records.map(record => record.id), [id('4'), id('5'), id('6')]);
    assert.deepEqual(body.records.map(record => record.amount), [3000, 2000, 3000]);
    assert.deepEqual(body.records.map(record => record.totalHours), [3, 2, 3]);
    assert.deepEqual(body.records.map(record => record.settlementOption), ['pay-now', 'next-installment', 'next-installment']);
    assert.deepEqual(body.records.map(record => record.status), ['Paid', 'Deferred to Next Installment', 'Deferred to Next Installment']);
    assert.equal(body.records[0].currency, 'EGP');
    assert.equal(body.records[0].date, '2026-10-15T10:00:00.000Z');
    assert.deepEqual(body.records[0].term, requests[0].term);
    assert.equal(body.records[0].studentName, undefined);
    assert.equal(body.records[0].reversal, undefined);
  });

  it('keeps historical records for withdrawn requests and includes failed, cancelled and refunded states', async () => {
    assert.equal((await get()).body.records[1].term.season, 'Spring');
    finance.push(...['Awaiting Payment Choice', 'Failed', 'Cancelled', 'Refunded'].map((status, index) => ({
      _id: `status-${index}`, student: studentId, requestId: id('b'), amountPiasters: 100,
      settlementOption: null, status, date: new Date(), courses: []
    })));
    const { body } = await get();
    assert.deepEqual(body.summary, { total: 7, paid: 1, deferred: 2 });
    for (const status of ['Awaiting Payment Choice', 'Failed', 'Cancelled', 'Refunded']) {
      assert.ok(body.records.some(record => record.status === status));
    }
    assert.equal(requestFilter.decision, undefined);
  });

  it('isolates financial history and request terms by the authenticated student', async () => {
    const { body } = await get('', tokenFor(otherStudentId));
    assert.deepEqual(financeFilter, { student: otherStudentId });
    assert.equal(requestFilter.student, otherStudentId);
    assert.equal(body.records.length, 1);
    assert.equal(body.records[0].id, id('7'));
    assert.deepEqual(body.summary, { total: 1, paid: 1, deferred: 0 });
    finance[0].requestId = id('d');
    assert.equal((await get()).body.records.find(record => record.id === id('6')).term, null);
  });

  it('retains charges when the source request is missing or uses a legacy reference', async () => {
    requests = [];
    finance[0].requestId = 'EH-LEGACY-001';
    const { body } = await get();
    assert.equal(body.records.length, 3);
    assert.ok(body.records.every(record => record.term === null));
    assert.ok(!requestFilter._id.$in.includes('EH-LEGACY-001'));
  });

  it('returns an empty list and zero counts without looking up unrelated requests', async () => {
    finance = finance.filter(record => record.student !== studentId);
    const { body } = await get();
    assert.deepEqual(body, { summary: { total: 0, paid: 0, deferred: 0 }, records: [] });
    assert.equal(requestFilter, null);
  });

  it('rejects missing, expired, invalid and malformed-identity tokens', async () => {
    for (const token of [null, 'invalid-token', tokenFor(studentId, { expiresIn: -1 }), tokenFor('invalid-id')]) {
      assert.equal((await get('', token)).status, 401);
    }
    assert.equal(financeFilter, null);
  });

  it('rechecks current account activation and role instead of trusting JWT role claims', async () => {
    for (const role of ['normal-student', 'advisor', 'coordinator', 'administrator']) {
      users[studentId].role = role;
      assert.equal((await get()).status, 403, role);
    }
    users[studentId] = { role: 'advising_student', isActive: false };
    assert.equal((await get()).status, 401);
    delete users[studentId];
    assert.equal((await get()).status, 401);
    assert.equal(financeFilter, null);
  });

  it('rejects client-supplied student selectors and leaves finance and requests unchanged', async () => {
    const before = structuredClone({ finance, requests });
    for (const query of [`?studentId=${otherStudentId}`, '?studentEmail=other@student.guc.edu.eg', '?status=Paid']) {
      assert.equal((await get(query)).status, 400);
    }
    assert.equal(financeFilter, null);
    await get();
    assert.deepEqual({ finance, requests }, before);
  });
});

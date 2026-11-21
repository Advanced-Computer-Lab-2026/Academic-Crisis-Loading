import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { ExtraHoursFinancialRecord } from '../src/models/Extrahoursfinancialrecord.js';
import { buildFinanceFilter, validateFinanceQuery, toFinanceCsv } from '../src/utils/financeFilters.js';

const secret = process.env.JWT_SECRET || 'supersecretkey123';
const idOf = (c) => c.repeat(24);
const tokenFor = (id, role) => jwt.sign({ id, role }, secret);
let server, baseUrl, accounts, captured;

const records = [
  { _id: idOf('a'), studentId: '64-10001', studentName: 'Omar Hassan', requestId: 'R-1', amountPiasters: 300000,
    settlementOption: 'pay-now', paymentMethod: 'wallet', transactionReference: 'TXN-1', deferredChargeReference: null,
    date: new Date('2026-11-01T10:00:00Z'), status: 'Paid',
    courses: [{ courseCode: 'CSEN 301', hours: 3, hourType: 'repeated', pricePerHourPiasters: 100000 }], statusHistory: [] },
  { _id: idOf('b'), studentId: '64-10002', studentName: 'Laila, "L" Mostafa', requestId: 'R-2', amountPiasters: 240000,
    settlementOption: 'next-installment', paymentMethod: null, transactionReference: null, deferredChargeReference: '=DEF-2',
    date: new Date('2026-11-03T10:00:00Z'), status: 'Deferred to Next Installment', courses: [], statusHistory: [] }
];

async function call(path, role = 'coordinator', auth = true) {
  const headers = auth ? { Authorization: `Bearer ${tokenFor(idOf('1'), role)}` } : {};
  const res = await fetch(`${baseUrl}${path}`, { headers });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, body: type.includes('json') ? await res.json() : await res.text() };
}

describe('Requirements 98-101 and 127: extra-hours financial records', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  beforeEach(() => {
    accounts = { [idOf('1')]: { role: 'coordinator', isActive: true } };
    captured = null;
    mock.method(User, 'findById', () => ({ select: async () => accounts[idOf('1')] }));
    mock.method(ExtraHoursFinancialRecord, 'find', (filter) => {
      captured = filter;
      const matched = records.filter(row =>
        (!filter.status || row.status === filter.status) &&
        (!filter.settlementOption || row.settlementOption === filter.settlementOption) &&
        (!filter.$or || filter.$or.some(part => Object.entries(part).some(([key, rx]) => rx.test(row[key] || '')))) &&
        (!filter.date?.$gte || row.date >= filter.date.$gte) &&
        (!filter.date?.$lt || row.date < filter.date.$lt));
      return { sort: () => ({ lean: async () => matched }) };
    });
    mock.method(ExtraHoursFinancialRecord, 'findById', (id) => ({ lean: async () => records.find((r) => String(r._id) === id) || null }));
  });
  afterEach(() => mock.restoreAll());

  it('rejects requests without a token', async () => {
    assert.equal((await call('/api/extra-hours-finance', 'coordinator', false)).status, 401);
  });
  it('rejects advisors and deactivated accounts', async () => {
    accounts[idOf('1')] = { role: 'advisor', isActive: true };
    assert.equal((await call('/api/extra-hours-finance')).status, 403);
    accounts[idOf('1')] = { role: 'administrator', isActive: false };
    assert.equal((await call('/api/extra-hours-finance')).status, 403);
  });
  it('lists records with EGP amounts and a reference (98)', async () => {
    accounts[idOf('1')].role = 'administrator';
    const { status, body } = await call('/api/extra-hours-finance', 'administrator');
    assert.equal(status, 200);
    assert.equal(body.count, 2);
    assert.equal(body.records[0].amount, 3000);
    assert.equal(body.records[1].reference, '=DEF-2');
  });
  it('builds search and filter conditions (99, 100)', async () => {
    await call('/api/extra-hours-finance?q=64-1&status=Paid&settlementOption=pay-now&dateFrom=2026-11-01&dateTo=2026-11-02');
    assert.equal(captured.status, 'Paid');
    assert.equal(captured.settlementOption, 'pay-now');
    assert.equal(captured.$or.length, 4);
    assert.equal(captured.date.$lt.toISOString(), '2026-11-02T22:00:00.000Z');
  });
  it('rejects bad filters with 400', async () => {
    for (const qs of ['status=Nope', 'dateFrom=2026-13-40', 'dateFrom=2026-11-05&dateTo=2026-11-01', 'bogus=1']) {
      assert.equal((await call(`/api/extra-hours-finance?${qs}`)).status, 400, qs);
    }
  });
  it('opens one record with course lines (101)', async () => {
    const ok = await call(`/api/extra-hours-finance/${idOf('a')}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.record.courses[0].subtotal, 3000);
    assert.equal((await call(`/api/extra-hours-finance/${idOf('c')}`)).status, 404);
    assert.equal((await call('/api/extra-hours-finance/not-an-id')).status, 400);
  });
  it('exports a safe CSV of the filtered records (127)', async () => {
    const res = await call('/api/extra-hours-finance/export?status=Paid');
    assert.equal(res.status, 200);
    assert.match(res.type, /text\/csv/);
    assert.ok(res.body.includes('Transaction Reference'));
    assert.ok(res.body.includes('Omar Hassan'));
    assert.ok(!res.body.includes('Laila'), 'export excludes records outside the active filter');
    assert.equal(captured.status, 'Paid');
    const all = await call('/api/extra-hours-finance/export');
    assert.ok(all.body.includes('"Laila, ""L"" Mostafa"'), 'quotes and commas are escaped');
    assert.ok(all.body.includes("'=DEF-2"), 'formula-looking text is neutralised');
  });
  it('helpers: empty query gives empty filter; csv has header', () => {
    assert.deepEqual(buildFinanceFilter({}), {});
    assert.equal(validateFinanceQuery({}).error, undefined);
    assert.ok(toFinanceCsv([]).startsWith('\uFEFFRecord ID'));
  });
});

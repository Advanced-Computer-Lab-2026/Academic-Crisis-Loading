import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Wallet } from '../src/models/Wallet.js';
import { Notification } from '../src/models/Notification.js';
import { ExtraHoursFinancialRecord as Record } from '../src/models/ExtraHoursFinancialRecord.js';
import { reversalEligibility } from '../src/utils/reversalRules.js';

const secret = process.env.JWT_SECRET || 'supersecretkey123';
const STAFF = '1'.repeat(24);
const STUDENT = '2'.repeat(24);
const REC = (c) => c.repeat(24);
let server, baseUrl, records, wallet, user, account, notified, failWalletWrite;

const baseRecord = (over) => ({
  _id: REC('a'), student: STUDENT, studentId: '64-10001', requestId: 'R-1', amountPiasters: 300000, status: 'Paid',
  settlementOption: 'pay-now', paymentMethod: 'wallet', transactionReference: 'TXN-1', deferredChargeReference: null,
  requestCancelledAt: new Date('2026-11-05'), deferredChargePaidAt: null, reversal: null, date: new Date(),
  courses: [{ courseCode: 'CSEN 301', hours: 3, hourType: 'repeated', pricePerHourPiasters: 100000 }], statusHistory: [], ...over
});

// tiny stand-ins for the parts of MongoDB these tests need
const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
function matches(doc, filter) {
  return Object.entries(filter).every(([k, cond]) => {
    const v = get(doc, k);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && '$ne' in cond) return v !== cond.$ne;
    if (cond === null) return v === null || v === undefined;
    return String(v) === String(cond);
  });
}
function apply(doc, update) {
  for (const [k, v] of Object.entries(update.$set || {})) {
    const parts = k.split('.');
    let t = doc;
    parts.slice(0, -1).forEach((p) => { t = t[p]; });
    t[parts.at(-1)] = v;
  }
  for (const [k, v] of Object.entries(update.$push || {})) doc[k].push(v);
}

async function reverse(id, body, auth = true) {
  const headers = { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${jwt.sign({ id: STAFF, role: 'coordinator' }, secret)}` } : {}) };
  const res = await fetch(`${baseUrl}/api/extra-hours-finance/${id}/reversal`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe('Requirement 102: refund a paid charge / cancel a deferred charge', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  beforeEach(() => {
    records = { [REC('a')]: baseRecord(), [REC('b')]: baseRecord({ _id: REC('b'), status: 'Deferred to Next Installment', settlementOption: 'next-installment', transactionReference: null, deferredChargeReference: 'DEF-1', requestId: 'R-2' }) };
    wallet = { _id: 'w1', student: STUDENT, balancePiasters: 10000, transactions: [{ type: 'payment', relatedPayment: 'TXN-1', amountPiasters: 300000 }] };
    user = { schedule: [{ courseCode: 'CSEN 301', extraHoursRequestId: 'R-1' }, { courseCode: 'MATH 101', extraHoursRequestId: 'R-1' }] };
    account = { _id: STAFF, role: 'coordinator', isActive: true, fullName: 'Dr. Sara Nabil Farouk', email: 'sara.nabil@guc.edu.eg' };
    notified = []; failWalletWrite = false;

    mock.method(User, 'findById', () => ({
      select: (fields) => (fields === 'schedule' ? { lean: async () => user } : Promise.resolve(account))
    }));
    mock.method(User, 'find', () => ({ select() { return this; }, lean: async () => [] }));
    mock.method(User, 'updateOne', async (_f, update) => {
      const removed = update.$pull.schedule;
      user.schedule = user.schedule.filter(entry => !(entry.extraHoursRequestId === removed.extraHoursRequestId && removed.courseCode.$in.includes(entry.courseCode)));
    });
    mock.method(Record, 'findById', (id) => ({ lean: async () => (records[id] ? structuredClone(records[id]) : null) }));
    mock.method(Record, 'findOneAndUpdate', (filter, update) => ({
      lean: async () => {
        const doc = records[String(filter._id)];
        if (!doc || !matches(doc, Object.fromEntries(Object.entries(filter).filter(([k]) => k !== '_id')))) return null;
        apply(doc, update);
        return structuredClone(doc);
      }
    }));
    mock.method(Wallet, 'findOne', async () => (wallet ? structuredClone(wallet) : null));
    mock.method(Wallet, 'findOneAndUpdate', async (filter, update) => {
      if (failWalletWrite) throw new Error('db down');
      if (!wallet || wallet.balancePiasters !== filter.balancePiasters) return null;
      apply(wallet, update);
      return wallet;
    });
    mock.method(Wallet, 'create', async (doc) => { wallet = { _id: 'w2', ...doc }; return wallet; });
    mock.method(Notification, 'create', async (n) => { notified.push(n); return n; });
  });
  afterEach(() => mock.restoreAll());

  it('rules: only cancelled requests with a Paid or unpaid Deferred record qualify', () => {
    assert.equal(reversalEligibility(baseRecord()).action, 'refund');
    assert.equal(reversalEligibility(baseRecord({ status: 'Deferred to Next Installment' })).action, 'cancel');
    assert.match(reversalEligibility(baseRecord({ requestCancelledAt: null })).reason, /not been cancelled/);
    assert.match(reversalEligibility(baseRecord({ status: 'Failed' })).reason, /cannot be refunded/);
    assert.match(reversalEligibility(baseRecord({ status: 'Deferred to Next Installment', deferredChargePaidAt: new Date() })).reason, /already been paid/);
    assert.match(reversalEligibility(baseRecord({ reversal: { type: 'refund' } })).reason, /already been reversed/);
  });

  it('requires a coordinator/administrator and a reason', async () => {
    assert.equal((await reverse(REC('a'), { reason: 'Request cancelled' }, false)).status, 401);
    assert.equal((await reverse(REC('a'), {})).status, 400);
    assert.equal((await reverse(REC('a'), { reason: 'no' })).status, 400);
    account.role = 'advisor';
    assert.equal((await reverse(REC('a'), { reason: 'Request cancelled' })).status, 403);
  });

  it('refunds a paid charge to the wallet, revokes the hours and keeps the history', async () => {
    const res = await reverse(REC('a'), { reason: 'Student cancelled the request' });
    assert.equal(res.status, 200);
    assert.equal(res.body.record.status, 'Refunded');
    assert.equal(res.body.record.reversal.performedByName, 'Dr. Sara Nabil Farouk');
    assert.equal(res.body.record.reversal.performedByEmail, 'sara.nabil@guc.edu.eg');
    assert.equal(res.body.record.reversal.completed, true);
    assert.equal(res.body.record.reversal.scheduleEntriesRemoved, 1);
    assert.deepEqual(res.body.record.reversal.revokedCourses, ['CSEN 301']);
    assert.equal(wallet.balancePiasters, 310000);
    const credit = wallet.transactions.at(-1);
    assert.equal(credit.type, 'refund');
    assert.equal(credit.resultingBalancePiasters, 310000);
    assert.equal(credit.relatedRequest, 'R-1');
    assert.equal(user.schedule.length, 1);
    assert.equal(notified.length, 1);
    assert.equal(records[REC('a')].statusHistory.at(-1).status, 'Refunded');
  });

  it('never refunds twice', async () => {
    assert.equal((await reverse(REC('a'), { reason: 'Student cancelled' })).status, 200);
    const second = await reverse(REC('a'), { reason: 'Student cancelled' });
    assert.equal(second.status, 409);
    assert.equal(wallet.balancePiasters, 310000);
    assert.equal(wallet.transactions.filter((t) => t.type === 'refund').length, 1);
  });

  it('creates the wallet if the student has none', async () => {
    wallet = null;
    assert.equal((await reverse(REC('a'), { reason: 'Student cancelled' })).status, 200);
    assert.equal(wallet.balancePiasters, 300000);
  });

  it('cancels an unpaid deferred charge without touching the wallet', async () => {
    const res = await reverse(REC('b'), { reason: 'Request cancelled by advisor' });
    assert.equal(res.status, 200);
    assert.equal(res.body.record.status, 'Cancelled');
    assert.equal(res.body.record.reversal.type, 'cancel');
    assert.equal(wallet.balancePiasters, 10000);
    assert.equal(wallet.transactions.length, 1);
  });

  it('refuses requests that are not cancelled, not eligible, or already paid via installment', async () => {
    records[REC('a')].requestCancelledAt = null;
    assert.match((await reverse(REC('a'), { reason: 'Student cancelled' })).body.message, /not been cancelled/);
    records[REC('b')].deferredChargePaidAt = new Date();
    assert.equal((await reverse(REC('b'), { reason: 'Request cancelled' })).status, 409);
    records[REC('a')].status = 'Awaiting Payment Choice';
    records[REC('a')].requestCancelledAt = new Date();
    assert.equal((await reverse(REC('a'), { reason: 'Student cancelled' })).status, 409);
    assert.equal(wallet.balancePiasters, 10000);
  });

  it('changes nothing when the wallet cannot be credited', async () => {
    failWalletWrite = true;
    const res = await reverse(REC('a'), { reason: 'Student cancelled' });
    assert.equal(res.status, 500);
    assert.equal(records[REC('a')].status, 'Paid');
    assert.equal(records[REC('a')].reversal, null);
    assert.equal(wallet.balancePiasters, 10000);
    failWalletWrite = false;
    assert.equal((await reverse(REC('a'), { reason: 'Student cancelled' })).status, 200);
  });

  it('returns 404 and 400 for unknown or malformed ids', async () => {
    assert.equal((await reverse(REC('c'), { reason: 'Student cancelled' })).status, 404);
    assert.equal((await reverse('nope', { reason: 'Student cancelled' })).status, 400);
  });
});

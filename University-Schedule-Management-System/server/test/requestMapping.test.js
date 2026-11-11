import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapRequestToRecord, planSync } from '../src/utils/requestMapping.js';
import { ExtraHoursFinancialRecord } from '../src/models/ExtraHoursFinancialRecord.js';

// The two real approved requests from the database (only the fields the mapping reads).
const paidWithWallet = {
  _id: '65f0e0000000000000000009', student: '64a00000000000000000000f',
  studentInfo: { studentId: '52-60733', name: 'Adam Sherif Nabil' },
  courses: [{ code: 'DMET 502', kind: 'new', hours: 3 }],
  cost: { currency: 'EGP', items: [{ code: 'DMET 502', kind: 'new', hours: 3, ratePerHour: 800, amount: 2400 }], total: 2400 },
  decision: 'approved', decidedAt: new Date('2026-02-12T10:00:00Z'), decisionNote: 'Approved.',
  settlementOption: 'wallet', settlementStatus: 'paid', createdAt: new Date('2026-02-10T09:20:00Z'), updatedAt: new Date('2026-02-14T11:00:00Z')
};
const awaitingChoice = {
  _id: '65f0e0000000000000000005', student: '64a00000000000000000000f',
  studentInfo: { studentId: '52-60733', name: 'Adam Sherif Nabil' },
  cost: { currency: 'EGP', total: 3600, items: [
    { code: 'HUMA 301', kind: 'new', hours: 2, ratePerHour: 800, amount: 1600 },
    { code: 'HUMA 201', kind: 'repeated', hours: 2, ratePerHour: 1000, amount: 2000 }] },
  decision: 'approved', decidedAt: new Date('2026-10-14T12:00:00Z'), decisionNote: 'Approved. Student to choose how to pay.',
  settlementOption: null, settlementStatus: 'awaiting-choice', createdAt: new Date('2026-10-12T10:10:00Z'), updatedAt: new Date('2026-10-14T12:00:00Z')
};

describe('real extra-hours requests -> financial records', () => {
  it('maps a request paid from the wallet', () => {
    const { record } = mapRequestToRecord(paidWithWallet, { paymentRef: 'WTX-77' });
    assert.equal(record.status, 'Paid');
    assert.equal(record.settlementOption, 'pay-now');
    assert.equal(record.paymentMethod, 'wallet');
    assert.equal(record.amountPiasters, 240000);
    assert.equal(record.studentId, '52-60733');
    assert.equal(record.requestId, '65f0e0000000000000000009');
    assert.equal(record.transactionReference, 'WTX-77');
    assert.deepEqual(record.courses, [{ courseCode: 'DMET 502', hours: 3, hourType: 'new', pricePerHourPiasters: 80000 }]);
    assert.equal(record.date.toISOString(), '2026-02-14T11:00:00.000Z');
  });

  it('uses the real wallet payment reference when one is known', () => {
    assert.equal(mapRequestToRecord(paidWithWallet, { paymentRef: 'WTX-77' }).record.transactionReference, 'WTX-77');
  });

  it('does not fabricate a successful payment reference from an approved request status', () => {
    assert.match(mapRequestToRecord(paidWithWallet).skip, /no confirmed payment reference/);
  });

  it('maps a request still awaiting the payment choice, with both course lines', () => {
    const { record } = mapRequestToRecord(awaitingChoice);
    assert.equal(record.status, 'Awaiting Payment Choice');
    assert.equal(record.settlementOption, null);
    assert.equal(record.transactionReference, null);
    assert.equal(record.deferredChargeReference, null);
    assert.equal(record.amountPiasters, 360000);
    assert.deepEqual(record.courses.map((c) => [c.courseCode, c.hourType, c.pricePerHourPiasters]), [['HUMA 301', 'new', 80000], ['HUMA 201', 'repeated', 100000]]);
    assert.equal(record.date.toISOString(), '2026-10-14T12:00:00.000Z');
  });

  it('skips requests that are never charged, and unknown values (instead of guessing)', () => {
    assert.match(mapRequestToRecord({ ...paidWithWallet, decision: 'rejected' }).skip, /only approved/);
    assert.match(mapRequestToRecord({ ...paidWithWallet, settlementStatus: 'not-applicable' }).skip, /not-applicable/);
    assert.match(mapRequestToRecord({ ...paidWithWallet, settlementStatus: 'weird' }).skip, /unknown settlementStatus/);
    assert.match(mapRequestToRecord({ ...paidWithWallet, settlementOption: 'bitcoin' }).skip, /unknown settlementOption/);
    assert.match(mapRequestToRecord({ ...paidWithWallet, cost: { total: 0 } }).skip, /no cost/);
  });

  it('maps deferred charges, including one already collected with the installment', () => {
    const deferred = mapRequestToRecord({ ...awaitingChoice, settlementOption: 'next-installment', settlementStatus: 'deferred' }).record;
    assert.equal(deferred.status, 'Deferred to Next Installment');
    assert.equal(deferred.settlementOption, 'next-installment');
    assert.match(deferred.deferredChargeReference, /^DEF-/);
    assert.equal(deferred.deferredChargePaidAt, null);
    const collected = mapRequestToRecord({ ...awaitingChoice, settlementOption: 'installment', settlementStatus: 'paid' }).record;
    assert.equal(collected.status, 'Deferred to Next Installment');
    assert.ok(collected.deferredChargePaidAt, 'cannot be cancelled as an "unpaid" deferred charge');
  });

  it('every mapped record passes the real model validation', async () => {
    const variants = [[paidWithWallet, 'WTX-77'], [awaitingChoice, null],
      { ...awaitingChoice, settlementOption: 'next-installment', settlementStatus: 'deferred' },
      { ...paidWithWallet, settlementOption: 'gateway' },
      { ...paidWithWallet, settlementStatus: 'failed' },
      { ...paidWithWallet, settlementStatus: 'refunded' },
      { ...awaitingChoice, settlementOption: 'next-installment', settlementStatus: 'cancelled' }
    ].map((value) => Array.isArray(value) ? value : [value, value.settlementOption === 'gateway' ? 'GTW-1' : null]);
    for (const [v, paymentRef] of variants) {
      const { record, skip } = mapRequestToRecord({ ...v, student: '64a00000000000000000000f' }, { paymentRef });
      assert.equal(skip, undefined);
      await new ExtraHoursFinancialRecord(record).validate();
    }
  });

  it('planSync creates new records, updates existing ones, and never touches reversed ones', () => {
    const existing = new Map([
      [awaitingChoice._id, { _id: 'x1', requestId: awaitingChoice._id, reversal: null }],
      [paidWithWallet._id, { _id: 'x2', requestId: paidWithWallet._id, reversal: { type: 'refund' } }]
    ]);
    const rejected = { ...paidWithWallet, _id: '65f0e0000000000000000008', decision: 'rejected', settlementStatus: 'not-applicable' };
    const fresh = { ...awaitingChoice, _id: '65f0e0000000000000000007' };
    const plan = planSync([awaitingChoice, paidWithWallet, rejected, fresh], existing);
    assert.equal(plan.creates.length, 1);
    assert.equal(plan.updates.length, 1);
    assert.equal(plan.skipped.length, 2);
    assert.ok(plan.skipped.some((s) => /left untouched/.test(s.reason)));
  });
});

describe('snapshot of the real extrahoursrequests collection (12 requests)', () => {
  const mk = (suffix, studentId, decision, settlementStatus, settlementOption = null, total = 3000) => ({
    _id: `65f0e00000000000000000${suffix}`, student: `64a0000000000000000000${suffix}`,
    studentInfo: { studentId, name: 'x' }, decision, settlementStatus, settlementOption,
    cost: { total, items: [{ code: 'X 1', kind: 'new', hours: 3, ratePerHour: total / 3 }] },
    decidedAt: new Date('2026-10-07'), createdAt: new Date('2026-10-05'), updatedAt: new Date('2026-10-09')
  });
  const snapshot = [
    mk('01', '55-31234', 'pending', 'not-applicable'),
    mk('02', '55-41872', 'pending', 'not-applicable'),
    mk('03', '52-50219', 'approved', 'awaiting-choice'),
    mk('04', '58-91265', 'approved', 'awaiting-choice'),
    mk('05', '52-60733', 'approved', 'awaiting-choice'),
    mk('07', '58-90127', 'approved', 'paid', 'wallet', 4000),
    mk('08', '49-80344', 'rejected', 'not-applicable'),
    mk('09', '52-60733', 'approved', 'paid', 'wallet', 2400),
    mk('10', '55-31234', 'rejected', 'not-applicable'),
    { ...mk('a1', '49-80344', 'pending', 'unpaid'), _id: '6af06ba8f2572a72d983d07f' },
    { ...mk('a2', '55-41872', 'withdrawn', 'unpaid'), _id: '6af076bfc90dccf03f5f7b88' },
    { ...mk('a3', '55-41872', 'pending', 'unpaid'), _id: '6af0795f764dec34676231b3' }
  ];

  it('creates only the 3 awaiting-choice records and skips unverified paid statuses', () => {
    const plan = planSync(snapshot, new Map());
    assert.equal(plan.creates.length, 3);
    assert.deepEqual(plan.creates.map((r) => r.status), ['Awaiting Payment Choice', 'Awaiting Payment Choice', 'Awaiting Payment Choice']);
    assert.equal(plan.skipped.length, 9);
    assert.equal(plan.flags.length, 0);
  });

  it('running the sync again changes nothing new (idempotent)', () => {
    const first = planSync(snapshot, new Map());
    const existing = new Map(first.creates.map((r, i) => [r.requestId, { _id: `r${i}`, requestId: r.requestId, reversal: null }]));
    const second = planSync(snapshot, existing);
    assert.equal(second.creates.length, 0);
    assert.equal(second.updates.length, 3);
    assert.equal(second.skipped.length, 9);
  });

  it('marks a record refundable when its approved request is later cancelled or withdrawn', () => {
    const existing = new Map([['65f0e0000000000000000007', { _id: 'r7', requestId: '65f0e0000000000000000007', reversal: null, requestCancelledAt: null }]]);
    const cancelled = snapshot.map((r) => (r._id.endsWith('07') ? { ...r, decision: 'cancelled', updatedAt: new Date('2026-11-09') } : r));
    const plan = planSync(cancelled, existing);
    assert.equal(plan.flags.length, 1);
    assert.equal(plan.flags[0].requestCancelledAt.toISOString(), '2026-11-09T00:00:00.000Z');
    assert.equal(planSync(cancelled, new Map([['65f0e0000000000000000007', { _id: 'r7', reversal: null, requestCancelledAt: new Date() }]])).flags.length, 0);
  });
});
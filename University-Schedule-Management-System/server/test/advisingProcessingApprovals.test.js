import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../src/models/Extrahoursfinancialrecord.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import { unresolvedApprovals } from '../src/services/advisingScheduleService.js';

const student = { _id: 'a'.repeat(24) };
const requestId = 'b'.repeat(24);
const blocker = '1 extra-hours request(s) still need a decision or a payment choice';
let requests;
let records;
let pending;

describe('Schedule processing recognizes confirmed extra-hours settlements', () => {
  beforeEach(() => {
    pending = 0;
    requests = [{ _id: requestId, cost: { items: [{ code: 'CSEN 301' }] } }];
    records = [{
      requestId,
      courseIndex: 0,
      courses: [{ courseCode: 'CSEN 301' }],
      status: 'Paid',
      settlementOption: 'pay-now',
      paymentMethod: 'wallet',
      transactionReference: 'WALLET-confirmed-payment'
    }];
    mock.method(MandatoryCourseRemovalRequest, 'countDocuments', async () => 0);
    mock.method(ExtraHoursRequest, 'countDocuments', async () => pending);
    mock.method(ExtraHoursRequest, 'find', () => ({ select: () => ({ lean: async () => requests }) }));
    // Keep the real Mongoose finance query so its projection is exercised.
    // Simulate MongoDB returning only the fields requested by select().
    mock.method(ExtraHoursFinancialRecord.collection, 'find', (filter, options) => ({
      toArray: async () => records
        .filter(record => filter.requestId.$in.includes(record.requestId) && filter.status.$in.includes(record.status))
        .map(record => Object.fromEntries(Object.entries(record).filter(([key]) => !options.projection || options.projection[key])))
    }));
  });

  afterEach(() => mock.restoreAll());

  it('allows a fully paid request even when its summary still says awaiting-choice', async () => {
    assert.deepEqual(await unresolvedApprovals(student), []);
  });

  it('recognizes a confirmed gateway payment', async () => {
    records[0].paymentMethod = 'gateway';
    records[0].transactionReference = 'GATEWAY-confirmed-payment';
    assert.deepEqual(await unresolvedApprovals(student), []);
  });

  it('recognizes a confirmed deferral to the next installment', async () => {
    records[0] = { requestId, courseIndex: 0, status: 'Deferred to Next Installment',
      settlementOption: 'next-installment', deferredChargeReference: 'DEFER-confirmed' };
    assert.deepEqual(await unresolvedApprovals(student), []);
  });

  it('recognizes a deferred charge that has since been paid', async () => {
    records[0] = { requestId, courseIndex: 0, status: 'Paid', settlementOption: 'next-installment',
      deferredChargeReference: 'DEFER-confirmed', deferredChargePaidAt: new Date() };
    assert.deepEqual(await unresolvedApprovals(student), []);
  });

  it('blocks when another course in the request still needs a payment choice', async () => {
    requests[0].cost.items.push({ code: 'MATH 201' });
    assert.deepEqual(await unresolvedApprovals(student), [blocker]);
  });

  it('blocks an approved request with no settled finance record', async () => {
    records = [];
    assert.deepEqual(await unresolvedApprovals(student), [blocker]);
  });

  it('does not accept a Paid label without a confirmed transaction', async () => {
    delete records[0].transactionReference;
    assert.deepEqual(await unresolvedApprovals(student), [blocker]);
  });

  it('continues to block pending coordinator decisions', async () => {
    pending = 1;
    assert.deepEqual(await unresolvedApprovals(student), [blocker]);
  });
});

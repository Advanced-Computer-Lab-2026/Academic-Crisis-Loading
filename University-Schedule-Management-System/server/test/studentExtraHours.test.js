import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../src/models/Extrahoursfinancialrecord.js';
import { Wallet } from '../src/models/Wallet.js';
import { allExtraHoursCoursesSettled, confirmedSettlementStatus } from '../src/utils/extraHoursSettlement.js';

const studentId = '1'.repeat(24);
const studentToken = jwt.sign({ id: studentId }, process.env.JWT_SECRET || 'supersecretkey123');
const normalStudentId = '2'.repeat(24);
const normalStudentToken = jwt.sign({ id: normalStudentId }, process.env.JWT_SECRET || 'supersecretkey123');
const otherAdvisingStudentId = '7'.repeat(24);
const otherAdvisingStudentToken = jwt.sign({ id: otherAdvisingStudentId }, process.env.JWT_SECRET || 'supersecretkey123');

let server;
let baseUrl;
let users;
let requests;
let financialRecords;
let wallets;
let receivedFilter;
let previousStripeKey;

async function request(path = '/api/extra-hours-requests/me', token = studentToken) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
}

async function postRequest(path, token = studentToken) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  return { status: response.status, body: await response.json() };
}

describe('Advising Student approved extra-hours request view', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    users = [
      { _id: studentId, role: 'advising_student' },
      { _id: normalStudentId, role: 'normal-student' },
      { _id: otherAdvisingStudentId, role: 'advising_student' }
    ];
    requests = [{
      _id: '3'.repeat(24),
      student: studentId,
      decision: 'approved',
      studentInfo: { studentId: '55-12345', name: 'Test Student' },
      term: { season: 'Winter', academicYear: '2026-2027' },
      submittedAt: new Date('2026-10-25T10:00:00Z'),
      decidedAt: new Date('2026-10-28T10:00:00Z'),
      decisionNote: 'Approved by the Coordinator.',
      cost: {
        currency: 'EGP',
        items: [
          { code: 'CSEN 102', name: 'Intro to CS', kind: 'new', hours: 2, ratePerHour: 800, amount: 1600 },
          { code: 'MATH 101', name: 'Calculus I', kind: 'repeated', hours: 3, ratePerHour: 1000, amount: 3000 }
        ],
        total: 4600
      },
      settlementOption: null,
      settlementStatus: 'awaiting-choice'
    }];
    financialRecords = [];
    wallets = [{ _id: '8'.repeat(24), student: studentId, balancePiasters: 500000, transactions: [] }];
    previousStripeKey = process.env.STRIPE_SECRET_KEY;
    receivedFilter = null;

    mock.method(User, 'findById', id => ({
      select: () => Promise.resolve(users.find(user => user._id === String(id)) || null)
    }));
    mock.method(ExtraHoursRequest, 'find', filter => {
      receivedFilter = filter;
      return {
        sort: () => ({
          lean: async () => requests.filter(item =>
            item.student === String(filter.student) && item.decision === filter.decision
          )
        })
      };
    });
    mock.method(ExtraHoursRequest, 'findOne', filter => ({
      lean: async () => requests.find(item =>
        item._id === String(filter._id) &&
        item.student === String(filter.student) &&
        item.decision === filter.decision
      ) || null
    }));
    mock.method(ExtraHoursRequest, 'updateOne', async (filter, update) => {
      const item = requests.find(request => request._id === String(filter._id) && request.student === String(filter.student));
      if (!item) return { matchedCount: 0 };
      if (update.$push?.settlementHistory) {
        const entry = update.$push.settlementHistory;
        if (!(item.settlementHistory || []).some(previous => previous.attemptId === entry.attemptId && previous.status === entry.status)) {
          item.settlementHistory = [...(item.settlementHistory || []), entry];
        }
      }
      return { matchedCount: 1 };
    });
    mock.method(ExtraHoursFinancialRecord, 'find', filter => ({
      lean: async () => financialRecords.filter(record =>
        (!filter.student || record.student === String(filter.student)) &&
        filter.requestId.$in.includes(record.requestId) &&
        filter.status.$in.includes(record.status)
      )
    }));
    mock.method(ExtraHoursFinancialRecord, 'findOne', filter => ({
      lean: async () => financialRecords.find(record =>
        record.requestId === filter.requestId && record.courseIndex === filter.courseIndex
      ) || null
    }));
    mock.method(ExtraHoursFinancialRecord, 'create', async record => {
      if (financialRecords.some(item =>
        item.requestId === record.requestId && item.courseIndex === record.courseIndex
      )) {
        const duplicate = new Error('Duplicate course settlement');
        duplicate.code = 11000;
        throw duplicate;
      }
      const saved = { ...record, _id: '6'.repeat(24) };
      financialRecords.push(saved);
      return saved;
    });
    mock.method(ExtraHoursFinancialRecord, 'findOneAndUpdate', (filter, update) => {
      const record = financialRecords.find(item => item._id === String(filter._id) &&
        item.status === filter.status &&
        (!filter.paymentMethod || item.paymentMethod === filter.paymentMethod) &&
        (!filter.gatewayCheckoutSessionId || item.gatewayCheckoutSessionId === filter.gatewayCheckoutSessionId));
      if (!record) return null;
      Object.assign(record, update.$set || {});
      if (update.$push?.statusHistory) record.statusHistory = [...(record.statusHistory || []), update.$push.statusHistory];
      return { lean: async () => record };
    });
    mock.method(ExtraHoursFinancialRecord, 'deleteOne', async filter => {
      const index = financialRecords.findIndex(item =>
        item._id === String(filter._id) && item.status === filter.status &&
        (!filter.paymentMethod || item.paymentMethod === filter.paymentMethod)
      );
      if (index >= 0) financialRecords.splice(index, 1);
      return { deletedCount: index >= 0 ? 1 : 0 };
    });
    mock.method(Wallet, 'findOne', filter => {
      const wallet = wallets.find(item => item.student === String(filter.student)) || null;
      return {
        select: () => ({ lean: async () => wallet }),
        lean: async () => wallet,
        then: (resolve, reject) => Promise.resolve(wallet).then(resolve, reject)
      };
    });
    mock.method(Wallet, 'findOneAndUpdate', async (filter, update) => {
      const wallet = wallets.find(item => item._id === String(filter._id) &&
        item.balancePiasters === filter.balancePiasters &&
        !item.transactions.some(transaction => transaction.relatedPayment === filter.transactions.$not.$elemMatch.relatedPayment));
      if (!wallet) return null;
      wallet.balancePiasters = update.$set.balancePiasters;
      wallet.transactions.push({ ...update.$push.transactions, _id: '9'.repeat(24) });
      return wallet;
    });
  });

  afterEach(() => {
    mock.restoreAll();
    if (previousStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previousStripeKey;
  });

  it('returns approved requests with the per-course hourly rate, subtotal, and total cost', async () => {
    const response = await request();
    assert.equal(response.status, 200);
    assert.deepEqual(receivedFilter, { student: studentId, decision: 'approved' });
    assert.equal(response.body.requests.length, 1);
    assert.deepEqual(response.body.requests[0].courses, [
      {
        code: 'CSEN 102', name: 'Intro to CS', kind: 'new', hours: 2,
        pricePerHour: 800, subtotal: 1600,
        settlement: { option: null, status: 'awaiting-choice' }
      },
      {
        code: 'MATH 101', name: 'Calculus I', kind: 'repeated', hours: 3,
        pricePerHour: 1000, subtotal: 3000,
        settlement: { option: null, status: 'awaiting-choice' }
      }
    ]);
    assert.equal(response.body.requests[0].totalCost, 4600);
    assert.equal(response.body.requests[0].response, 'Approved by the Coordinator.');
  });

  it('creates a new deferred financial record for only the selected course', async () => {
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/1/next-installment`
    );
    assert.equal(response.status, 201);
    assert.deepEqual(response.body.settlement, { option: 'next-installment', status: 'deferred' });
    assert.equal(financialRecords.length, 1);
    assert.equal(financialRecords[0].requestId, '3'.repeat(24));
    assert.equal(financialRecords[0].courseIndex, 1);
    assert.equal(financialRecords[0].amountPiasters, 300000);
    assert.equal(financialRecords[0].status, 'Deferred to Next Installment');
    assert.equal(financialRecords[0].courses.length, 1);
    assert.equal(financialRecords[0].courses[0].courseCode, 'MATH 101');
    assert.equal(financialRecords[0].transactionReference, null);
    assert.equal(requests[0].settlementStatus, 'awaiting-choice');

    const view = await request();
    assert.equal(view.body.requests[0].courses[0].settlement.status, 'awaiting-choice');
    assert.equal(view.body.requests[0].courses[1].settlement.status, 'deferred');
  });

  it('returns an existing course settlement without creating another financial record', async () => {
    financialRecords = [{
      requestId: '3'.repeat(24),
      courseIndex: 0,
      settlementOption: 'next-installment',
      deferredChargeReference: 'DEF-333333333333-0',
      status: 'Deferred to Next Installment'
    }];
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/next-installment`
    );
    assert.equal(response.status, 200);
    assert.equal(response.body.alreadyConfirmed, true);
    assert.equal(financialRecords.length, 1);
  });

  const receiptPath = index => `/api/extra-hours-requests/${'3'.repeat(24)}/courses/${index}/receipt`;

  it('returns a paid receipt with the saved amount, date, wallet method and transaction reference', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`);
    const before = structuredClone(financialRecords);
    const response = await fetch(`${baseUrl}${receiptPath(0)}`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const { document } = await response.json();
    assert.equal(document.type, 'paid-receipt');
    assert.equal(document.title, 'Payment receipt');
    assert.equal(document.amount, 1600);
    assert.equal(document.paymentMethod, 'wallet');
    assert.equal(document.transactionReference, financialRecords[0].transactionReference);
    assert.equal(document.date, financialRecords[0].date.toISOString());
    assert.equal(document.studentName, 'Test Student');
    assert.equal(document.studentId, '55-12345');
    assert.deepEqual(document.courses, ['CSEN 102']);
    assert.equal(document.notice, null);
    assert.deepEqual(financialRecords, before);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('returns a deferred confirmation with the related installment, amount due and original confirmation date', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/1/next-installment`);
    const response = await request(receiptPath(1));
    assert.equal(response.status, 200);
    const { document } = response.body;
    assert.equal(document.type, 'deferred-confirmation');
    assert.equal(document.title, 'Deferred-payment confirmation');
    assert.equal(document.status, 'Not Paid – Deferred');
    assert.equal(document.installment, 'Next installment');
    assert.equal(document.amount, 3000);
    assert.equal(document.date, financialRecords[0].date.toISOString());
    assert.equal(document.deferredChargeReference, financialRecords[0].deferredChargeReference);
    assert.equal(document.paymentMethod, null);
    assert.equal(document.transactionReference, null);
    assert.match(document.notice, /does not constitute proof of payment/);
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('includes the verified gateway method and transaction reference in a Stripe receipt', async () => {
    financialRecords.push({
      student: studentId, studentId: '55-12345', requestId: '3'.repeat(24), courseIndex: 0,
      status: 'Paid', settlementOption: 'pay-now', paymentMethod: 'gateway',
      transactionReference: 'pi_test_paid', amountPiasters: 160000,
      date: new Date('2026-11-01T10:00:00Z'), courses: [{ courseCode: 'CSEN 102' }]
    });
    const response = await request(receiptPath(0));
    assert.equal(response.status, 200);
    assert.equal(response.body.document.paymentMethod, 'gateway');
    assert.equal(response.body.document.transactionReference, 'pi_test_paid');
  });

  it('does not issue documents for awaiting, failed, cancelled, refunded or unverified payments', async () => {
    assert.equal((await request(receiptPath(0))).status, 404);
    for (const status of ['Awaiting Payment Choice', 'Failed', 'Cancelled', 'Refunded', 'Paid']) {
      financialRecords = [{
        student: studentId, requestId: '3'.repeat(24), courseIndex: 0, status,
        settlementOption: 'pay-now', paymentMethod: 'wallet',
        transactionReference: 'PAY-333333333333', amountPiasters: 160000, date: new Date()
      }];
      assert.equal((await request(receiptPath(0))).status, 404, status);
    }
  });

  it('protects documents by authentication, current role, request ownership and course selection', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`);
    assert.equal((await request(receiptPath(0), null)).status, 401);
    assert.equal((await request(receiptPath(0), normalStudentToken)).status, 403);
    assert.equal((await request(receiptPath(0), otherAdvisingStudentToken)).status, 404);
    assert.equal((await request(receiptPath(1))).status, 404);
    assert.equal((await request(receiptPath(20))).status, 404);
    assert.equal((await request(receiptPath(-1))).status, 400);
    assert.equal((await request(receiptPath('invalid'))).status, 400);
    assert.equal((await request('/api/extra-hours-requests/invalid/courses/0/receipt')).status, 400);
    requests[0].decision = 'withdrawn';
    assert.equal((await request(receiptPath(0))).status, 404);
  });

  it('excludes financial records owned by another student from documents and course settlement status', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`);
    financialRecords[0].student = otherAdvisingStudentId;
    assert.equal((await request(receiptPath(0))).status, 404);
    assert.equal((await request()).body.requests[0].courses[0].settlement.status, 'awaiting-choice');
  });

  it('keeps all courses and the full total on a legacy request-wide document', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`);
    financialRecords[0].courseIndex = null;
    financialRecords[0].amountPiasters = 460000;
    financialRecords[0].courses.push({ courseCode: 'MATH 101' });
    const response = await request(receiptPath(1));
    assert.equal(response.status, 200);
    assert.equal(response.body.document.amount, 4600);
    assert.deepEqual(response.body.document.courses, ['CSEN 102', 'MATH 101']);
  });

  it('refuses incomplete financial records instead of inventing receipt details', async () => {
    await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`);
    financialRecords[0].date = null;
    assert.equal((await request(receiptPath(0))).status, 409);
    financialRecords[0].date = new Date();
    financialRecords[0].amountPiasters = 0;
    assert.equal((await request(receiptPath(0))).status, 409);
    financialRecords[0].amountPiasters = 160000;
    financialRecords[0].settlementOption = 'next-installment';
    financialRecords[0].deferredChargeReference = 'DEF-COLLECTED';
    financialRecords[0].deferredChargePaidAt = new Date();
    financialRecords[0].paymentMethod = null;
    assert.equal((await request(receiptPath(0))).status, 409);
  });

  it('rejects attempts from another role without creating a financial record', async () => {
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/next-installment`,
      normalStudentToken
    );
    assert.equal(response.status, 403);
    assert.equal(financialRecords.length, 0);
  });

  it('does not allow another advising student to settle the request', async () => {
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/next-installment`,
      otherAdvisingStudentToken
    );
    assert.equal(response.status, 404);
    assert.equal(financialRecords.length, 0);
  });

  it('debits the wallet once and marks only the selected course paid', async () => {
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`
    );
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.settlement, { option: 'pay-now', status: 'paid' });
    assert.equal(wallets[0].balancePiasters, 340000);
    assert.equal(wallets[0].transactions.length, 1);
    assert.equal(wallets[0].transactions[0].amountPiasters, 160000);
    assert.equal(financialRecords[0].status, 'Paid');
    assert.equal(financialRecords[0].paymentMethod, 'wallet');
    assert.equal(financialRecords[0].courses[0].courseCode, 'CSEN 102');
    const retry = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`
    );
    assert.equal(retry.status, 200);
    assert.equal(retry.body.alreadyPaid, true);
    assert.equal(wallets[0].transactions.length, 1);
    const view = await request();
    assert.equal(view.body.requests[0].courses[0].settlement.status, 'paid');
    assert.equal(view.body.requests[0].courses[1].settlement.status, 'awaiting-choice');
  });

  it('declines wallet payment when the balance is insufficient without recording payment', async () => {
    wallets[0].balancePiasters = 50000;
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`
    );
    assert.equal(response.status, 409);
    assert.match(response.body.message, /Insufficient wallet balance/);
    assert.equal(wallets[0].balancePiasters, 50000);
    assert.equal(wallets[0].transactions.length, 0);
    assert.equal(financialRecords.length, 0);
    assert.equal(requests[0].settlementHistory[0].status, 'Failed');
    assert.equal(requests[0].settlementHistory[0].courseCode, 'CSEN 102');
    wallets[0].balancePiasters = 500000;
    assert.equal((await postRequest(`/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/pay-wallet`)).status, 200);
    assert.equal(requests[0].settlementHistory[0].status, 'Failed');
    assert.equal(financialRecords[0].status, 'Paid');
  });

  it('preserves a cancelled Stripe checkout in request history after clearing its temporary payment record', async () => {
    financialRecords.push({ _id: '6'.repeat(24), student: studentId,
      requestId: '3'.repeat(24), courseIndex: 0, paymentMethod: 'gateway',
      status: 'Awaiting Payment Choice', gatewayCheckoutSessionId: 'cs_test_cancelled' });
    process.env.STRIPE_SECRET_KEY = 'sk_test_local_only';
    const originalFetch = globalThis.fetch;
    mock.method(globalThis, 'fetch', async (url, options) => String(url).startsWith('https://api.stripe.com/')
      ? { ok: true, json: async () => ({ id: 'cs_test_cancelled', status: 'expired', payment_status: 'unpaid' }) }
      : originalFetch(url, options));
    const path = `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/stripe-cancel`;
    assert.equal((await postRequest(path)).status, 200);
    assert.equal(financialRecords.length, 0);
    assert.equal(requests[0].settlementHistory[0].status, 'Cancelled');
    assert.equal((await postRequest(path)).status, 200);
    assert.equal(requests[0].settlementHistory.length, 1);
  });

  it('creates a Stripe test checkout without sending card data to this application', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_local_only';
    const originalFetch = globalThis.fetch;
    mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).startsWith('https://api.stripe.com/')) {
        assert.equal(options.method, 'POST');
        assert.match(options.body, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=160000/);
        assert.doesNotMatch(options.body, /card%5Bnumber%5D|cvc|password/i);
        return {
          ok: true,
          json: async () => ({ id: 'cs_test_checkout', url: 'https://checkout.stripe.test/session' })
        };
      }
      return originalFetch(url, options);
    });
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/stripe-checkout`
    );
    assert.equal(response.status, 200);
    assert.equal(response.body.checkoutUrl, 'https://checkout.stripe.test/session');
    assert.equal(financialRecords[0].status, 'Awaiting Payment Choice');
    assert.equal(financialRecords[0].gatewayCheckoutSessionId, 'cs_test_checkout');
    assert.equal(wallets[0].balancePiasters, 500000);
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('marks a Stripe course paid only after retrieving a paid Stripe session', async () => {
    const record = {
      _id: '6'.repeat(24),
      requestId: '3'.repeat(24),
      courseIndex: 0,
      student: studentId,
      studentId: '55-12345',
      amountPiasters: 160000,
      paymentMethod: 'gateway',
      settlementOption: 'pay-now',
      gatewayCheckoutSessionId: 'cs_test_checkout',
      status: 'Awaiting Payment Choice',
      courses: [{ courseCode: 'CSEN 102', hours: 2 }],
      statusHistory: []
    };
    financialRecords.push(record);
    process.env.STRIPE_SECRET_KEY = 'sk_test_local_only';
    const originalFetch = globalThis.fetch;
    mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).startsWith('https://api.stripe.com/')) {
        return {
          ok: true,
          json: async () => ({
            id: 'cs_test_checkout',
            status: 'complete',
            payment_status: 'paid',
            currency: 'egp',
            amount_total: 160000,
            payment_intent: 'pi_test_paid',
            metadata: {
              requestId: '3'.repeat(24),
              courseIndex: '0',
              studentId: '55-12345'
            }
          })
        };
      }
      return originalFetch(url, options);
    });
    const response = await fetch(`${baseUrl}/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/stripe-confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + studentToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'cs_test_checkout' })
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.settlement, { option: 'pay-now', status: 'paid' });
    assert.equal(record.status, 'Paid');
    assert.equal(record.transactionReference, 'pi_test_paid');
    assert.equal(wallets[0].balancePiasters, 500000);
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('does not activate a Stripe course when Stripe reports an unpaid session', async () => {
    const record = {
      _id: '6'.repeat(24),
      requestId: '3'.repeat(24),
      courseIndex: 0,
      student: studentId,
      studentId: '55-12345',
      amountPiasters: 160000,
      paymentMethod: 'gateway',
      settlementOption: 'pay-now',
      gatewayCheckoutSessionId: 'cs_test_unpaid',
      status: 'Awaiting Payment Choice',
      courses: [{ courseCode: 'CSEN 102', hours: 2 }],
      statusHistory: []
    };
    financialRecords.push(record);
    process.env.STRIPE_SECRET_KEY = 'sk_test_local_only';
    const originalFetch = globalThis.fetch;
    mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).startsWith('https://api.stripe.com/')) {
        return {
          ok: true,
          json: async () => ({
            id: 'cs_test_unpaid',
            status: 'complete',
            payment_status: 'unpaid',
            currency: 'egp',
            amount_total: 160000,
            payment_intent: 'pi_test_unpaid',
            metadata: {
              requestId: '3'.repeat(24),
              courseIndex: '0',
              studentId: '55-12345'
            }
          })
        };
      }
      return originalFetch(url, options);
    });
    const response = await fetch(`${baseUrl}/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/stripe-confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + studentToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'cs_test_unpaid' })
    });
    const body = await response.json();
    assert.equal(response.status, 409);
    assert.match(body.message, /has not confirmed payment/);
    assert.equal(record.status, 'Awaiting Payment Choice');
    assert.equal(record.transactionReference, undefined);
  });

  it('does not open Stripe in live mode or when test configuration is missing', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_live_not_allowed';
    const response = await postRequest(
      `/api/extra-hours-requests/${'3'.repeat(24)}/courses/0/stripe-checkout`
    );
    assert.equal(response.status, 503);
    assert.match(response.body.message, /test mode is not configured/);
    assert.equal(financialRecords.length, 0);
  });

  it('only considers an approved request settled after every requested course is paid or deferred', () => {
    const requestDoc = requests[0];
    assert.equal(allExtraHoursCoursesSettled(requestDoc, [
      {
        courseIndex: 0, status: 'Deferred to Next Installment',
        settlementOption: 'next-installment', deferredChargeReference: 'DEF-0'
      }
    ]), false);
    assert.equal(allExtraHoursCoursesSettled(requestDoc, [
      {
        courseIndex: 0, status: 'Deferred to Next Installment',
        settlementOption: 'next-installment', deferredChargeReference: 'DEF-0'
      },
      {
        courseIndex: 1, status: 'Deferred to Next Installment',
        settlementOption: 'next-installment', deferredChargeReference: 'DEF-1'
      }
    ]), true);
  });

  it('does not classify a request status or unverified finance record as paid', async () => {
    requests[0].settlementStatus = 'paid';
    financialRecords = [{
      requestId: '3'.repeat(24),
      courseIndex: 0,
      status: 'Paid',
      settlementOption: 'pay-now',
      paymentMethod: 'wallet',
      transactionReference: `PAY-${'3'.repeat(24).slice(-12)}`,
      courses: [{ courseCode: 'CSEN 102', hours: 2 }]
    }];
    const response = await request();
    assert.equal(response.body.requests[0].courses[0].settlement.status, 'awaiting-choice');
    assert.equal(response.body.requests[0].courses[1].settlement.status, 'awaiting-choice');
    assert.equal(confirmedSettlementStatus({
      requestId: '3'.repeat(24),
      status: 'Paid',
      settlementOption: 'pay-now',
      paymentMethod: 'wallet',
      transactionReference: `PAY-${'3'.repeat(24).slice(-12)}`
    }), null);
    assert.equal(confirmedSettlementStatus({
      status: 'Deferred to Next Installment',
      settlementOption: 'next-installment',
      deferredChargeReference: null
    }), null);
  });

  it('returns no non-approved requests', async () => {
    requests = [
      { _id: '4'.repeat(24), student: studentId, decision: 'pending', cost: { items: [] } },
      { _id: '5'.repeat(24), student: studentId, decision: 'rejected', cost: { items: [] } }
    ];
    const response = await request();
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.requests, []);
  });

  it('does not expose another student’s requests or allow other roles', async () => {
    const normalResponse = await request('/api/extra-hours-requests/me', normalStudentToken);
    assert.equal(normalResponse.status, 403);
    const unauthenticated = await request('/api/extra-hours-requests/me', null);
    assert.equal(unauthenticated.status, 401);
  });
});

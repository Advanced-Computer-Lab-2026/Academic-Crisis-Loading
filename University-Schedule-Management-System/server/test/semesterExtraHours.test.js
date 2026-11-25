import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Wallet } from '../src/models/Wallet.js';
import { Notification } from '../src/models/Notification.js';
import Request from '../src/models/ExtraHoursRequest.js';
import Finance from '../src/models/Extrahoursfinancialrecord.js';
import Payment from '../src/models/ExtraHoursSemesterPayment.js';

const id = value => value.repeat(24);
const clone = value => value == null ? value : structuredClone(value);
const at = (row, key) => key.split('.').reduce((value, part) => value?.[part], row);
function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some(item => matches(row, item));
    const actual = at(row, key);
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$in' in value) return value.$in.map(String).includes(String(actual));
      if ('$exists' in value) return value.$exists ? actual !== undefined : actual === undefined;
      if ('$lt' in value) return actual != null && new Date(actual) < new Date(value.$lt);
      if ('$not' in value) return !(actual || []).some(item => matches(item, value.$not.$elemMatch));
      if ('$ne' in value) return String(actual) !== String(value.$ne);
    }
    return value == null ? actual == null : String(actual) === String(value);
  });
}
function apply(row, update) {
  Object.assign(row, clone(update.$set || {}));
  for (const key of Object.keys(update.$unset || {})) delete row[key];
  for (const [key, value] of Object.entries(update.$push || {})) row[key] = [...(row[key] || []), clone(value)];
}
const query = resolve => ({ select() { return this; }, sort() { return this; },
  lean: async () => clone(resolve()), then: (yes, no) => Promise.resolve(clone(resolve())).then(yes, no) });
let server, base, users, requests, records, payments, wallets, serial, stripeCalls, stripeSession, refuseAppearance, oldKey;
const token = who => jwt.sign({ id: who }, process.env.JWT_SECRET || 'supersecretkey123');

async function call(action = 'pay-wallet', { who = id('1'), requestId = id('3'), expected = 460000, body = {}, paymentId } = {}) {
  const path = paymentId ? `/semester-payments/${paymentId}/${action}` : `/${requestId}/${action}`;
  const response = await fetch(base + '/api/extra-hours-requests' + path, { method: 'POST',
    headers: { Authorization: 'Bearer ' + token(who), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedAmountPiasters: expected, ...body }) });
  return { status: response.status, body: await response.json() };
}
async function get(path, who = id('1')) {
  const response = await fetch(base + '/api/extra-hours-requests' + path, { headers: { Authorization: 'Bearer ' + token(who) } });
  return { status: response.status, body: await response.json() };
}
const paidSession = payment => ({ id: payment.gatewayCheckoutSessionId, status: 'complete', payment_status: 'paid', currency: 'egp',
  amount_total: payment.amountPiasters, payment_intent: 'pi_semester_paid', metadata: { semesterPaymentId: String(payment._id), studentId: '55-12345' } });

describe('Extra-hours payments cover the semester balance', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise(resolve => server.close(resolve)));
  afterEach(() => { mock.restoreAll(); if (oldKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = oldKey; });
  beforeEach(() => {
    oldKey = process.env.STRIPE_SECRET_KEY;
    process.env.STRIPE_SECRET_KEY = 'sk_test_mock_only';
    serial = 100;
    users = [{ _id: id('1'), studentId: '55-12345', name: 'Student', role: 'advising_student' },
      { _id: id('2'), role: 'advising-student' }, { _id: id('9'), role: 'normal-student' }];
    requests = [{ _id: id('3'), student: id('1'), decision: 'approved', term: { season: 'Spring', academicYear: '2026-2027' },
      cost: { currency: 'EGP', total: 4600, items: [
        { code: 'CSEN 102', kind: 'new', hours: 2, ratePerHour: 800, amount: 1600 },
        { code: 'MATH 101', kind: 'repeated', hours: 3, ratePerHour: 1000, amount: 3000 }
      ] } }];
    records = []; payments = []; stripeCalls = []; refuseAppearance = false;
    stripeSession = { id: 'cs_test_semester', url: 'https://checkout.stripe.test/semester', status: 'open', payment_status: 'unpaid' };
    wallets = [{ _id: id('8'), student: id('1'), balancePiasters: 1000000, transactions: [] }];
    mock.method(User, 'findById', key => query(() => users.find(row => row._id === String(key)) || null));
    mock.method(User, 'findOne', filter => query(() => users.find(row => matches(row, filter)) || null));
    mock.method(Notification, 'create', async () => ({}));
    for (const [model, rows] of [[Request, () => requests], [Finance, () => records], [Payment, () => payments], [Wallet, () => wallets]]) {
      mock.method(model, 'find', filter => query(() => rows().filter(row => matches(row, filter))));
      mock.method(model, 'findOne', filter => query(() => rows().find(row => matches(row, filter)) || null));
      mock.method(model, 'updateOne', async (filter, update) => {
        const row = rows().find(item => matches(item, filter));
        if (row) apply(row, update);
        return { matchedCount: row ? 1 : 0 };
      });
      mock.method(model, 'updateMany', async (filter, update) => {
        const selected = rows().filter(row => matches(row, filter)); selected.forEach(row => apply(row, update));
        return { matchedCount: selected.length };
      });
      mock.method(model, 'findOneAndUpdate', (filter, update) => {
        const row = rows().find(item => matches(item, filter));
        if (row) apply(row, update);
        const saved = clone(row || null); return query(() => saved);
      });
    }
    mock.method(Payment, 'create', async value => {
      if (payments.some(row => row.activeKey === value.activeKey)) throw Object.assign(Error('Duplicate active payment'), { code: 11000 });
      const row = { ...clone(value), _id: (++serial).toString(16).padStart(24, '0'), leaseUntil: null };
      payments.push(row); return { toObject: () => clone(row) };
    });
    mock.method(Finance, 'create', async value => {
      if (records.some(row => row.requestId === value.requestId && row.courseIndex === value.courseIndex)) throw Object.assign(Error('Duplicate allocation'), { code: 11000 });
      const row = { ...clone(value), _id: (++serial).toString(16).padStart(24, '0') }; records.push(row); return clone(row);
    });
    mock.method(Finance, 'deleteMany', async filter => { records = records.filter(row => !matches(row, filter)); });
    const originalFetch = globalThis.fetch;
    mock.method(globalThis, 'fetch', async (url, options) => {
      if (String(url).startsWith('https://files.stripe.com/')) {
        return { ok: true, json: async () => ({ links: { data: [{ url: 'https://files.stripe.test/' + options.body.get('file').name }] } }) };
      }
      if (!String(url).startsWith('https://api.stripe.com/')) return originalFetch(url, options);
      stripeCalls.push({ url: String(url), options });
      if (refuseAppearance && String(options?.body || '').includes('branding_settings')) {
        return { ok: false, json: async () => ({ error: { type: 'invalid_request_error', message: 'Received unknown parameter: branding_settings' } }) };
      }
      return { ok: true, json: async () => clone(stripeSession) };
    });
  });

  it('debits the full amount once for two courses, marks both paid, and returns one semester receipt', async () => {
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal(wallets[0].balancePiasters, 540000);
    assert.equal(wallets[0].transactions.length, 1);
    assert.equal(wallets[0].transactions[0].amountPiasters, 460000);
    assert.deepEqual(records.map(row => row.status), ['Paid', 'Paid']);
    assert.equal(new Set(records.map(row => row.transactionReference)).size, 2);
    assert.equal(new Set(records.map(row => row.paymentGroupReference)).size, 1);
    const view = await get('/me');
    assert.equal(view.body.requests[0].settlement.status, 'paid');
    assert.ok(view.body.requests[0].courses.every(course => course.settlement.semesterPaymentId === response.body.semesterPaymentId));
    const receipt = await get(`/semester-payments/${response.body.semesterPaymentId}/receipt`);
    assert.equal(receipt.status, 200);
    assert.equal(receipt.body.document.amount, 4600);
    assert.deepEqual(receipt.body.document.courses, ['CSEN 102', 'MATH 101']);
    assert.equal(receipt.body.document.transactionReference, wallets[0].transactions[0].relatedPayment);
    assert.equal((await call()).body.alreadySettled, true);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('combines multiple requests in the same semester and excludes other semesters and students', async () => {
    const another = { _id: id('4'), student: id('1'), decision: 'approved', term: requests[0].term,
      cost: { currency: 'EGP', total: 800, items: [{ code: 'CSEN 999', kind: 'new', hours: 1, ratePerHour: 800, amount: 800 }] } };
    requests.push(another, { ...clone(another), _id: id('5'), term: { season: 'Winter', academicYear: '2026-2027' } },
      { ...clone(another), _id: id('6'), student: id('2') });
    assert.equal((await call('pay-wallet', { expected: 540000 })).status, 200);
    assert.equal(wallets[0].transactions[0].amountPiasters, 540000);
    assert.deepEqual(records.map(row => row.requestId), [id('3'), id('3'), id('4')]);
  });

  it('pays only the remaining semester balance after an older per-course payment', async () => {
    records.push({ _id: id('7'), student: id('1'), requestId: id('3'), courseIndex: 0, amountPiasters: 160000,
      status: 'Paid', settlementOption: 'pay-now', paymentMethod: 'wallet', transactionReference: 'LEGACY-PAID' });
    assert.equal((await call('pay-wallet', { expected: 300000 })).status, 200);
    assert.equal(wallets[0].transactions[0].amountPiasters, 300000);
    assert.equal(records[0].transactionReference, 'LEGACY-PAID');
  });

  const legacyRecord = (overrides = {}) => ({
    _id: id('7'), student: id('1'), requestId: id('3'), courseIndex: null, semesterPaymentId: null,
    amountPiasters: 160000, status: 'Awaiting Payment Choice', settlementOption: null, paymentMethod: null,
    transactionReference: null, deferredChargeReference: null, gatewayCheckoutSessionId: null,
    paymentGroupReference: null, reversal: null, requestCancelledAt: null, deferredChargePaidAt: null,
    courses: [{ courseCode: 'CSEN 102', hours: 2, hourType: 'new', pricePerHourPiasters: 80000 }],
    statusHistory: [{ status: 'Awaiting Payment Choice', note: 'Original request approved' }], ...overrides
  });

  it('includes an unpaid legacy course record in one semester payment and preserves its history', async () => {
    records.push(legacyRecord());
    const result = await call();
    assert.equal(result.status, 200);
    assert.equal(wallets[0].transactions.length, 1);
    assert.equal(wallets[0].transactions[0].amountPiasters, 460000);
    assert.equal(records.length, 2);
    const old = records.find(record => record._id === id('7'));
    assert.equal(old.courseIndex, 0);assert.equal(old.status, 'Paid');
    assert.equal(old.statusHistory[0].note, 'Original request approved');
    assert.equal(old.semesterPaymentId, result.body.semesterPaymentId);
    assert.equal((await call()).body.alreadySettled, true);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('defers multiple legacy course charges together without crediting or debiting the wallet', async () => {
    records.push(legacyRecord(), legacyRecord({ _id: id('6'), courseIndex: 1, amountPiasters: 300000,
      courses: [{ courseCode: 'MATH 101', hours: 3, hourType: 'repeated', pricePerHourPiasters: 100000 }] }));
    const result = await call('next-installment');
    assert.equal(result.status, 201);
    assert.equal(wallets[0].transactions.length, 0);
    assert.equal(wallets[0].balancePiasters, 1000000);
    assert.equal(records.length, 2);
    assert.ok(records.every(record => record.status === 'Deferred to Next Installment'));
    assert.ok(records.every(record => record.semesterPaymentId === result.body.semesterPaymentId));
    assert.ok(records.every(record => record.statusHistory[0].note === 'Original request approved'));
  });

  it('preserves and releases a legacy record after an unpaid semester checkout is cancelled', async () => {
    records.push(legacyRecord());
    const started = await call('stripe-checkout');assert.equal(started.status, 200);
    stripeSession.status = 'expired';
    const cancelled = await call('stripe-cancel', { paymentId: started.body.semesterPaymentId });
    assert.equal(cancelled.status, 200);assert.equal(records.length, 1);
    assert.equal(records[0]._id, id('7'));assert.equal(records[0].semesterPaymentId, null);
    assert.equal(records[0].statusHistory[0].note, 'Original request approved');
    assert.equal((await call()).status, 200);assert.equal(wallets[0].transactions.length, 1);
  });

  it('never adopts legacy records with an active checkout or evidence of an earlier wallet payment', async () => {
    records.push(legacyRecord({ gatewayCheckoutSessionId: 'cs_test_old' }));
    assert.equal((await call()).status, 409);assert.equal(wallets[0].transactions.length, 0);
    records[0].gatewayCheckoutSessionId = null;
    wallets[0].transactions.push({type: 'payment', relatedRequest: id('3'), relatedPayment: 'EH-WALLET-333333333333-0', amountPiasters: 160000});
    assert.equal((await call()).status, 409);assert.equal(wallets[0].transactions.length, 1);
  });

  it('requires the confirmed total and rejects altered approved prices without debiting the wallet', async () => {
    assert.equal((await call('pay-wallet', { expected: 160000 })).status, 409);
    assert.equal((await call('pay-wallet', { expected: null })).status, 400);
    requests[0].cost.items[0].amount = 1;
    assert.equal((await call()).status, 409);
    assert.equal(wallets[0].transactions.length, 0);
    assert.equal(records.length, 0);
  });

  it('declines an insufficient wallet for the combined balance and allows choosing card payment instead', async () => {
    wallets[0].balancePiasters = 300000; // Enough for either course alone, but not the semester.
    const failed = await call();
    assert.equal(failed.status, 409);
    assert.match(failed.body.message, /semester balance is EGP 4600/);
    assert.equal(wallets[0].transactions.length, 0);
    assert.ok(records.every(row => row.status === 'Awaiting Payment Choice'));
    assert.equal((await call('stripe-checkout')).status, 200);
    assert.equal(payments.length, 1);
  });

  it('recovers from a database interruption after the wallet debit without charging again', async () => {
    const original = Finance.updateOne;
    let interrupted = false;
    mock.method(Finance, 'updateOne', async (...args) => {
      if (!interrupted) { interrupted = true; throw Error('Simulated write interruption'); }
      return original(...args);
    });
    assert.equal((await call()).status, 500);
    assert.equal(wallets[0].transactions.length, 1);
    assert.equal((await call()).status, 200);
    assert.equal(wallets[0].transactions.length, 1);
    assert.ok(records.every(row => row.status === 'Paid'));
  });

  it('serializes competing payment methods so one semester cannot be paid and deferred concurrently', async () => {
    const results = await Promise.all([call(), call('next-installment')]);
    assert.ok(results.some(row => row.status === 200 || row.status === 201));
    assert.ok(wallets[0].transactions.length <= 1);
    assert.equal(new Set(records.map(row => row.status)).size, 1);
    assert.ok(records.every(row => ['Paid', 'Deferred to Next Installment'].includes(row.status)));
  });

  it('recovers a partially recorded wallet payment before accepting a switch to card', async () => {
    const original = Finance.updateOne;
    let writes = 0;
    mock.method(Finance, 'updateOne', async (...args) => {
      if (++writes === 2) throw Error('Simulated interruption after the first paid allocation');
      return original(...args);
    });
    assert.equal((await call()).status, 500);
    assert.equal(records[0].status, 'Paid');
    assert.equal(records[1].status, 'Awaiting Payment Choice');
    const recovered = await call('stripe-checkout');
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.paid, true);
    assert.equal(wallets[0].transactions.length, 1);
    assert.equal(stripeCalls.length, 0);
    assert.ok(records.every(row => row.status === 'Paid'));
  });

  it('resumes a partially recorded installment choice without debiting the wallet', async () => {
    const original = Finance.updateOne;
    let writes = 0;
    mock.method(Finance, 'updateOne', async (...args) => {
      if (++writes === 2) throw Error('Simulated interruption during installment allocation');
      return original(...args);
    });
    assert.equal((await call('next-installment')).status, 500);
    const recovered = await call();
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.settlement.status, 'deferred');
    assert.equal(wallets[0].transactions.length, 0);
    assert.ok(records.every(row => row.status === 'Deferred to Next Installment'));
  });

  it('keeps an uncertain wallet operation claimed until a wallet retry resolves it', async () => {
    const original = Wallet.findOneAndUpdate;
    let interrupted = false;
    mock.method(Wallet, 'findOneAndUpdate', (...args) => {
      if (!interrupted) { interrupted = true; throw Error('Wallet outcome temporarily unknown'); }
      return original(...args);
    });
    assert.equal((await call()).status, 500);
    payments[0].leaseUntil = new Date(0);
    assert.equal((await call('stripe-checkout')).status, 409);
    assert.equal((await call('next-installment')).status, 409);
    assert.equal(stripeCalls.length, 0);
    assert.equal((await call()).status, 200);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('defers the entire semester with one confirmation and no wallet debit', async () => {
    const result = await call('next-installment');
    assert.equal(result.status, 201);
    assert.ok(records.every(row => row.status === 'Deferred to Next Installment'));
    assert.equal(wallets[0].transactions.length, 0);
    const receipt = await get(`/semester-payments/${result.body.semesterPaymentId}/receipt`);
    assert.equal(receipt.body.document.amount, 4600);
    assert.equal(receipt.body.document.type, 'deferred-confirmation');
    assert.equal((await call('next-installment')).body.alreadySettled, true);
  });

  it('opens one idempotent card checkout for the full semester and blocks wallet payment while it is open', async () => {
    const result = await call('stripe-checkout');
    assert.equal(result.status, 200);
    const params = new URLSearchParams(stripeCalls[0].options.body);
    const line = (index, field) => params.get(`line_items[${index}][price_data]${field}`);
    assert.equal(params.get('line_items[0][quantity]'), '1');
    assert.equal(Number(line(0, '[unit_amount]')) + Number(line(1, '[unit_amount]')), 460000);
    assert.equal(line(2, '[unit_amount]'), null);
    assert.equal(line(0, '[product_data][name]'), 'Extra hours: CSEN 102');
    assert.ok(line(0, '[product_data][description]').endsWith('New course · 2 credit hours × EGP 800 per hour'));
    assert.ok(line(1, '[product_data][description]').endsWith('Repeated course · 3 credit hours × EGP 1,000 per hour'));
    assert.equal(line(1, '[product_data][images][0]'), 'https://files.stripe.test/repeated-course.png');
    assert.equal(params.get('branding_settings[icon][url]'), 'https://files.stripe.test/icon.png');
    assert.equal(params.get('metadata[semesterPaymentId]'), result.body.semesterPaymentId);
    assert.equal(stripeCalls[0].options.headers['Idempotency-Key'], 'extra-hours-semester-' + result.body.semesterPaymentId);
    assert.ok(params.get('success_url').includes('semesterPaymentId='));
    assert.equal((await call('stripe-checkout')).body.checkoutUrl, stripeSession.url);
    assert.equal(stripeCalls.filter(row => row.options.method === 'POST').length, 1);
    assert.equal((await call()).status, 409);
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('opens the same charge without its appearance when the card provider refuses it', async () => {
    refuseAppearance = true;
    const result = await call('stripe-checkout');
    assert.equal(result.status, 200);
    const [styled, plain] = stripeCalls.map(row => new URLSearchParams(row.options.body));
    assert.equal(plain.get('branding_settings[button_color]'), null);
    for (const field of ['line_items[0][price_data][unit_amount]', 'line_items[1][price_data][unit_amount]', 'metadata[semesterPaymentId]', 'success_url']) {
      assert.equal(plain.get(field), styled.get(field));
    }
    assert.equal(stripeCalls[1].options.headers['Idempotency-Key'], 'extra-hours-semester-' + result.body.semesterPaymentId + '-plain');
  });

  it('opens the card fields on our own page only when it asks for them and the public key is set', async () => {
    const oldPublic = process.env.STRIPE_PUBLISHABLE_KEY;
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_local_only';
    stripeSession = { id: 'cs_test_semester', client_secret: 'cs_test_semester_secret_x', url: null, status: 'open', payment_status: 'unpaid' };
    try {
      const body = { expectedAmountPiasters: 460000, inPage: true };
      const result = await call('stripe-checkout', { body });
      assert.equal(result.status, 200);
      assert.deepEqual([result.body.clientSecret, result.body.publishableKey, result.body.sessionId, result.body.checkoutUrl],
        ['cs_test_semester_secret_x', 'pk_test_local_only', 'cs_test_semester', undefined]);
      const params = new URLSearchParams(stripeCalls[0].options.body);
      assert.equal(params.get('ui_mode'), 'elements');
      assert.ok(params.get('return_url').includes('extraHoursPayment=success'));
      for (const field of ['success_url', 'cancel_url', 'branding_settings[button_color]', 'line_items[0][price_data][product_data][images][0]']) assert.equal(params.get(field), null);
      assert.equal(stripeCalls[0].options.headers['Idempotency-Key'], 'extra-hours-semester-' + result.body.semesterPaymentId + '-page');
      assert.equal((await call('stripe-checkout', { body })).body.clientSecret, 'cs_test_semester_secret_x');
      assert.equal((await call('stripe-checkout')).status, 409);
      assert.equal(stripeCalls.filter(row => row.options.method === 'POST').length, 1);
    } finally {
      if (oldPublic === undefined) delete process.env.STRIPE_PUBLISHABLE_KEY; else process.env.STRIPE_PUBLISHABLE_KEY = oldPublic;
    }
  });

  it('marks every course paid only after verifying the exact card total, student and semester payment', async () => {
    const started = await call('stripe-checkout');
    stripeSession = paidSession(payments[0]);
    stripeSession.amount_total = 160000;
    const options = { paymentId: started.body.semesterPaymentId, body: { sessionId: 'cs_test_semester' } };
    assert.equal((await call('stripe-confirm', options)).status, 409);
    assert.ok(records.every(row => row.status !== 'Paid'));
    stripeSession = paidSession(payments[0]);
    stripeSession.metadata.studentId = 'ANOTHER-STUDENT';
    assert.equal((await call('stripe-confirm', options)).status, 409);
    stripeSession = paidSession(payments[0]);
    assert.equal((await call('stripe-confirm', options)).status, 200);
    assert.equal((await call('stripe-confirm', options)).body.alreadyPaid, true);
    assert.ok(records.every(row => row.status === 'Paid'));
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('cancels an unpaid checkout safely, preserves its history and allows a subsequent wallet payment', async () => {
    const started = await call('stripe-checkout');
    stripeSession.status = 'expired';
    assert.equal((await call('stripe-cancel', { paymentId: started.body.semesterPaymentId })).body.cancelled, true);
    assert.equal(records.length, 0);
    assert.equal(requests[0].settlementHistory.length, 2);
    assert.equal((await call()).status, 200);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('does not cancel a completed but unconfirmed card payment or charge the wallet afterwards', async () => {
    const started = await call('stripe-checkout');
    stripeSession.status = 'complete';
    assert.equal((await call('stripe-cancel', { paymentId: started.body.semesterPaymentId })).status, 409);
    assert.equal((await call()).status, 409);
    assert.equal(records.length, 2);
    assert.equal(wallets[0].transactions.length, 0);
  });

  it('clears an expired unpaid checkout and permits a fresh payment attempt', async () => {
    await call('stripe-checkout');
    stripeSession.status = 'expired';
    assert.equal((await call('stripe-checkout')).status, 409);
    assert.equal(records.length, 0);
    assert.equal((await call()).status, 200);
    assert.equal(wallets[0].transactions.length, 1);
  });

  it('enforces student ownership, advising role and receipt ownership', async () => {
    assert.equal((await call('pay-wallet', { who: id('9') })).status, 403);
    assert.equal((await call('pay-wallet', { who: id('2') })).status, 404);
    const paid = await call();
    assert.equal((await get(`/semester-payments/${paid.body.semesterPaymentId}/receipt`, id('2'))).status, 404);
  });

  it('rejects inactive accounts and unavailable card configuration without a debit', async () => {
    users[0].isActive = false;
    assert.equal((await call()).status, 403);
    users[0].isActive = true;
    process.env.STRIPE_SECRET_KEY = 'sk_live_not_allowed';
    assert.equal((await call('stripe-checkout')).status, 503);
    assert.equal(wallets[0].transactions.length, 0);
    assert.ok(records.every(row => row.status !== 'Paid'));
    assert.equal((await call()).status, 200);
  });
});

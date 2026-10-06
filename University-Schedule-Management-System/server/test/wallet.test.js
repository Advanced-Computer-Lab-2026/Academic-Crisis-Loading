import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Wallet } from '../src/models/Wallet.js';
import { Session } from '../src/models/Session.js';
import { hashToken } from '../src/middleware/auth.js';
import { walletAccess } from '../src/middleware/walletAccess.js';

let server;
let baseUrl;
let users;
let wallets;
let previousMode;
let previousNodeEnv;
const studentId = '1'.repeat(24);
const token = 'a'.repeat(64);

async function request(path = '/api/wallet', options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...(options.token ? { headers: { Authorization: `Bearer ${options.token}` } } : {}),
    method: options.method || 'GET'
  });
  return { status: response.status, body: await response.json() };
}

describe('Requirement 89 wallet balance and transaction history', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    previousMode = process.env.WALLET_TEST_MODE;
    previousNodeEnv = process.env.NODE_ENV;
    process.env.WALLET_TEST_MODE = 'false';
    process.env.NODE_ENV = 'test';
    users = [
      { _id: studentId, name: 'Test Advising Student', email: 'test.student@student.guc.edu.eg',
        role: 'advising-student', password: 'hidden-hash', isActive: true },
      { _id: '2'.repeat(24), name: 'Other Student', email: 'other@student.guc.edu.eg',
        role: 'advising_student', isActive: true }
    ];
    wallets = [{
      student: studentId, balancePiasters: 75050,
      transactions: [
        { _id: '3'.repeat(24), type: 'refund', amountPiasters: 100050,
          date: new Date('2026-10-07T09:00:00Z'), relatedRequest: 'request-1', relatedPayment: null,
          resultingBalancePiasters: 100050 },
        { _id: '4'.repeat(24), type: 'payment', amountPiasters: 25000,
          date: new Date('2026-10-07T10:00:00Z'), relatedRequest: 'request-2', relatedPayment: 'payment-1',
          resultingBalancePiasters: 75050 }
      ]
    }, { student: users[1]._id, balancePiasters: 999900, transactions: [] }];
    mock.method(User, 'findOne', async filter => users.find(user =>
      (filter._id ? user._id === filter._id : user.email === filter.email)
      && filter.role.$in.includes(user.role)) || null);
    mock.method(Wallet, 'findOne', async filter => wallets.find(wallet => wallet.student === filter.student) || null);
    mock.method(Session, 'findOne', filter => ({
      populate: async () => filter.tokenHash === hashToken(token)
        ? { user: users[0], expiresAt: new Date(Date.now() + 60000) } : null
    }));
    mock.method(Wallet, 'create', () => assert.fail('Viewing a wallet must not write data'));
    mock.method(Wallet, 'findOneAndUpdate', () => assert.fail('Viewing a wallet must not write data'));
  });

  afterEach(() => {
    mock.restoreAll();
    if (previousMode === undefined) delete process.env.WALLET_TEST_MODE;
    else process.env.WALLET_TEST_MODE = previousMode;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  it('returns the own balance and refund/payment details in EGP, newest first', async () => {
    const response = await request('/api/wallet', { token });
    assert.equal(response.status, 200);
    assert.equal(response.body.wallet.balance, 750.5);
    assert.equal(response.body.wallet.currency, 'EGP');
    assert.equal('password' in response.body.wallet.student, false);
    assert.deepEqual(response.body.wallet.transactions[0], {
      id: '4'.repeat(24), type: 'payment', direction: 'debit', amount: 250,
      date: '2026-10-07T10:00:00.000Z', relatedRequest: 'request-2', relatedPayment: 'payment-1',
      resultingBalance: 750.5
    });
    assert.deepEqual(response.body.wallet.transactions[1], {
      id: '3'.repeat(24), type: 'refund', direction: 'credit', amount: 1000.5,
      date: '2026-10-07T09:00:00.000Z', relatedRequest: 'request-1', relatedPayment: null,
      resultingBalance: 1000.5
    });
  });

  it('does not modify the wallet or fabricate transactions during repeated reads', async () => {
    const previous = structuredClone(wallets);
    await request('/api/wallet', { token });
    await request('/api/wallet', { token });
    assert.deepEqual(wallets, previous);
  });

  it('returns a zero balance and empty history for a student with no wallet record', async () => {
    wallets = [];
    const response = await request('/api/wallet', { token });
    assert.equal(response.status, 200);
    assert.equal(response.body.wallet.balance, 0);
    assert.deepEqual(response.body.wallet.transactions, []);
  });

  it('prevents an authenticated student from selecting another student', async () => {
    const response = await request('/api/wallet?studentEmail=other@student.guc.edu.eg', { token });
    assert.equal(response.status, 403);
    assert.equal('wallet' in response.body, false);
    assert.equal((await request(`/api/wallet?studentEmail=${users[0].email}`, { token })).status, 200);
  });

  it('requires a session and rejects inactive accounts', async () => {
    assert.equal((await request()).status, 401);
    assert.equal((await request('/api/wallet', { token: 'b'.repeat(64) })).status, 401);
    users[0].isActive = false;
    assert.equal((await request('/api/wallet', { token })).status, 401);
  });

  it('rejects normal students and staff while accepting the legacy advising role', async () => {
    for (const role of ['normal-student', 'advisor', 'coordinator', 'administrator']) {
      users[0].role = role;
      assert.equal((await request('/api/wallet', { token })).status, 403);
    }
    users[0].role = 'advising_student';
    users[0].fullName = users[0].name;
    delete users[0].name;
    const response = await request('/api/wallet', { token });
    assert.equal(response.status, 200);
    assert.equal(response.body.wallet.student.name, 'Test Advising Student');
  });

  it('supports local No Auth testing with a normalized existing student email', async () => {
    process.env.WALLET_TEST_MODE = 'true';
    const response = await request('/api/wallet?studentEmail=%20TEST.STUDENT%40STUDENT.GUC.EDU.EG%20');
    assert.equal(response.status, 200);
    assert.equal(response.body.wallet.balance, 750.5);
    const other = await request('/api/wallet?studentEmail=other@student.guc.edu.eg');
    assert.equal(other.body.wallet.balance, 9999);
  });

  it('validates test-mode emails and rejects missing/non-advising accounts', async () => {
    process.env.WALLET_TEST_MODE = 'true';
    assert.equal((await request()).status, 400);
    for (const query of ['studentEmail=invalid', 'studentEmail=test@guc.edu.eg',
      'studentEmail=test.student@student.guc.edu.eg&balance=1000']) {
      assert.equal((await request(`/api/wallet?${query}`)).status, 400);
    }
    assert.equal((await request('/api/wallet?studentEmail=missing@student.guc.edu.eg')).status, 404);
    users[0].role = 'normal-student';
    assert.equal((await request(`/api/wallet?studentEmail=${users[0].email}`)).status, 404);
  });

  it('looks up local wallets by MongoDB student ID and validates identifiers', async () => {
    process.env.WALLET_TEST_MODE = 'true';
    const response = await request(`/api/wallet?studentId=${studentId}`);
    assert.equal(response.status, 200);
    assert.equal(response.body.wallet.student.id, studentId);
    assert.equal(response.body.wallet.balance, 750.5);
    assert.equal((await request('/api/wallet?studentId=invalid')).status, 400);
    assert.equal((await request(`/api/wallet?studentId=${studentId}&studentEmail=${users[0].email}`)).status, 400);
    assert.equal((await request(`/api/wallet?studentId=${'9'.repeat(24)}`)).status, 404);
  });

  it('allows authenticated ID lookup only for the student own wallet', async () => {
    assert.equal((await request(`/api/wallet?studentId=${studentId}`, { token })).status, 200);
    assert.equal((await request(`/api/wallet?studentId=${users[1]._id}`, { token })).status, 403);
  });

  it('does not allow test-mode authentication bypass in production or for remote requests', async () => {
    process.env.WALLET_TEST_MODE = 'true';
    process.env.NODE_ENV = 'production';
    assert.equal((await request(`/api/wallet?studentEmail=${users[0].email}`)).status, 401);
    process.env.NODE_ENV = 'test';
    let status;
    walletAccess({ socket: { remoteAddress: '192.0.2.1' }, get: () => undefined }, {
      status(value) { status = value; return this; }, json() {}
    }, () => assert.fail('A remote client cannot skip login'));
    assert.equal(status, 401);
  });

  it('keeps wallet routes read-only', async () => {
    process.env.WALLET_TEST_MODE = 'true';
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      assert.equal((await request(`/api/wallet?studentEmail=${users[0].email}`, { method })).status, 404);
    }
  });

  it('validates monetary amounts and related references using the actual Mongoose schema', async () => {
    const valid = new Wallet(wallets[0]);
    await valid.validate();
    const empty = new Wallet({ student: studentId });
    await empty.validate();
    assert.equal(empty.balancePiasters, 0);
    for (const balancePiasters of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      await assert.rejects(new Wallet({ student: studentId, balancePiasters }).validate());
    }
    for (const changes of [
      { amountPiasters: 0 }, { amountPiasters: 10.5 }, { resultingBalancePiasters: -1 },
      { type: 'deposit' }, { relatedRequest: null, relatedPayment: null }
    ]) {
      await assert.rejects(new Wallet({ student: studentId,
        transactions: [{ ...wallets[0].transactions[0], ...changes }] }).validate());
    }
  });
});

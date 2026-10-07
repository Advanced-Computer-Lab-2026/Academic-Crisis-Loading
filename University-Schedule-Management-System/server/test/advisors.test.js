import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { Session } from '../src/models/Session.js';
import { hashToken } from '../src/middleware/auth.js';
import { advisorAccess } from '../src/middleware/advisorAccess.js';

let server;
let baseUrl;
let users;
let sessions;
let previousTestMode;
let previousNodeEnv;
const coordinatorToken = 'a'.repeat(64);
const advisorToken = 'b'.repeat(64);
const administratorToken = 'c'.repeat(64);
const passwordHash = await bcrypt.hash('test-password', 10);

async function request(path, { token, body, method = 'GET' } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

describe('Requirement 11 advisor API and its authentication dependency', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    previousTestMode = process.env.ADVISOR_TEST_MODE;
    previousNodeEnv = process.env.NODE_ENV;
    delete process.env.ADVISOR_TEST_MODE;
    process.env.NODE_ENV = 'test';
    users = [
      { _id: '1'.repeat(24), name: 'Test Coordinator', email: 'coordinator@guc.edu.eg',
        password: passwordHash, role: 'coordinator', isActive: true },
      { _id: '2'.repeat(24), name: 'Test Advisor Full Name', email: 'advisor@guc.edu.eg',
        password: passwordHash, role: 'advisor', isActive: true, isAdvisingAdvisor: false },
      { _id: '3'.repeat(24), name: 'Test Administrator', email: 'admin@guc.edu.eg',
        password: passwordHash, role: 'administrator', isActive: true },
      { _id: '4'.repeat(24), name: 'Test Student', email: 'student@student.guc.edu.eg',
        password: passwordHash, role: 'normal-student', isActive: true }
    ];
    sessions = [coordinatorToken, advisorToken, administratorToken].map((token, index) => ({
      tokenHash: hashToken(token), user: users[index]._id,
      expiresAt: new Date(Date.now() + 60000)
    }));

    // Exercise real HTTP routes, Joi, bcrypt and middleware with an isolated database double.
    mock.method(User, 'findOne', async filter => users.find(user =>
      user.email === filter.email && (!filter.role || user.role === filter.role)) || null);
    mock.method(User, 'findOneAndUpdate', async (filter, update, options) => {
      assert.equal(options.new, true);
      assert.equal(options.runValidators, true);
      assert.deepEqual(filter.isAdvisingAdvisor, { $ne: true });
      const user = users.find(user => user.email === filter.email
        && user.role === filter.role && user.isAdvisingAdvisor !== true);
      if (!user) return null;
      Object.assign(user, update.$set);
      return user;
    });
    mock.method(User, 'find', () => ({
      sort() { return { lean: async () => users }; }
    }));
    mock.method(User, 'findByIdAndUpdate', async (id, update) => {
      const user = users.find(user => user._id === id);
      if (!user) return null;
      Object.assign(user, update.$set);
      return user;
    });
    mock.method(User, 'create', async value => ({
      ...value, _id: '5'.repeat(24), createdAt: new Date()
    }));
    mock.method(Session, 'create', async value => { sessions.push(value); return value; });
    mock.method(Session, 'findOne', filter => ({
      populate: async () => {
        const session = sessions.find(session => session.tokenHash === filter.tokenHash
          && session.expiresAt > filter.expiresAt.$gt);
        return session ? { ...session, user: users.find(user => user._id === session.user) } : null;
      }
    }));
  });

  afterEach(() => {
    mock.restoreAll();
    if (previousTestMode === undefined) delete process.env.ADVISOR_TEST_MODE;
    else process.env.ADVISOR_TEST_MODE = previousTestMode;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  });

  it('allows anonymous lookup, addition, and user listing', async () => {
    const lookup = await request('/api/advisors/lookup?email=advisor@guc.edu.eg');
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.advisor.name, users[1].name);
    const addition = await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    });
    assert.equal(addition.status, 201);
    assert.equal(addition.body.advisor.isAdvisingAdvisor, true);
    assert.equal(sessions.length, 3);
    assert.equal((await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    })).status, 409);
    assert.equal((await request('/api/users')).status, 200);
  });

  it('allows advisor operations anonymously in production', async () => {
    process.env.ADVISOR_TEST_MODE = 'true';
    process.env.NODE_ENV = 'production';
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg')).status, 200);
    assert.equal((await request('/api/advisors', {
      method: 'POST', body: { email: users[1].email }
    })).status, 201);
  });

  it('does not impose a login gate on remote clients', () => {
    process.env.ADVISOR_TEST_MODE = 'true';
    advisorAccess({ socket: { remoteAddress: '192.0.2.1' }, get: () => undefined },
      {}, () => assert.ok(true));
  });

  it('logs an existing Coordinator in and stores only the token hash', async () => {
    const response = await request('/api/auth/login', { method: 'POST', body: {
      email: ' Coordinator@GUC.EDU.EG ', password: 'test-password'
    } });
    assert.equal(response.status, 200);
    assert.match(response.body.token, /^[a-f0-9]{64}$/);
    assert.equal(sessions.at(-1).tokenHash, hashToken(response.body.token));
    assert.equal(response.body.user.role, 'coordinator');
    assert.equal('password' in response.body.user, false);
    const lookup = await request('/api/advisors/lookup?email=advisor@guc.edu.eg', {
      token: response.body.token
    });
    assert.equal(lookup.status, 200);
  });

  it('rejects incorrect credentials and unknown accounts', async () => {
    for (const body of [
      { email: 'coordinator@guc.edu.eg', password: 'wrong' },
      { email: 'missing@guc.edu.eg', password: 'test-password' }
    ]) {
      assert.equal((await request('/api/auth/login', { method: 'POST', body })).status, 401);
    }
  });

  it('rejects inactive users at login without requiring login for advisor operations', async () => {
    users[0].isActive = false;
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: users[0].email, password: 'test-password'
    } })).status, 401);
    assert.equal((await request('/api/advisors', { method: 'POST',
      body: { email: users[1].email } })).status, 201);
  });

  it('enforces student and staff email domains at login', async () => {
    users[0].email = 'coordinator@student.guc.edu.eg';
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: users[0].email, password: 'test-password'
    } })).status, 401);
    assert.equal((await request('/api/auth/login', { method: 'POST', body: {
      email: 'coordinator@example.com', password: 'test-password'
    } })).status, 400);
  });

  it('allows anonymous advisor lookup and addition', async () => {
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg')).status, 200);
    assert.equal((await request('/api/advisors', { method: 'POST',
      body: { email: users[1].email } })).status, 201);
  });

  it('does not require a valid or unexpired session', async () => {
    sessions[0].expiresAt = new Date(Date.now() - 1000);
    for (const token of [coordinatorToken, 'd'.repeat(64)]) {
      assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', { token })).status, 200);
    }
  });

  it('does not impose role-based restrictions on advisor operations', async () => {
    for (const token of [advisorToken, administratorToken]) {
      assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', { token })).status, 200);
      users[1].isAdvisingAdvisor = false;
      assert.equal((await request('/api/advisors', { method: 'POST', token,
        body: { email: users[1].email } })).status, 201);
    }
    users[0].role = 'advisor';
    assert.equal((await request('/api/advisors/lookup?email=advisor@guc.edu.eg', {
      token: coordinatorToken
    })).status, 200);
  });

  it('displays the full name without changing membership or exposing credentials', async () => {
    const response = await request('/api/advisors/lookup?email=%20ADVISOR%40GUC.EDU.EG%20', {
      token: coordinatorToken
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.advisor, {
      id: users[1]._id, name: users[1].name, email: users[1].email, isAdvisingAdvisor: false
    });
    assert.equal(users[1].isAdvisingAdvisor, false);
  });

  it('adds an existing advisor without replacing their account or history', async () => {
    users[1].academicHistory = [{ action: 'existing action' }];
    const previous = structuredClone(users[1]);
    const response = await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: ' ADVISOR@GUC.EDU.EG ' } });
    assert.equal(response.status, 201);
    assert.equal(response.body.advisor.name, previous.name);
    assert.deepEqual(users[1], { ...previous, isAdvisingAdvisor: true });
    assert.equal('password' in response.body.advisor, false);
    assert.equal(users.length, 4);
  });

  it('handles existing documents without a membership flag', async () => {
    delete users[1].isAdvisingAdvisor;
    assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: users[1].email } })).status, 201);
  });

  it('rejects duplicate additions including simultaneous requests', async () => {
    const responses = await Promise.all([1, 2].map(() => request('/api/advisors', {
      method: 'POST', token: coordinatorToken, body: { email: users[1].email }
    })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
    assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
      body: { email: users[1].email } })).status, 409);
  });

  it('rejects malformed, student and non-GUC advisor emails on both endpoints', async () => {
    for (const email of ['invalid', 'student@student.guc.edu.eg', 'advisor@example.com',
      'advisor@guc.edu.eg.example.com']) {
      assert.equal((await request(`/api/advisors/lookup?email=${encodeURIComponent(email)}`, {
        token: coordinatorToken
      })).status, 400);
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body: { email } })).status, 400);
    }
  });

  it('rejects unknown emails and staff accounts that are not Advisors', async () => {
    for (const email of ['missing@guc.edu.eg', users[0].email, users[2].email]) {
      assert.equal((await request(`/api/advisors/lookup?email=${email}`, {
        token: coordinatorToken
      })).status, 404);
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body: { email } })).status, 404);
    }
  });

  it('rejects missing email and client-supplied role or membership fields', async () => {
    for (const body of [{}, { email: users[1].email, role: 'coordinator' },
      { email: users[1].email, isAdvisingAdvisor: true }]) {
      assert.equal((await request('/api/advisors', { method: 'POST', token: coordinatorToken,
        body })).status, 400);
    }
    assert.equal(users[1].isAdvisingAdvisor, false);
  });

  it('allows anonymous account creation and modification', async () => {
    const created = await request('/api/users', { method: 'POST', body: {
      name: 'Fake Coordinator', email: 'fake@guc.edu.eg', password: 'test-password'
    } });
    assert.equal(created.status, 201);
    assert.equal('password' in created.body.user, false);
    const updated = await request(`/api/users/${users[0]._id}`, { method: 'PATCH',
      body: { email: 'changed@guc.edu.eg' } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.user.role, 'coordinator');
    assert.equal(updated.body.user.isActive, true);
    assert.equal(updated.body.user._id, users[0]._id);
    assert.equal('password' in updated.body.user, false);

    const listed = await request('/api/users');
    assert.equal(listed.status, 200);
    assert.equal(listed.body.users[1].isAdvisingAdvisor, false);
    assert.equal(listed.body.users[0]._id, users[0]._id);
    assert.equal('password' in listed.body.users[0], false);
  });
});

import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Student from '../src/models/Student.js';

const email = 'reset.test@guc.edu.eg';
let server, base, account, messages, previousEnv;

async function post(path, body) {
  const response = await fetch(`${base}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

describe('Password reset one-time code', () => {
  before(async () => {
    previousEnv = Object.fromEntries(['NODE_ENV', 'EMAIL_USER', 'EMAIL_PASS', 'RETURN_OTP_IN_RESPONSE'].map(key => [key, process.env[key]]));
    // Exercise the actual mail adapter with a mocked transport, never SMTP.
    process.env.NODE_ENV = 'development';
    process.env.EMAIL_USER = 'mock-sender@example.com';
    process.env.EMAIL_PASS = 'mock-password';
    process.env.RETURN_OTP_IN_RESPONSE = 'true';
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  beforeEach(() => {
    account = { _id: '1'.repeat(24), name: 'Reset Account', email, password: 'old-hash', resetOtp: null, resetOtpExpires: null };
    messages = [];
    mock.method(nodemailer, 'createTransport', () => ({ async sendMail(message) { messages.push(message); return { accepted: [message.to] }; } }));
    mock.method(Student, 'findOne', () => ({ async select() { return null; } }));
    mock.method(User, 'findOne', async filter => filter.email === email ? { ...account } : null);
    mock.method(User, 'updateOne', async (filter, update) => {
      if (filter.resetOtp !== undefined && filter.resetOtp !== account.resetOtp) return { modifiedCount: 0 };
      Object.assign(account, update.$set);
      return { modifiedCount: 1 };
    });
  });
  afterEach(() => mock.restoreAll());

  it('always sends exactly six digits', async () => {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const result = await post('forgot-password', { email });
      assert.equal(result.status, 200);
      assert.match(result.body.otp, /^\d{6}$/);
      assert.equal(account.resetOtp, result.body.otp);
      assert.ok(messages.at(-1).text.includes(`one-time password is ${result.body.otp}.`));
    }
  });

  it('confirms the correct code without using it up or changing the password', async () => {
    const { body: { otp } } = await post('forgot-password', { email });
    assert.equal((await post('verify-otp', { email: ` ${email.toUpperCase()} `, otp })).status, 200);
    assert.equal(account.resetOtp, otp);
    assert.equal(account.password, 'old-hash');
    assert.equal((await post('reset-password', { email, otp, newPassword: 'New-password-1' })).status, 200);
    assert.ok(await bcrypt.compare('New-password-1', account.password));
    assert.equal(account.resetOtp, null);
    assert.equal((await post('verify-otp', { email, otp })).body.message, 'Invalid or expired OTP.');
  });

  it('rejects a wrong, badly formed, expired or missing code', async () => {
    const { body: { otp } } = await post('forgot-password', { email });
    const wrong = otp === '111111' ? '222222' : '111111';
    for (const value of [wrong, otp.slice(0, 5), `${otp}0`, 'abcdef', '', undefined, null, [otp], { $ne: null }]) {
      const result = await post('verify-otp', { email, otp: value });
      assert.deepEqual([result.status, result.body.message], [400, 'Invalid OTP.']);
      assert.equal((await post('reset-password', { email, otp: value, newPassword: 'x' })).status, 400);
    }
    assert.equal(account.password, 'old-hash');
    account.resetOtpExpires = new Date(Date.now() - 1);
    assert.deepEqual(await post('verify-otp', { email, otp }), { status: 400, body: { message: 'Invalid or expired OTP.' } });
    assert.deepEqual(await post('verify-otp', { email: 'nobody@guc.edu.eg', otp }), { status: 400, body: { message: 'Invalid or expired OTP.' } });
  });
});

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { addAdvisor, removeAdvisor } from '../src/controllers/advisorController.js';
import { User } from '../src/models/User.js';
import { Notification } from '../src/models/Notification.js';

for (const action of ['add', 'remove']) {
  test(`${action} advisor creates an unread membership notification even if email fails`, async () => {
    const oldEnv = { ...process.env };
    // Force a mail configuration failure without contacting an external mail server.
    process.env.NODE_ENV = 'test';
    process.env.SEND_REAL_EMAILS_IN_TESTS = 'true';
    delete process.env.EMAIL_USER;
    delete process.env.MAIL_USER;
    const advisor = {
      _id: '2'.repeat(24), email: 'advisor@guc.edu.eg', name: 'Advisor',
      role: 'advisor', isAdvisingAdvisor: true, async save() {}
    };
    let notification;
    let status = 200;
    let response;
    try {
      mock.method(console, 'error', () => {});
      mock.method(User, 'findOneAndUpdate', async () => advisor);
      mock.method(User, 'findOne', async () => advisor);
      mock.method(User, 'findById', async () => ({ role: 'coordinator' }));
      mock.method(User, 'updateMany', async () => ({ modifiedCount: 0 }));
      mock.method(Notification, 'create', async payload => {
        notification = new Notification(payload);
        await notification.validate();
        return notification;
      });
      const req = { body: { email: advisor.email }, query: {}, user: { id: '1'.repeat(24) }, get() {} };
      const res = { status(value) { status = value; return this; }, json(value) { response = value; } };
      await (action === 'add' ? addAdvisor : removeAdvisor)(req, res, err => { throw err; });
      assert.equal(status, action === 'add' ? 201 : 200);
      assert.equal(response.advisor.id, advisor._id);
      assert.equal(String(notification.recipient), advisor._id);
      assert.equal(notification.type, 'advising-membership');
      assert.equal(notification.isRead, false);
      assert.match(notification.title, action === 'add' ? /Added/ : /Removed/);
    } finally {
      mock.restoreAll();
      for (const key of ['NODE_ENV', 'SEND_REAL_EMAILS_IN_TESTS', 'EMAIL_USER', 'MAIL_USER']) {
        if (oldEnv[key] === undefined) delete process.env[key];
        else process.env[key] = oldEnv[key];
      }
    }
  });
}

process.env.NODE_ENV = 'test';

import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { Notification } from '../src/models/Notification.js';
import { lookupAdvisor, removeAdvisor } from '../src/controllers/advisorController.js';

const advisorId = new mongoose.Types.ObjectId();
const coordinatorId = new mongoose.Types.ObjectId();

function response() {
  const res = { statusCode: 200, body: null };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; return res; };
  return res;
}

async function call(handler, req) {
  const res = response();
  let failure;
  await handler(req, res, error => { failure = error; });
  if (failure) throw failure;
  return res;
}

describe('Coordinator advisor membership by GUC email', () => {
  let advisor;
  let historyWrites;

  beforeEach(() => {
    historyWrites = [];
    advisor = {
      _id: advisorId,
      role: 'advisor',
      name: 'Dr. Reda',
      fullName: 'Dr. Ahmed Mahmoud Reda',
      email: 'ahmed.reda@guc.edu.eg',
      isAdvisingAdvisor: true,
      save: async () => advisor
    };
    const coordinator = { _id: coordinatorId, role: 'coordinator', email: 'coord@guc.edu.eg' };
    mock.method(User, 'findOne', async filter => (filter.email === advisor.email ? advisor : null));
    mock.method(User, 'findById', async id => (String(id) === String(coordinatorId) ? coordinator : null));
    mock.method(User, 'countDocuments', async () => 3);
    mock.method(User, 'updateMany', async () => ({ modifiedCount: 3 }));
    mock.method(Workflow, 'countDocuments', async () => 12);
    mock.method(ScheduleDraft, 'aggregate', async () => [{ _id: null, n: 9 }]);
    mock.method(Notification, 'create', async value => value);
    for (const [model, methods] of [[Workflow, ['deleteMany', 'deleteOne', 'updateMany']], [ScheduleDraft, ['deleteMany', 'deleteOne', 'updateMany']]]) {
      for (const method of methods) mock.method(model, method, async () => { historyWrites.push(`${model.modelName}.${method}`); return {}; });
    }
  });

  afterEach(() => mock.restoreAll());

  it('shows the advisor full name for a valid GUC email', async () => {
    const res = await call(lookupAdvisor, { query: { email: '  AHMED.REDA@guc.edu.eg ' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.advisor.name, 'Dr. Ahmed Mahmoud Reda');
    assert.equal(res.body.advisor.email, 'ahmed.reda@guc.edu.eg');
    assert.deepEqual(res.body.impact, { assignedStudents: 3, activityRecords: 12 });
  });

  it('rejects invalid and student emails, and unknown advisors', async () => {
    assert.equal((await call(lookupAdvisor, { query: { email: 'not-an-email' } })).statusCode, 400);
    assert.equal((await call(lookupAdvisor, { query: { email: 'someone@student.guc.edu.eg' } })).statusCode, 400);
    assert.equal((await call(lookupAdvisor, { query: { email: 'nobody@guc.edu.eg' } })).statusCode, 404);
  });

  it('removes an advisor by email without deleting their schedule activity history', async () => {
    const res = await call(removeAdvisor, {
      user: { id: coordinatorId },
      body: { email: 'ahmed.reda@guc.edu.eg' },
      query: {},
      get: () => undefined
    });
    assert.equal(res.statusCode, 200);
    assert.equal(advisor.isAdvisingAdvisor, false);
    assert.equal(res.body.advisor.unassignedStudentsCount, 3);
    assert.equal(res.body.preservedActivityRecords, 12);
    assert.deepEqual(historyWrites, []);
  });
});

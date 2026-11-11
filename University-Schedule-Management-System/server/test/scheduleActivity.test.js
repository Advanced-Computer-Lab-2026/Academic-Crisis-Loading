import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { ScheduleActivity } from '../src/models/ScheduleActivity.js';
import mongoose from 'mongoose';
import { recordWorkflowAction } from '../src/controllers/workflowController.js';
import { recordScheduleActivity, recordFromWorkflowEntry, activityFor } from '../src/services/scheduleActivityService.js';

const secret = process.env.JWT_SECRET || 'supersecretkey123';
const STAFF = '1'.repeat(24);
let server, baseUrl, account, captured, created, processedCount;

const rows = [
  { _id: 'a'.repeat(24), studentId: '52-60733', action: 'Reopened', scheduleVersion: 1, staffName: 'Dr. Sara Nabil Farouk',
    staffEmail: 'sara.nabil@guc.edu.eg', staffRole: 'coordinator', performedAt: new Date('2026-11-04T10:00:00Z'), reopeningReason: 'Wrong, course "X"' },
  { _id: 'b'.repeat(24), studentId: '52-60733', action: 'Processed', scheduleVersion: 1, staffName: '=Evil Name',
    staffEmail: 'adv@guc.edu.eg', staffRole: 'advisor', performedAt: new Date('2026-11-01T10:00:00Z'), reopeningReason: null }
];

async function call(path, auth = true) {
  const headers = auth ? { Authorization: `Bearer ${jwt.sign({ id: STAFF, role: 'coordinator' }, secret)}` } : {};
  const res = await fetch(`${baseUrl}${path}`, { headers });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, body: type.includes('json') ? await res.json() : await res.text() };
}

describe('Requirements 123-126: schedule activity history', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  beforeEach(() => {
    account = { _id: STAFF, role: 'coordinator', isActive: true, fullName: 'Dr. Sara Nabil Farouk', email: 'sara.nabil@guc.edu.eg' };
    captured = null; created = []; processedCount = 0;
    mock.method(User, 'findById', () => ({
      select: (fields) => {
        if (fields === 'studentId') return { lean: async () => ({ _id: 's1', studentId: '52-60733' }) };
        return fields.includes('fullName') && !fields.includes('isActive') ? { lean: async () => account } : Promise.resolve(account);
      }
    }));
    mock.method(ScheduleActivity, 'find', (filter) => {
      captured = filter;
      return { sort: () => ({ limit: () => ({ lean: async () => rows }) }) };
    });
    mock.method(ScheduleActivity, 'countDocuments', async () => processedCount);
    mock.method(ScheduleActivity, 'create', async (doc) => { created.push(doc); return doc; });
  });
  afterEach(() => mock.restoreAll());

  it('needs a token and a coordinator/administrator', async () => {
    assert.equal((await call('/api/schedule-activity', false)).status, 401);
    account.role = 'advisor';
    assert.equal((await call('/api/schedule-activity')).status, 403);
  });

  it('lists the global history with all required columns (123)', async () => {
    const { status, body } = await call('/api/schedule-activity');
    assert.equal(status, 200);
    assert.equal(body.count, 2);
    const first = body.entries[0];
    assert.deepEqual(Object.keys(first).sort(), ['action', 'id', 'performedAt', 'reopeningReason', 'scheduleVersion', 'staffEmail', 'staffName', 'staffRole', 'studentId']);
    assert.equal(first.staffRole, 'Coordinator');
    assert.equal(first.reopeningReason, 'Wrong, course "X"');
    assert.deepEqual(captured, {});
  });

  it("shows one student's history from the advising details (123)", async () => {
    await call('/api/schedule-activity?studentId=52-60733');
    assert.equal(captured.studentId, '52-60733');
  });

  it('filters by action type and date range (124)', async () => {
    await call('/api/schedule-activity?action=Reopened&dateFrom=2026-11-01&dateTo=2026-11-02');
    assert.equal(captured.action, 'Reopened');
    assert.equal(captured.performedAt.$gte.toISOString(), '2026-11-01T00:00:00.000Z');
    assert.equal(captured.performedAt.$lt.toISOString(), '2026-11-03T00:00:00.000Z');
  });

  it('searches by student ID, staff name or GUC email (125)', async () => {
    await call('/api/schedule-activity?q=sara.nabil@guc');
    assert.equal(captured.$or.length, 3);
    assert.ok(captured.$or[2].staffEmail.test('Sara.Nabil@guc.edu.eg'));
  });

  it('rejects bad filters with 400', async () => {
    for (const qs of ['action=Deleted', 'dateTo=2026-02-31', 'dateFrom=2026-11-05&dateTo=2026-11-01', 'studentId=a/b', 'x=1']) {
      assert.equal((await call(`/api/schedule-activity?${qs}`)).status, 400, qs);
    }
  });

  it('exports exactly the displayed history as a safe CSV (126)', async () => {
    const res = await call('/api/schedule-activity/export?action=Reopened&studentId=52-60733');
    assert.equal(res.status, 200);
    assert.match(res.type, /text\/csv/);
    assert.ok(res.body.startsWith('Student ID,Action,Schedule Version,Staff Name,Staff GUC Email,Staff Role,Date and Time,Reopening Reason'));
    assert.ok(res.body.includes('"Wrong, course ""X"""'));
    assert.ok(res.body.includes("'=Evil Name"));
    assert.equal(captured.action, 'Reopened');
    assert.equal(captured.studentId, '52-60733');
  });

  it('numbers schedule versions: process = next version, reopen = the version being reopened', async () => {
    const student = { _id: 's1', studentId: '52-60733' };
    processedCount = 0;
    await recordScheduleActivity({ student, action: 'Processed', staffId: STAFF });
    processedCount = 1;
    await recordScheduleActivity({ student, action: 'Reopened', staffId: STAFF, reason: 'Fix a clash' });
    processedCount = 1;
    await recordScheduleActivity({ student, action: 'Processed', staffId: STAFF });
    assert.deepEqual(created.map((c) => [c.action, c.scheduleVersion]), [['Processed', 1], ['Reopened', 1], ['Processed', 2]]);
    assert.equal(created[1].reopeningReason, 'Fix a clash');
    assert.equal(created[0].reopeningReason, null);
    assert.equal(created[0].staffEmail, 'sara.nabil@guc.edu.eg');
    assert.equal(await recordScheduleActivity({ student, action: 'Swap Open' }), null);
  });

  it('copies a Processed/Reopened workflow entry into the history, and ignores every other status', async () => {
    const base = { _id: 'w1', student: 's1', performedBy: STAFF, createdAt: new Date('2026-11-09T10:00:00Z') };
    await recordFromWorkflowEntry({ ...base, toStatus: 'Reopened', reason: 'Wrong group' });
    assert.equal(created.length, 1);
    assert.equal(created[0].action, 'Reopened');
    assert.equal(created[0].reopeningReason, 'Wrong group');
    assert.equal(created[0].studentId, '52-60733');
    assert.equal(String(created[0].workflow), 'w1');
    assert.equal(created[0].performedAt.toISOString(), '2026-11-09T10:00:00.000Z');
    assert.equal(await recordFromWorkflowEntry({ ...base, toStatus: 'Draft' }), null);
    assert.equal(created.length, 1, 'other status changes are not part of this history');
  });

  it('recognises a reopening even though it sends the schedule back to Draft (the advising controller)', async () => {
    assert.equal(activityFor({ action: 'Schedule Reopened', toStatus: 'Draft' }), 'Reopened');
    assert.equal(activityFor({ action: 'Schedule Processed', toStatus: 'Processed' }), 'Processed');
    assert.equal(activityFor({ action: 'Schedule Processed', toStatus: 'Ready to Process' }), 'Processed');
    assert.equal(activityFor({ action: 'Draft Created', toStatus: 'Draft' }), null);
    assert.equal(activityFor({ action: 'Marked Ready for Student Review', toStatus: 'Ready for Student Review' }), null);
    await recordFromWorkflowEntry({ _id: 'w9', student: 's1', action: 'Schedule Reopened', toStatus: 'Draft', performedBy: STAFF, reason: 'Wrong group', createdAt: new Date() });
    assert.equal(created.length, 1);
    assert.equal(created[0].action, 'Reopened');
    assert.equal(created[0].reopeningReason, 'Wrong group');
  });

  it('is recorded however the workflow entry is saved (hook on the Workflow model), and never blocks it', async () => {
    const oid = () => new mongoose.Types.ObjectId();
    mock.method(Workflow.collection, 'insertOne', async () => ({ acknowledged: true }));
    const entry = () => new Workflow({ student: oid(), action: 'Schedule Reopened', fromStatus: 'Processed', toStatus: 'Reopened', performedBy: oid(), reason: 'Wrong group' });
    await entry().save();
    assert.equal(created.length, 1, 'new Workflow().save()');
    assert.equal(created[0].reopeningReason, 'Wrong group');

    ScheduleActivity.create.mock.restore();
    mock.method(ScheduleActivity, 'create', async () => { throw new Error('db down'); });
    const originalError = console.error; console.error = () => {};
    const saved = await entry().save(); // must not throw
    console.error = originalError;
    assert.equal(saved.toStatus, 'Reopened');
  });

  it('recordWorkflowAction passes the reopening reason through to the workflow log', async () => {
    mock.method(Workflow, 'aggregate', async () => []);
    let logged;
    mock.method(Workflow, 'create', async (doc) => { logged = doc; return { _id: 'w1', ...doc }; });
    await recordWorkflowAction({ student: { _id: 's1', studentId: '52-60733', studentType: 'advising' }, action: 'Schedule Reopened', toStatus: 'Reopened', performedBy: STAFF, reason: 'Wrong group' });
    assert.equal(logged.reason, 'Wrong group');
    assert.equal(logged.toStatus, 'Reopened');
  });
});
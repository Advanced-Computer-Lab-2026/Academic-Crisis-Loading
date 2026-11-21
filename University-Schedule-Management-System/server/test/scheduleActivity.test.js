import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { ScheduleActivity } from '../src/models/ScheduleActivity.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import { cairoDayStart, nextCalendarDay } from '../src/utils/cairoDay.js';
import mongoose from 'mongoose';
import { recordWorkflowAction } from '../src/controllers/workflowController.js';
import { transition } from '../src/controllers/advisingScheduleController.js';
import { recordScheduleActivity, recordFromWorkflowEntry, activityFor } from '../src/services/scheduleActivityService.js';

const secret = process.env.JWT_SECRET || 'supersecretkey123';
const STAFF = '1'.repeat(24);
let server, baseUrl, account, captured, created, processedCount;

const rows = [
  { _id: 'a'.repeat(24), student: '2'.repeat(24), studentId: '52-60733', action: 'Reopened', scheduleVersion: 1, staffName: 'Dr. Sara Nabil Farouk',
    staffEmail: 'sara.nabil@guc.edu.eg', staffRole: 'coordinator', performedAt: new Date('2026-11-04T10:00:00Z'), reopeningReason: 'Wrong, course "X"' },
  { _id: 'b'.repeat(24), student: '2'.repeat(24), studentId: '52-60733', studentName: 'Original Student Name', action: 'Processed', scheduleVersion: 1, staffName: '=Evil Name',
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
    mock.method(ScheduleDraft, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
    mock.method(User, 'findById', () => ({
      select: (fields) => {
        if (fields === 'studentId fullName name role studentType') return { lean: async () => ({ _id: 's1', studentId: '52-60733', fullName: 'Student Example', role: 'advising_student' }) };
        return fields.includes('fullName') && !fields.includes('isActive') ? { lean: async () => account } : Promise.resolve(account);
      }
    }));
    mock.method(User, 'find', () => ({ select: () => ({ lean: async () => [{ _id: '2'.repeat(24), fullName: 'Current Student Name' }] }) }));
    mock.method(ScheduleActivity, 'find', (filter) => {
      captured = filter;
      const matched = rows.filter(row =>
        (!filter.studentId || row.studentId === filter.studentId) &&
        (!filter.action || row.action === filter.action) &&
        (!filter.$or || filter.$or.some(part => Object.entries(part).some(([key, rx]) => rx.test(row[key] || '')))) &&
        (!filter.performedAt?.$gte || row.performedAt >= filter.performedAt.$gte) &&
        (!filter.performedAt?.$lt || row.performedAt < filter.performedAt.$lt));
      return { sort: () => ({ lean: async () => matched.map(row => ({ ...row })) }) };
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
    assert.deepEqual(Object.keys(first).sort(), ['action', 'id', 'performedAt', 'reopeningReason', 'scheduleVersion', 'staffEmail', 'staffName', 'staffRole', 'studentId', 'studentName']);
    assert.equal(first.studentName, 'Current Student Name');
    assert.equal(body.entries[1].studentName, 'Original Student Name');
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
    assert.equal(captured.performedAt.$gte.toISOString(), '2026-10-31T22:00:00.000Z');
    assert.equal(captured.performedAt.$lt.toISOString(), '2026-11-02T22:00:00.000Z');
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
    assert.ok(res.body.startsWith('Student ID,Student Name,Action,Schedule Version,Staff Name,Staff GUC Email,Staff Role,Date and Time,Reopening Reason'));
    assert.ok(res.body.includes('Current Student Name'));
    assert.ok(res.body.includes('"Wrong, course ""X"""'));
    assert.ok(!res.body.includes('Evil Name'), 'export excludes rows outside the active action filter');
    assert.equal(captured.action, 'Reopened');
    assert.equal(captured.studentId, '52-60733');
    const all = await call('/api/schedule-activity/export');
    assert.ok(all.body.includes("'=Evil Name"), 'formula-like values are escaped');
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

  it('uses the actual schedule version even when another term has prior processing history', async () => {
    processedCount = 8;
    await recordFromWorkflowEntry({ _id: 'w2', student: 's1', action: 'Schedule Processed',
      toStatus: 'Processed', scheduleVersion: 1, performedBy: STAFF, createdAt: new Date() });
    assert.equal(created[0].scheduleVersion, 1);
  });

  it('recovers a missed activity copy from the durable schedule snapshot before listing', async () => {
    const activityKey = new mongoose.Types.ObjectId();
    ScheduleDraft.find.mock.restore();
    mock.method(ScheduleDraft, 'find', () => ({ select: () => ({ lean: async () => [{ student: 's1', history: [{
      activityKey, studentId: '52-60733', action: 'Schedule Reopened', version: 2,
      by: STAFF, byName: 'Dr. Sara', byEmail: 'sara@guc.edu.eg', byRole: 'coordinator',
      at: new Date('2026-11-04T10:00:00Z'), reason: 'Fix the schedule'
    }] }] }) }));
    ScheduleActivity.find.mock.restore();
    mock.method(ScheduleActivity, 'find', filter => filter.activityKey
      ? { select: () => ({ lean: async () => [] }) }
      : { sort: () => ({ lean: async () => rows }) });
    let recovered;
    mock.method(ScheduleActivity, 'updateOne', async (_filter, update) => { recovered = update.$setOnInsert; });
    assert.equal((await call('/api/schedule-activity?studentId=52-60733')).status, 200);
    assert.equal(recovered.scheduleVersion, 2);
    assert.equal(recovered.staffName, 'Dr. Sara');
    assert.equal(recovered.reopeningReason, 'Fix the schedule');
  });

  it('saves the audit snapshot with the schedule before writing its workflow event', async () => {
    const order = [];
    const draft = { version: 2, history: [], save: async () => { order.push('schedule'); } };
    const student = { _id: 's1', studentId: '52-60733', studentType: 'advising' };
    const actor = { _id: STAFF, fullName: 'Dr. Sara', email: 'sara@guc.edu.eg', role: 'coordinator' };
    mock.method(Workflow, 'aggregate', async () => []);
    let logged;
    mock.method(Workflow, 'create', async doc => { order.push('workflow'); logged = doc; return { ...doc, createdAt: new Date() }; });
    const { default: Student } = await import('../src/models/Student.js');
    mock.method(Student, 'updateOne', async () => ({}));
    const originalDb = mongoose.connection.db;
    mongoose.connection.db = { collection: () => ({ updateOne: async () => ({ matchedCount: 1 }) }) };
    try {
      await transition({ student, draft, actor, action: 'Schedule Reopened', toStatus: 'Draft', reason: 'Fix timetable' });
    } finally { mongoose.connection.db = originalDb; }
    assert.deepEqual(order, ['schedule', 'workflow']);
    assert.equal(draft.history[0].studentId, student.studentId);
    assert.equal(draft.history[0].version, 2);
    assert.equal(draft.history[0].reason, 'Fix timetable');
    assert.equal(String(draft.history[0].activityKey), String(logged.scheduleActivityKey));
    assert.equal(logged.scheduleVersion, 2);
    assert.equal(logged.scheduleStaffSnapshot.email, actor.email);
  });

  it('uses Cairo calendar boundaries even when daylight saving changes', () => {
    assert.equal(cairoDayStart('2026-11-01').toISOString(), '2026-10-31T22:00:00.000Z');
    const day = '2026-04-24';
    assert.equal(cairoDayStart(nextCalendarDay(day)) - cairoDayStart(day), 23 * 60 * 60 * 1000);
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

  it('does not record normal-student workflow events as advising schedule history', async () => {
    User.findById.mock.restore();
    mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => ({ _id: 's1', studentId: '52-60733', role: 'normal-student' }) }) }));
    assert.equal(await recordFromWorkflowEntry({ student: 's1', action: 'Schedule Processed', toStatus: 'Processed' }), null);
    assert.equal(created.length, 0);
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
    const originalDb = mongoose.connection.db;
    mongoose.connection.db = { collection: () => ({ updateOne: async () => ({ matchedCount: 1 }) }) };
    try {
      await recordWorkflowAction({ student: { _id: 's1', studentId: '52-60733', studentType: 'advising' }, action: 'Schedule Reopened', toStatus: 'Reopened', performedBy: STAFF, reason: 'Wrong group', scheduleVersion: 3 });
    } finally { mongoose.connection.db = originalDb; }
    assert.equal(logged.reason, 'Wrong group');
    assert.equal(logged.toStatus, 'Reopened');
    assert.equal(logged.scheduleVersion, 3);
  });
});

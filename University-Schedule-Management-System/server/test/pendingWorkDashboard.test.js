import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard } from '../src/controllers/coordinatorPendingWorkController.js';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { SwapRequest } from '../src/models/SwapRequest.js';
import AdvisingSlotChangeRequest from '../src/models/AdvisingSlotChangeRequest.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Finance from '../src/models/Extrahoursfinancialrecord.js';
import GraduationPlan from '../src/models/GraduationPlan.js';

const id = c => c.repeat(24);
const query = value => ({ select() { return this; }, lean: async () => value });

test('dashboard derives pending work from individual records and preserves completed swap history', async () => {
  const advisor = id('a'), advising = id('1'), normal = id('2'), partner = id('3');
  const users = [
    { _id: advising, name: 'Advisee', role: 'advising_student', studentType: 'advising', assignedAdvisor: advisor, workflowStatus: 'Processed', blockingStep: 'manually set' },
    { _id: normal, name: 'Normal', role: 'normal-student', studentType: 'normal' },
    { _id: partner, name: 'Partner', role: 'normal-student', studentType: 'normal' }
  ];
  const old = new Date('2026-01-01'), recent = new Date('2026-02-01');
  mock.method(User, 'find', filter => query(filter.$or ? users : [{ _id: advisor, name: 'Advisor' }]));
  mock.method(Workflow, 'aggregate', async () => [{ _id: advising, toStatus: 'Ready for Student Review', createdAt: old }]);
  mock.method(ExitExamRequest, 'find', () => query([]));
  mock.method(MandatoryCourseRemovalRequest, 'find', () => query([]));
  mock.method(ExtraHoursRequest, 'find', () => query([]));
  mock.method(GraduationPlan, 'find', () => query([]));
  mock.method(ScheduleDraft, 'find', () => query([]));
  mock.method(AdvisingSlotChangeRequest, 'find', () => query([
    { _id: id('4'), student: advising, status: 'pending', courseCode: 'CS 101', activityType: 'lecture' },
    { _id: id('5'), student: advising, status: 'pending', courseCode: 'CS 102', activityType: 'lab' }
  ]));
  mock.method(SwapRequest, 'find', () => query([
    { _id: id('6'), requester: normal, status: 'Open', currentGroup: '1', desiredGroups: ['2'], createdAt: recent },
    { _id: id('7'), requester: partner, completedBy: normal, status: 'Completed', currentGroup: '2', completedFromGroup: '1', completedAt: old }
  ]));
  mock.method(Finance, 'find', () => query([{ _id: id('8'), student: advising, status: 'Deferred to Next Installment', requestCancelledAt: recent, reversal: null, deferredChargePaidAt: null, amountPiasters: 120000 }]));
  try {
    const result = await buildDashboard();
    assert.equal(result.requests.filter(r => r.type === 'slot-change').length, 2);
    assert.equal(result.requests.filter(r => r.type === 'group-swap').length, 1);
    assert.equal(result.requests.filter(r => r.type === 'financial-reversal').length, 1);
    assert.equal(result.completedSwaps.length, 1);
    assert.equal(result.completedSwaps[0].completedBy, normal);
    const row = result.students.find(s => s.id === advising);
    assert.equal(row.workflow.status, 'Ready for Student Review');
    assert.match(row.workflow.blockingStep, /Slot-change request/);
    assert.match(row.workflow.blockingStep, /Financial reversal/);
    assert.equal(row.pending.length, 3);
    assert.equal(result.students.find(s => s.id === normal).workflow.status, 'Swap Request Open');
    assert.equal(result.groups.advisor.find(g => g.key === advisor).awaitingRequests, 3);
    assert.equal(result.totals.awaitingRequests, 4);
  } finally { mock.restoreAll(); }
});

test('uses actual saved schedule instead of manually stored workflow status when there is no action', async () => {
  const student = id('1');
  mock.method(User, 'find', filter => query(filter.$or ? [{ _id: student, role: 'advising_student', studentType: 'advising', workflowStatus: 'Processed', blockingStep: 'manual' }] : []));
  mock.method(Workflow, 'aggregate', async () => []);
  for (const Model of [ExitExamRequest, MandatoryCourseRemovalRequest, ExtraHoursRequest, GraduationPlan, SwapRequest, AdvisingSlotChangeRequest, Finance]) mock.method(Model, 'find', () => query([]));
  mock.method(ScheduleDraft, 'find', () => query([{ student, status: 'Draft', updatedAt: new Date('2026-01-01') }]));
  try { const data = await buildDashboard(); assert.equal(data.students[0].workflow.status, 'Draft'); assert.equal(data.students[0].workflow.blockingStep, null); }
  finally { mock.restoreAll(); }
});

test('derives approval, payment choice and deferred settlement from current request and finance records', async () => {
  const students = ['1', '2', '3'].map(c => ({ _id: id(c), role: 'advising_student', studentType: 'advising' }));
  const recent = new Date('2026-04-01');
  mock.method(User, 'find', filter => query(filter.$or ? students : []));
  mock.method(Workflow, 'aggregate', async () => []);
  for (const Model of [ExitExamRequest, MandatoryCourseRemovalRequest, GraduationPlan, SwapRequest, AdvisingSlotChangeRequest, ScheduleDraft]) mock.method(Model, 'find', () => query([]));
  mock.method(ExtraHoursRequest, 'find', () => query([
    { _id: id('4'), student: id('1'), decision: 'pending', submittedAt: recent },
    { _id: id('5'), student: id('2'), decision: 'approved', decidedAt: recent, cost: { items: [{ code: 'CS', amount: 800 }] } },
    { _id: id('6'), student: id('3'), decision: 'approved', decidedAt: recent, cost: { items: [{ code: 'CS', amount: 800 }] } }
  ]));
  mock.method(Finance, 'find', filter => query(filter.requestId ? [{ requestId: id('6'), courseIndex: 0, status: 'Deferred to Next Installment', settlementOption: 'next-installment', deferredChargeReference: 'DEF-1', date: new Date('2026-04-02') }] : []));
  try {
    const data = await buildDashboard();
    assert.equal(data.students.find(s => s.id === id('1')).workflow.status, 'Pending Approval');
    assert.equal(data.students.find(s => s.id === id('2')).workflow.status, 'Awaiting Payment Choice');
    assert.equal(data.students.find(s => s.id === id('3')).workflow.status, 'Deferred to Next Installment');
    assert.equal(data.requests.filter(r => r.type === 'extra-hours').length, 1);
    assert.equal(data.requests.filter(r => r.type === 'extra-hours-payment').length, 1);
  } finally { mock.restoreAll(); }
});

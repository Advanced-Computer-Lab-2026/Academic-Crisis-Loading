import { User } from '../models/User.js';
import { ALL_STATUSES } from '../models/Workflow.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursFinancialRecord from '../models/Extrahoursfinancialrecord.js';
import GraduationPlan from '../models/GraduationPlan.js';
import { calculateWorkflow, latestWorkflowByStudent } from './workflowController.js';
import { allExtraHoursCoursesSettled, settledCourseIndexes } from '../utils/extraHoursSettlement.js';

// Req 122: the Coordinator's PENDING-WORK DASHBOARD.   GET /api/coordinator/pending-work
// For EVERY student: workflow status, workflow stage, blocking step and the requests awaiting
// action, grouped by student type, request type and Advisor. READ-ONLY: the status is derived from
// the latest logged workflow action (calculateWorkflow), so nobody can overwrite it by hand.
//
// Requests awaiting action:
//   exitexamrequests                 pending                       -> Coordinator
//   mandatorycourseremovalrequests   pending                       -> Coordinator
//   extrahoursrequests               decision pending              -> Coordinator
//                                    approved + awaiting-choice    -> Student (payment choice)
//   graduationplans                  submitted                     -> Coordinator
// Group swaps and schedule-change requests are not stored as documents, so they are shown from the
// derived status ("Swap Request Open", "Change Request Pending") and its blocking step.

// Statuses that mean nothing is pending for the student. Every other status is open work.
export const COMPLETED_STATUSES = ['Schedule Assigned', 'Swap Completed', 'Swap Withdrawn', 'Swap Expired', 'Processed'];

// Workflow stages: the named steps of the advising flow (plus the normal-student swap flow).
// Every workflow status belongs to exactly one stage; an unknown status falls into "Other".
export const STAGES = [
  { key: 'draft', label: 'Draft' },
  { key: 'review', label: 'Review' },
  { key: 'change-request', label: 'Change request' },
  { key: 'approval', label: 'Approval' },
  { key: 'settlement', label: 'Settlement' },
  { key: 'processing', label: 'Processing' },
  { key: 'swap', label: 'Group swap' },
  { key: 'assigned', label: 'Schedule assigned' },
  { key: 'other', label: 'Other' }
];
const STAGE_OF = {
  'Not Started': 'draft',
  Draft: 'draft',
  Reopened: 'draft',
  'Ready for Student Review': 'review',
  'Change Request Pending': 'change-request',
  'Pending Approval': 'approval',
  'Awaiting Payment Choice': 'settlement',
  'Deferred to Next Installment': 'settlement',
  'Ready to Process': 'processing',
  Processed: 'processing',
  'Swap Request Open': 'swap',
  'Swap Completed': 'swap',
  'Swap Withdrawn': 'swap',
  'Swap Expired': 'swap',
  'Schedule Assigned': 'assigned'
};
const stageOf = (status) => STAGE_OF[status] ?? 'other';

export const REQUEST_TYPES = [
  { key: 'exit-exam', label: 'Exit-exam request', awaitingFrom: 'Coordinator' },
  { key: 'mandatory-course-removal', label: 'Mandatory-course removal', awaitingFrom: 'Coordinator' },
  { key: 'extra-hours', label: 'Extra credit hours', awaitingFrom: 'Coordinator' },
  { key: 'extra-hours-payment', label: 'Extra-hours payment choice', awaitingFrom: 'Student' },
  { key: 'graduation-plan', label: 'Graduation plan', awaitingFrom: 'Coordinator' },
  { key: 'group-swap', label: 'Group swap', awaitingFrom: null },
  { key: 'slot-change', label: 'Slot-change request', awaitingFrom: null },
  { key: 'advising-change', label: 'Advising schedule change request', awaitingFrom: null }
];
const TYPE = Object.fromEntries(REQUEST_TYPES.map((t) => [t.key, t]));
// the stages each kind of student moves through, in order (the page shows every one, even when empty)
const STUDENT_TYPES = [
  { key: 'advising', label: 'Advising students', stages: ['draft', 'review', 'change-request', 'approval', 'settlement', 'processing'] },
  { key: 'normal', label: 'Normal students', stages: ['swap', 'assigned'] }
];

const HEX24 = /^[a-f\d]{24}$/i;
const idOf = (value) => (value ? String(value) : null);
const pending = { $in: ['pending', null] }; // a record with no status yet counts as pending
const number = (n) => Number(n || 0).toLocaleString('en-US');

const isStudent = (u) => /student/i.test(String(u.role ?? '')) || ['normal', 'advising'].includes(u.studentType);
const studentTypeOf = (u) =>
  ['normal', 'advising'].includes(u.studentType) ? u.studentType : /advising/i.test(String(u.role ?? '')) ? 'advising' : 'normal';

const counts = (list) => {
  const map = new Map();
  for (const x of list) map.set(x, (map.get(x) || 0) + 1);
  return map;
};
const statusOrder = (status) => {
  const i = ALL_STATUSES.indexOf(status);
  return i === -1 ? ALL_STATUSES.length : i;
};

export async function buildDashboard() {
  // ---- students and their derived workflow ---------------------------------------------------
  const studentDocs = (
    await User.find({ $or: [{ role: /student/i }, { studentType: { $in: ['normal', 'advising'] } }] })
      .select('name fullName email studentId role studentType workflowStatus blockingStep assignedAdvisor advisor updatedAt')
      .lean()
  ).filter(isStudent);
  const logs = await latestWorkflowByStudent(studentDocs.map((s) => s._id));

  const students = studentDocs.map((s) => {
    const studentType = studentTypeOf(s);
    const wf = calculateWorkflow({ ...s, studentType }, logs.get(String(s._id)));
    return {
      doc: s,
      id: idOf(s._id),
      name: s.fullName || s.name || null,
      studentId: s.studentId ?? null,
      email: s.email ?? null,
      studentType,
      advisorId: idOf(s.assignedAdvisor || s.advisor),
      workflow: {
        status: wf.workflowStatus,
        stage: stageOf(wf.workflowStatus),
        blockingStep: wf.blockingStep ?? null,
        lastUpdate: wf.lastUpdate ?? null,
        state: COMPLETED_STATUSES.includes(wf.workflowStatus) ? 'completed' : 'open'
      }
    };
  });
  const byId = new Map(students.map((s) => [s.id, s]));

  // ---- requests awaiting action ---------------------------------------------------------------
  const [exits, removals, extraDocs, plans] = await Promise.all([
    ExitExamRequest.find({ status: pending }).lean(),
    MandatoryCourseRemovalRequest.find({ status: pending }).lean(),
    ExtraHoursRequest.find({ $or: [{ decision: pending }, { decision: 'approved', settlementStatus: 'awaiting-choice' }] }).lean(),
    GraduationPlan.find({ status: 'submitted' }).lean()
  ]);
  const waitingForPayment = extraDocs.filter((doc) => doc.decision === 'approved');
  const financialRecords = waitingForPayment.length
    ? await ExtraHoursFinancialRecord.find({
      requestId: { $in: waitingForPayment.map((doc) => String(doc._id)) },
      status: { $in: ['Paid', 'Deferred to Next Installment'] }
    }).lean()
    : [];
  const recordsByRequest = new Map();
  for (const record of financialRecords) {
    const requestRecords = recordsByRequest.get(record.requestId) || [];
    requestRecords.push(record);
    recordsByRequest.set(record.requestId, requestRecords);
  }
  const extras = extraDocs.filter((doc) => {
    if (doc.decision !== 'approved') return true;
    return !allExtraHoursCoursesSettled(doc, recordsByRequest.get(String(doc._id)) || []);
  });

  const raw = [];
  const add = (type, doc, summary, since) => raw.push({ type, doc, summary, since: since ?? null });
  for (const d of exits) add('exit-exam', d, [d.course?.code, d.course?.name].filter(Boolean).join(' '), d.submittedAt);
  for (const d of removals) add('mandatory-course-removal', d, [d.course?.code, d.course?.name].filter(Boolean).join(' '), d.submittedAt);
  for (const d of extras) {
    const hours = d.eligibility?.requestedHours ?? (d.courses || []).reduce((sum, c) => sum + (Number(c.hours) || 0), 0);
    if ((d.decision ?? 'pending') === 'pending') add('extra-hours', d, `${hours} extra hours, EGP ${number(d.cost?.total)}`, d.submittedAt);
    else {
      const requestRecords = recordsByRequest.get(String(d._id)) || [];
      const settled = settledCourseIndexes(d, requestRecords);
      const items = d.cost?.items || [];
      const outstanding = items.reduce((total, item, index) =>
        settled.has(index) ? total : total + (Number(item.amount) || 0), 0);
      add('extra-hours-payment', d, `EGP ${number(outstanding)} to settle`, d.decidedAt ?? d.submittedAt);
    }
  }
  for (const d of plans) {
    const courses = (d.terms || []).reduce((sum, t) => sum + (t.courses || []).length, 0);
    add('graduation-plan', d, `${(d.terms || []).length} terms, ${courses} courses`, d.submittedAt);
  }
  // not stored as documents: shown from the derived status and its blocking step
  for (const s of students) {
    if (s.workflow.status === 'Swap Request Open') {
      raw.push({ type: 'group-swap', doc: { _id: null, student: s.doc._id }, summary: s.workflow.blockingStep || 'Swap request open', since: s.workflow.lastUpdate, derived: true });
    }
    if (s.workflow.status === 'Change Request Pending') {
      // advising students ask to change their draft schedule; normal students ask for a slot change
      raw.push({
        type: s.studentType === 'advising' ? 'advising-change' : 'slot-change',
        doc: { _id: null, student: s.doc._id },
        summary: s.workflow.blockingStep || 'Change request pending',
        since: s.workflow.lastUpdate,
        derived: true
      });
    }
  }

  // ---- names for the advisors and for students that are not in the list -----------------------
  const advisorIds = new Set([...students.map((s) => s.advisorId), ...raw.map((r) => idOf(r.doc.advisor))].filter(Boolean));
  const strangerIds = [...new Set(raw.map((r) => idOf(r.doc.student)).filter((id) => id && !byId.has(id)))];
  const lookup = [...new Set([...advisorIds, ...strangerIds])].filter((id) => HEX24.test(id));
  const others = new Map();
  if (lookup.length) {
    const rows = await User.find({ _id: { $in: lookup } }).select('name fullName email studentId').lean();
    rows.forEach((u) => others.set(String(u._id), u));
  }
  const advisorOf = (id) => {
    if (!id) return null;
    const u = others.get(id);
    return { id, name: u?.fullName || u?.name || null, email: u?.email ?? null };
  };

  const requests = raw.map((r) => {
    const sid = idOf(r.doc.student);
    const s = byId.get(sid);
    const stranger = !s ? others.get(sid) : null;
    const advisorId = idOf(r.doc.advisor) || s?.advisorId || null;
    return {
      key: `${r.type}:${idOf(r.doc._id) ?? sid}`,
      type: r.type,
      typeLabel: TYPE[r.type].label,
      id: idOf(r.doc._id),
      source: r.derived ? 'workflow' : 'record',
      awaitingFrom: TYPE[r.type].awaitingFrom,
      summary: r.summary || null,
      since: r.since,
      student: {
        id: sid,
        name: s?.name ?? stranger?.fullName ?? stranger?.name ?? r.doc.studentInfo?.name ?? null,
        studentId: s?.studentId ?? stranger?.studentId ?? r.doc.studentInfo?.studentId ?? null,
        studentType: s?.studentType ?? null
      },
      advisor: advisorOf(advisorId)
    };
  });
  requests.sort((a, b) => new Date(b.since || 0) - new Date(a.since || 0));

  // ---- the student rows, with their pending requests ------------------------------------------
  const pendingOf = new Map();
  for (const r of requests) {
    if (!pendingOf.has(r.student.id)) pendingOf.set(r.student.id, []);
    pendingOf.get(r.student.id).push({ type: r.type, typeLabel: r.typeLabel, summary: r.summary, awaitingFrom: r.awaitingFrom });
  }
  const rows = students
    .map((s) => ({
      id: s.id,
      name: s.name,
      studentId: s.studentId,
      email: s.email,
      studentType: s.studentType,
      advisor: advisorOf(s.advisorId),
      workflow: s.workflow,
      pending: pendingOf.get(s.id) || []
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  // ---- groups: student type, request type, advisor ----------------------------------------------
  const summarize = (members, theirRequests) => ({
    students: members.length,
    open: members.filter((m) => m.workflow.state === 'open').length,
    completed: members.filter((m) => m.workflow.state === 'completed').length,
    blocked: members.filter((m) => m.workflow.blockingStep).length,
    awaitingRequests: theirRequests.length,
    byStatus: [...counts(members.map((m) => m.workflow.status))]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => statusOrder(a.status) - statusOrder(b.status)),
    // same shape as byStatus (the "status" field holds the stage label) so one chip component renders both
    byStage: STAGES.map((st) => ({ status: st.label, count: members.filter((m) => m.workflow.stage === st.key).length })).filter(
      (st) => st.count
    )
  });
  const typeCounts = (list) =>
    REQUEST_TYPES.map((t) => ({ key: t.key, label: t.label, count: list.filter((r) => r.type === t.key).length })).filter((t) => t.count);

  const groups = {
    studentType: STUDENT_TYPES.map((t) => ({
      key: t.key,
      label: t.label,
      stages: t.stages,
      ...summarize(rows.filter((r) => r.studentType === t.key), requests.filter((r) => r.student.studentType === t.key))
    })),
    requestType: REQUEST_TYPES.map((t) => {
      const list = requests.filter((r) => r.type === t.key);
      return { key: t.key, label: t.label, awaitingFrom: t.awaitingFrom, count: list.length, students: new Set(list.map((r) => r.student.id)).size };
    }),
    advisor: []
  };
  const advisorKeys = [...new Set([...rows.map((r) => r.advisor?.id ?? null), ...requests.map((r) => r.advisor?.id ?? null)])];
  groups.advisor = advisorKeys
    .map((key) => {
      const members = rows.filter((r) => (r.advisor?.id ?? null) === key);
      const theirs = requests.filter((r) => (r.advisor?.id ?? null) === key);
      return { key: key ?? 'none', advisor: advisorOf(key), ...summarize(members, theirs), byRequestType: typeCounts(theirs) };
    })
    .sort((a, b) => (a.advisor ? 0 : 1) - (b.advisor ? 0 : 1) || String(a.advisor?.name).localeCompare(String(b.advisor?.name)));

  const totals = {
    students: rows.length,
    advising: rows.filter((r) => r.studentType === 'advising').length,
    normal: rows.filter((r) => r.studentType === 'normal').length,
    open: rows.filter((r) => r.workflow.state === 'open').length,
    completed: rows.filter((r) => r.workflow.state === 'completed').length,
    blocked: rows.filter((r) => r.workflow.blockingStep).length,
    awaitingRequests: requests.length,
    studentsWithRequests: rows.filter((r) => r.pending.length).length
  };

  return { generatedAt: new Date().toISOString(), totals, statuses: ALL_STATUSES, stages: STAGES, groups, students: rows, requests };
}

// GET /api/coordinator/pending-work
export async function getPendingWork(req, res, next) {
  try {
    res.json(await buildDashboard());
  } catch (err) {
    next(err);
  }
}
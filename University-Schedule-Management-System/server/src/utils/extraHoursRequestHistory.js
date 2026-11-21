import { FINANCE_STATUSES } from '../models/Extrahoursfinancialrecord.js';

const statuses = new Set(FINANCE_STATUSES);
const legacyStatus = {
  'awaiting-choice': 'Awaiting Payment Choice', unpaid: 'Awaiting Payment Choice',
  paid: 'Paid', deferred: 'Deferred to Next Installment', failed: 'Failed',
  cancelled: 'Cancelled', refunded: 'Refunded'
};
const timestamp = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).getTime() : 0;
const person = (users, id, snapshot = {}) => ({
  name: users.get(String(id))?.fullName || users.get(String(id))?.name || snapshot.name || null,
  studentId: users.get(String(id))?.studentId || snapshot.studentId || null
});

export function buildExtraHoursRequestHistory(request, records, users = new Map()) {
  const decision = request.decision || 'pending';
  const approved = decision === 'approved' || (decision === 'cancelled' && Boolean(request.decidedAt));
  const items = request.cost?.items?.length ? request.cost.items : request.courses || [];
  const events = [{
    kind: 'submission', status: 'Submitted', at: request.submittedAt || request.createdAt || null,
    actor: person(users, request.advisor, request.advisorInfo).name, note: request.reason || null, courses: []
  }];
  const coordinator = person(users, request.decidedBy);
  if (['approved', 'rejected', 'cancelled'].includes(decision)) {
    events.push({ kind: 'decision', status: decision === 'rejected' ? 'Rejected' : 'Approved',
      at: request.decidedAt || null, actor: coordinator.name, note: request.decisionNote || null, courses: [] });
  } else if (decision === 'withdrawn') {
    events.push({ kind: 'withdrawal', status: 'Withdrawn', at: request.updatedAt || null,
      actor: person(users, request.advisor, request.advisorInfo).name, note: null, courses: [] });
  }
  if (decision === 'cancelled') events.push({ kind: 'cancellation', status: 'Cancelled', at: request.cancelledAt || request.updatedAt || null,
    actor: person(users, request.cancelledBy).name, note: request.cancellationReason || null, courses: [] });
  if (approved) events.push({ kind: 'settlement', status: 'Awaiting Payment Choice', at: request.decidedAt || null,
    actor: null, note: 'The Coordinator approved this request for payment selection.', courses: [] });

  for (const entry of request.settlementHistory || []) {
    if (!statuses.has(entry.status)) continue;
    events.push({ kind: 'settlement', status: entry.status, at: entry.at || null, actor: null,
      note: entry.note || null, courses: entry.courseCode ? [entry.courseCode] : [], courseIndex: entry.courseIndex,
      settlementOption: entry.settlementOption || null });
  }
  const financialRecords = records.map(record => {
    const courses = (record.courses || []).map(course => course.courseCode);
    const history = (record.statusHistory || []).filter(entry => statuses.has(entry.status));
    for (const entry of history) events.push({
      kind: 'settlement', status: entry.status, at: entry.at || null, actor: null,
      note: entry.note || null, courses, recordId: String(record._id),
      settlementOption: record.settlementOption || null
    });
    // Older records may contain just their current status, without a timeline.
    if (statuses.has(record.status) && history.at(-1)?.status !== record.status) events.push({
      kind: 'settlement', status: record.status, at: record.reversal?.performedAt || record.date || null,
      actor: null, note: null, courses, recordId: String(record._id), settlementOption: record.settlementOption || null
    });
    return {
      id: String(record._id), courseIndex: record.courseIndex ?? null, courses,
      amount: record.amountPiasters / 100, currency: 'EGP', status: record.status,
      settlementOption: record.settlementOption || null,
      reference: record.transactionReference || record.deferredChargeReference || null,
      date: record.date || null,
      statusAt: [...history].reverse().find(entry => entry.status === record.status)?.at || record.reversal?.performedAt || record.date || null
    };
  });

  const courses = items.map((item, index) => {
    const states = [];
    for (const record of financialRecords) {
      if ((record.courseIndex === index || record.courseIndex === null && record.courses.includes(item.code)) && statuses.has(record.status)) {
        states.push({ status: record.status, at: record.statusAt,
          final: ['Paid', 'Deferred to Next Installment', 'Cancelled', 'Refunded'].includes(record.status) });
      }
    }
    for (const entry of request.settlementHistory || []) {
      if (entry.courseIndex === index && statuses.has(entry.status)) states.push({ status: entry.status, at: entry.at });
    }
    states.sort((a, b) => timestamp(a.at) - timestamp(b.at));
    const current = states.filter(state => state.final).at(-1) || states.at(-1);
    return { code: item.code, hours: item.hours, status: current?.status ||
      (approved ? legacyStatus[request.settlementStatus] || 'Awaiting Payment Choice' : null) };
  });
  const currentStatuses = [...new Set([
    ...courses.map(course => course.status),
    ...(!courses.length ? financialRecords.map(record => record.status) : [])
  ].filter(status => statuses.has(status)))];
  if (!currentStatuses.length && approved) currentStatuses.push(legacyStatus[request.settlementStatus] || 'Awaiting Payment Choice');
  events.sort((a, b) => timestamp(a.at) - timestamp(b.at));
  return {
    id: String(request._id), term: request.term || null,
    student: person(users, request.student, request.studentInfo), advisor: person(users, request.advisor, request.advisorInfo),
    decision: { status: decision, at: request.decidedAt || null,
      coordinator: ['approved', 'rejected', 'cancelled'].includes(decision) ? coordinator.name : null,
      note: ['approved', 'rejected', 'cancelled'].includes(decision) ? request.decisionNote || null : null },
    submittedAt: request.submittedAt || request.createdAt || null,
    amount: request.cost?.total ?? null, currency: request.cost?.currency || 'EGP',
    currentStatuses, courses, financialRecords, history: events
  };
}

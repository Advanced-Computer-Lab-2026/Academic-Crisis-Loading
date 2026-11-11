// Turns a real extra-hours request (collection `extrahoursrequests`) into an extra-hours financial record.
// Pure functions with no database access, so they are easy to test.

const STATUS_MAP = {
  'awaiting-choice': 'Awaiting Payment Choice',
  paid: 'Paid',
  deferred: 'Deferred to Next Installment',
  pending: 'Deferred to Next Installment',
  failed: 'Failed',
  cancelled: 'Cancelled',
  canceled: 'Cancelled',
  refunded: 'Refunded'
};

const OPTION_MAP = {
  wallet: { settlementOption: 'pay-now', paymentMethod: 'wallet' },
  gateway: { settlementOption: 'pay-now', paymentMethod: 'gateway' },
  card: { settlementOption: 'pay-now', paymentMethod: 'gateway' },
  online: { settlementOption: 'pay-now', paymentMethod: 'gateway' },
  'payment-gateway': { settlementOption: 'pay-now', paymentMethod: 'gateway' },
  'next-installment': { settlementOption: 'next-installment', paymentMethod: null },
  installment: { settlementOption: 'next-installment', paymentMethod: null },
  deferred: { settlementOption: 'next-installment', paymentMethod: null }
};

const tail = (id) => String(id).slice(-12);

// Returns { record } or { skip: 'why' }.  paymentRef = the real payment reference if one is known.
export function mapRequestToRecord(request, { paymentRef = null } = {}) {
  const id = String(request._id);
  if (request.decision !== 'approved') return { skip: `decision is "${request.decision}", only approved requests are charged` };

  const settlementStatus = String(request.settlementStatus || '').toLowerCase();
  if (settlementStatus === 'not-applicable') return { skip: 'settlementStatus is not-applicable' };
  let status = STATUS_MAP[settlementStatus];
  if (!status) return { skip: `unknown settlementStatus "${request.settlementStatus}"` };

  const rawOption = request.settlementOption ? String(request.settlementOption).toLowerCase() : null;
  const mapped = rawOption ? OPTION_MAP[rawOption] : null;
  if (rawOption && !mapped) return { skip: `unknown settlementOption "${request.settlementOption}"` };

  const total = Number(request.cost?.total);
  if (!(total > 0)) return { skip: 'the request has no cost total' };
  const studentId = request.studentInfo?.studentId;
  if (!studentId || !request.student) return { skip: 'the request has no student' };

  let settlementOption = mapped?.settlementOption || null;
  let paymentMethod = mapped?.paymentMethod || null;
  let deferredChargePaidAt = null;

  if (settlementOption === 'next-installment' && status === 'Paid') {
    status = 'Deferred to Next Installment'; // the deferred charge was collected with the installment
    deferredChargePaidAt = request.updatedAt || null;
  }
  if (status === 'Paid' && !settlementOption) settlementOption = 'pay-now';
  if (status === 'Awaiting Payment Choice') { settlementOption = null; paymentMethod = null; }

  const needsPayment = settlementOption === 'pay-now' && ['Paid', 'Refunded', 'Failed'].includes(status);
  if (status === 'Paid' && settlementOption === 'pay-now' && !paymentRef) {
    return { skip: 'the request is marked paid but has no confirmed payment reference' };
  }
  const needsDeferred = settlementOption === 'next-installment' && status !== 'Awaiting Payment Choice';
  const date = status === 'Awaiting Payment Choice'
    ? request.decidedAt || request.createdAt
    : request.updatedAt || request.decidedAt;

  const history = [{ status: 'Awaiting Payment Choice', at: request.decidedAt || request.createdAt, note: request.decisionNote || 'Approved' }];
  if (status !== 'Awaiting Payment Choice') history.push({ status, at: date, note: null });

  return {
    record: {
      student: request.student,
      studentId,
      studentName: request.studentInfo?.name || null,
      requestId: id,
      amountPiasters: Math.round(total * 100),
      settlementOption,
      paymentMethod,
      transactionReference: needsPayment ? paymentRef : null,
      deferredChargeReference: needsDeferred ? `DEF-${tail(id)}` : null,
      date,
      status,
      requestCancelledAt: request.cancelledAt || (settlementStatus.startsWith('cancel') ? date : null),
      deferredChargePaidAt,
      courses: (request.cost.items || []).map((i) => ({
        courseCode: i.code,
        hours: i.hours,
        hourType: i.kind === 'repeated' ? 'repeated' : 'new',
        pricePerHourPiasters: Math.round(Number(i.ratePerHour) * 100)
      })),
      statusHistory: history
    }
  };
}

// A request that a student withdrew or staff cancelled AFTER it was approved becomes eligible for a refund.
const CANCEL_DECISIONS = ['cancelled', 'canceled', 'withdrawn'];

// Decides what to create / update / flag / skip. existing = Map(requestId -> existing financial record).
export function planSync(requests, existing, paymentRefFor = () => null) {
  const plan = { creates: [], updates: [], flags: [], skipped: [] };
  for (const request of requests) {
    const requestId = String(request._id);
    const current = existing.get(requestId);

    if (CANCEL_DECISIONS.includes(String(request.decision || '').toLowerCase()) && current && !current.reversal) {
      if (!current.requestCancelledAt) {
        plan.flags.push({ _id: current._id, requestId, requestCancelledAt: request.cancelledAt || request.updatedAt || new Date() });
      }
      continue; // the record stays as it is until staff refund / cancel the charge (requirement 102)
    }
    if (current?.reversal) {
      plan.skipped.push({ requestId, reason: 'already refunded/cancelled by staff, left untouched' });
      continue;
    }

    const { record, skip } = mapRequestToRecord(request, { paymentRef: paymentRefFor(request) });
    if (skip) { plan.skipped.push({ requestId, reason: skip }); continue; }
    if (!current) plan.creates.push(record);
    else plan.updates.push({ _id: current._id, record });
  }
  return plan;
}
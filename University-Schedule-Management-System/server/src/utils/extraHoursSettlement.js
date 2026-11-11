export function confirmedSettlementStatus(record) {
  if (
    record.status === 'Deferred to Next Installment' &&
    record.settlementOption === 'next-installment' &&
    record.deferredChargeReference
  ) {
    return 'deferred';
  }
  if (
    record.status === 'Paid' &&
    record.settlementOption === 'pay-now' &&
    ['wallet', 'gateway'].includes(record.paymentMethod) &&
    record.transactionReference &&
    record.transactionReference !== `PAY-${String(record.requestId).slice(-12)}`
  ) {
    return 'paid';
  }
  if (
    record.status === 'Paid' &&
    record.settlementOption === 'next-installment' &&
    record.deferredChargeReference &&
    record.deferredChargePaidAt
  ) {
    return 'paid';
  }
  return null;
}

export function settledCourseIndexes(request, records) {
  const items = request.cost?.items || [];
  const settled = new Set();
  for (const record of records) {
    if (!confirmedSettlementStatus(record)) continue;
    if (Number.isSafeInteger(record.courseIndex)) {
      if (record.courseIndex >= 0 && record.courseIndex < items.length) settled.add(record.courseIndex);
      continue;
    }
    for (const course of record.courses || []) {
      items.forEach((item, index) => {
        if (item.code === course.courseCode) settled.add(index);
      });
    }
  }
  return settled;
}

export function allExtraHoursCoursesSettled(request, records) {
  const courseCount = request.cost?.items?.length || 0;
  return courseCount > 0 && settledCourseIndexes(request, records).size === courseCount;
}

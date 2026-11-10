// Test scenarios for the cases the real extra-hours requests do not cover yet
// (deferred charges, gateway payments, failures, cancellations, refunds).
// They use REAL students; every record is labelled with the requestId prefix TEST-EHR- so it is easy to remove.

export const SCENARIO_PREFIX = 'TEST-EHR-';

const line = (courseCode, hours, hourType) => ({ courseCode, hours, hourType, pricePerHourPiasters: hourType === 'repeated' ? 100000 : 80000 });
const total = (courses) => courses.reduce((sum, c) => sum + c.hours * c.pricePerHourPiasters, 0);
const staff = { performedByName: 'Dr. Sara Nabil Farouk', performedByEmail: 'sara.nabil@guc.edu.eg', performedByRole: 'coordinator' };

// What each scenario is for (shown in the dry run and used by the tests).
export const SCENARIOS = [
  { n: 1, studentId: '49-80344', note: 'Paid by gateway, request cancelled -> REFUND works (Bassel\'s wallet starts at 0)', status: 'Paid', option: 'pay-now', method: 'gateway', cancelled: true, courses: [line('MATH 203', 3, 'repeated')], days: 6 },
  { n: 2, studentId: '55-31234', note: 'Unpaid deferred charge, request cancelled -> CANCEL DEFERRED CHARGE works', status: 'Deferred to Next Installment', option: 'next-installment', cancelled: true, courses: [line('CSEN 301', 3, 'repeated')], days: 9 },
  { n: 3, studentId: '55-41872', note: 'Deferred charge, request NOT cancelled -> refused', status: 'Deferred to Next Installment', option: 'next-installment', cancelled: false, courses: [line('DMET 401', 4, 'new')], days: 12 },
  { n: 4, studentId: '58-91265', note: 'Deferred charge already collected with the installment -> refused', status: 'Deferred to Next Installment', option: 'next-installment', cancelled: true, collected: true, courses: [line('CSEN 403', 3, 'repeated')], days: 15 },
  { n: 5, studentId: '55-41872', note: 'Failed gateway payment', status: 'Failed', option: 'pay-now', method: 'gateway', cancelled: false, courses: [line('CSEN 603', 4, 'new')], days: 3 },
  { n: 6, studentId: '55-31234', note: 'Already cancelled by staff (shows reversal history)', status: 'Cancelled', option: 'next-installment', cancelled: true, reversal: 'cancel', courses: [line('MATH 301', 3, 'new')], days: 20 },
  { n: 7, studentId: '49-80344', note: 'Already refunded by staff (shows reversal history)', status: 'Refunded', option: 'pay-now', method: 'wallet', cancelled: true, reversal: 'refund', courses: [line('HUMA 201', 2, 'repeated')], days: 25 }
];

// students: Map(studentId -> user document). Returns { records, missing }.
export function buildScenarioRecords(students, run, now = Date.now()) {
  const records = [];
  const missing = [];
  for (const sc of SCENARIOS) {
    const user = students.get(sc.studentId);
    if (!user) { missing.push(sc); continue; }
    const code = String(sc.n).padStart(3, '0');
    const at = new Date(now - sc.days * 86400000);
    const requestId = `${SCENARIO_PREFIX}${code}`;
    const amountPiasters = total(sc.courses);
    const hasPayment = sc.option === 'pay-now' && ['Paid', 'Refunded', 'Failed'].includes(sc.status);
    records.push({
      student: user._id,
      studentId: sc.studentId,
      studentName: user.fullName || user.name,
      requestId,
      amountPiasters,
      settlementOption: sc.option,
      paymentMethod: sc.method || null,
      transactionReference: hasPayment ? `TXN-TEST-${code}-${run}` : null,
      deferredChargeReference: sc.option === 'next-installment' ? `DEF-TEST-${code}-${run}` : null,
      date: at,
      status: sc.status,
      requestCancelledAt: sc.cancelled ? new Date(at.getTime() - 86400000) : null,
      deferredChargePaidAt: sc.collected ? new Date(at.getTime() + 86400000) : null,
      reversal: sc.reversal
        ? { type: sc.reversal, reason: '[test] Request cancelled by the student', ...staff, performedAt: at, amountPiasters,
            walletTransactionRef: sc.reversal === 'refund' ? `TXN-TEST-${code}-${run}` : null,
            revokedCourses: sc.courses.map((c) => c.courseCode), scheduleEntriesRemoved: 0, completed: true }
        : null,
      courses: sc.courses,
      statusHistory: [
        { status: 'Awaiting Payment Choice', at: new Date(at.getTime() - 2 * 86400000), note: 'Approved by Coordinator' },
        { status: sc.status, at, note: sc.reversal ? '[test] reversed by staff' : null }
      ]
    });
  }
  return { records, missing };
}
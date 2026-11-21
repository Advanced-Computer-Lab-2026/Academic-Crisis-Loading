// Pure rules for requirement 102 (no database access, so they are easy to test).
export const REVERSAL_STATUS = { refund: 'Refunded', cancel: 'Cancelled' };

export function reversalEligibility(record) {
  if (record.reversal) {
    return { eligible: false, action: null, reason: 'This charge has already been reversed.' };
  }
  let action = null;
  if (record.status === 'Paid') action = 'refund';
  else if (record.status === 'Deferred to Next Installment') action = 'cancel';
  else {
    return { eligible: false, action: null, reason: `A record with status "${record.status}" cannot be refunded or cancelled.` };
  }
  if (action === 'refund' && !record.transactionReference) {
    return { eligible: false, action, reason: 'The paid charge has no payment reference and needs reconciliation.' };
  }
  if (!record.requestCancelledAt) {
    return { eligible: false, action, reason: 'The related extra-hours request has not been cancelled.' };
  }
  if (action === 'cancel' && record.deferredChargePaidAt) {
    return { eligible: false, action, reason: 'This deferred charge has already been paid with the installment.' };
  }
  return { eligible: true, action, reason: null };
}

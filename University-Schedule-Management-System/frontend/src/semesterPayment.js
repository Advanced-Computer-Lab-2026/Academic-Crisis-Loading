import { useEffect, useRef } from 'react';

// Payment of the extra hours of one semester, shared by the pages and windows of Finance and Academic records.
export const money = (value, currency = 'EGP') => new Intl.NumberFormat('en-EG', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(value) || 0);
export const termLabel = term => [term?.season || 'Academic term', term?.academicYear].filter(Boolean).join(' ');
export const settled = course => ['paid', 'deferred'].includes(course.settlement?.status);

export const semesterKey = request => request.term?.season && request.term?.academicYear ? request.term.academicYear + ':' + request.term.season : request.id;

export function semestersFor(requests) {
  const groups = new Map();
  for (const request of requests) {
    const key = semesterKey(request);
    if (!groups.has(key)) groups.set(key, { key, requestId: request.id, term: request.term, currency: request.currency || 'EGP', courses: [], responses: [], approvedAt: request.approvedAt });
    const group = groups.get(key);
    request.courses.forEach((course, courseIndex) => group.courses.push({ ...course, requestId: request.id, courseIndex }));
    if (request.response) group.responses.push(request.response);
  }
  return [...groups.values()].map(group => {
    const totalPiasters = group.courses.reduce((sum, course) => sum + Math.round(course.subtotal * 100), 0);
    const duePiasters = group.courses.filter(course => !settled(course)).reduce((sum, course) => sum + Math.round(course.subtotal * 100), 0);
    const paid = group.courses.some(course => course.settlement?.status === 'paid');
    const deferred = group.courses.some(course => course.settlement?.status === 'deferred');
    return { ...group, totalCost: totalPiasters / 100, duePiasters,
      status: duePiasters ? (paid || deferred ? 'Partially settled' : 'Awaiting payment') : paid && deferred ? 'Paid / Added to next installment' : paid ? 'Paid' : 'Added to next installment' };
  });
}

const rootOf = base => base.replace(/\/$/, '') + '/api/extra-hours-requests';
const headersOf = token => ({ ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' });

// method: 'wallet', 'card' or 'defer'. Resolves to { checkoutUrl } or (inPage) { checkout } for a card, otherwise to { message }.
export async function settleSemester({ base, token, payment, method, inPage = false }) {
  const endpoint = { wallet: 'pay-wallet', card: 'stripe-checkout', defer: 'next-installment' }[method];
  const response = await fetch(rootOf(base) + '/' + encodeURIComponent(payment.requestId) + '/' + endpoint,
    { method: 'POST', headers: headersOf(token), body: JSON.stringify({ expectedAmountPiasters: payment.duePiasters, ...(inPage && method === 'card' ? { inPage: true } : {}) }) });
  const body = await response.json();
  if (!response.ok) throw Error(body.message || 'The semester payment could not be completed.');
  if (body.checkoutUrl) return { checkoutUrl: body.checkoutUrl };
  if (body.clientSecret) return { checkout: body };
  return { message: body.message || (body.settlement?.status === 'deferred' ? 'The semester balance was added to your next installment.' : 'The semester payment was completed.') };
}

// Closes a card checkout: action 'stripe-confirm' checks that it was paid, 'stripe-cancel' ends it without a payment.
export async function closeCardCheckout({ base, token, paymentId, action, sessionId }) {
  const response = await fetch(rootOf(base) + '/semester-payments/' + encodeURIComponent(paymentId) + '/' + action, { method: 'POST', headers: headersOf(token), body: JSON.stringify({ sessionId }) });
  const body = await response.json();
  if (!response.ok) throw Error(body.message || 'Could not verify the card payment.');
  return Boolean(body.paid || body.settlement?.status === 'paid');
}

// Confirms (or cancels) the card checkout the student has just come back from.
// onPaid (optional) takes over the message of a confirmed payment.
export function usePaymentReturn({ base, token, notify, onDone, onPaid }) {
  const handled = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = paid => { if (paid && onPaid) onPaid('Your semester payment was confirmed.'); else onDone(); };
  const leaveRef = useRef(false);
  leaveRef.current = Boolean(onPaid);
  useEffect(() => {
    if (handled.current) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('extraHoursPayment');
    if (!result) return;
    handled.current = true;
    const paymentId = params.get('semesterPaymentId');
    const requestId = params.get('requestId'), courseIndex = params.get('courseIndex');
    const sessionId = params.get('session_id');
    const endpoint = result === 'success' && sessionId ? 'stripe-confirm' : result === 'cancelled' ? 'stripe-cancel' : null;
    const target = paymentId ? '/semester-payments/' + encodeURIComponent(paymentId) : requestId && /^\d+$/.test(courseIndex || '') ? '/' + encodeURIComponent(requestId) + '/courses/' + courseIndex : null;
    (async () => {
      try {
        if (!endpoint || !target) throw Error('The payment return link is incomplete. Refresh to check its status before retrying.');
        const response = await fetch(rootOf(base) + target + '/' + endpoint, { method: 'POST', headers: headersOf(token), body: JSON.stringify({ sessionId }) });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not verify the card payment.');
        const paid = Boolean(body.paid || body.settlement?.status === 'paid');
        if (!paid || !leaveRef.current) notify('success', paid ? 'Your semester payment was confirmed.' : 'Card checkout was cancelled. No payment was taken.');
        doneRef.current(paid);
        ['extraHoursPayment', 'semesterPaymentId', 'requestId', 'courseIndex', 'session_id'].forEach(key => params.delete(key));
        const query = params.toString();
        window.history.replaceState(null, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
      } catch (error) { notify('error', error.message + ' Refresh this page to retry verification.'); handled.current = false; }
    })();
  }, [base, token, notify]);
}

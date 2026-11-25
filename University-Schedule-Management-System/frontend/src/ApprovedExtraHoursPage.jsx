import { Loading, useEnhanced } from './Enhanced.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './ApprovedExtraHoursPage.css';
import ExtraHoursReceiptDialog from './ExtraHoursReceiptDialog.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';

const money = (value, currency = 'EGP') => new Intl.NumberFormat('en-EG', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(value) || 0);
const date = value => value && Number.isFinite(new Date(value).getTime()) ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium' }).format(new Date(value)) : '—';
const termLabel = term => [term?.season || 'Academic term', term?.academicYear].filter(Boolean).join(' ');
const settled = course => ['paid', 'deferred'].includes(course.settlement?.status);

function semestersFor(requests) {
  const groups = new Map();
  for (const request of requests) {
    const key = request.term?.season && request.term?.academicYear ? request.term.academicYear + ':' + request.term.season : request.id;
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

function PaymentWindow({ title, children, onClose, busy = false, confirmation = false }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const dialog = dialogRef.current;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    dialog.querySelector(confirmation ? '[data-cancel]' : 'button')?.focus();
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  return createPortal(<dialog ref={dialogRef} className={'approved-extra-hours-payment-modal semester-payment-dialog' + (confirmation ? ' semester-payment-confirmation' : '')}
    aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <button type="button" className="modal-close" aria-label={confirmation ? 'Close confirmation' : 'Close payment options'} disabled={busy} onClick={onClose}>&times;</button>
    <h2>{title}</h2>{children}
  </dialog>, document.body);
}

export default function ApprovedExtraHoursPage({ base, token }) {
  const enhanced = useEnhanced();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [payment, setPayment] = useState(null);
  const [methodChoice, setMethodChoice] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [settling, setSettling] = useState(false);
  const [toast, setToast] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const handledReturn = useRef(false);
  const toastId = useRef(0);
  const submitting = useRef(false);
  const root = base.replace(/\/$/, '') + '/api/extra-hours-requests';
  const notify = useCallback((kind, message) => setToast({ kind, message, id: ++toastId.current }), []);
  const headers = useCallback(() => ({ ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }), [token]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError(false);
    (async () => {
      try {
        const response = await fetch(root + '/me', { headers: headers(), signal: controller.signal, cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load approved extra-hours requests.');
        if (!controller.signal.aborted) setRequests(body.requests || []);
      } catch (error) {
        if (!controller.signal.aborted) { setLoadError(true); notify('error', error.message || 'Could not load approved extra-hours requests.'); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [root, headers, reload, notify]);

  useEffect(() => {
    if (handledReturn.current) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('extraHoursPayment');
    if (!result) return;
    handledReturn.current = true;
    const paymentId = params.get('semesterPaymentId');
    const requestId = params.get('requestId'), courseIndex = params.get('courseIndex');
    const sessionId = params.get('session_id');
    const endpoint = result === 'success' && sessionId ? 'stripe-confirm' : result === 'cancelled' ? 'stripe-cancel' : null;
    const target = paymentId ? '/semester-payments/' + encodeURIComponent(paymentId) : requestId && /^\d+$/.test(courseIndex || '') ? '/' + encodeURIComponent(requestId) + '/courses/' + courseIndex : null;
    (async () => {
      try {
        if (!endpoint || !target) throw Error('The payment return link is incomplete. Refresh to check its status before retrying.');
        const response = await fetch(root + target + '/' + endpoint, { method: 'POST', headers: headers(), body: JSON.stringify({ sessionId }) });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not verify the card payment.');
        notify('success', body.paid || body.settlement?.status === 'paid' ? 'Your semester payment was confirmed.' : 'Card checkout was cancelled. No payment was taken.');
        setReload(value => value + 1);
        ['extraHoursPayment', 'semesterPaymentId', 'requestId', 'courseIndex', 'session_id'].forEach(key => params.delete(key));
        const query = params.toString();
        window.history.replaceState(null, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
      } catch (error) { notify('error', error.message + ' Refresh this page to retry verification.'); handledReturn.current = false; }
    })();
  }, [root, headers, notify]);

  async function settle(method) {
    if (!payment || submitting.current) return;
    submitting.current = true; setSettling(true);
    try {
      const endpoint = { wallet: 'pay-wallet', card: 'stripe-checkout', defer: 'next-installment' }[method];
      const response = await fetch(root + '/' + encodeURIComponent(payment.requestId) + '/' + endpoint,
        { method: 'POST', headers: headers(), body: JSON.stringify({ expectedAmountPiasters: payment.duePiasters }) });
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'The semester payment could not be completed.');
      if (body.checkoutUrl) {
        notify('success', 'Opening card checkout for the semester balance.');
        window.location.assign(body.checkoutUrl);
        return;
      }
      setPayment(null); setMethodChoice(false); setReload(value => value + 1);
      notify('success', body.message || (body.settlement?.status === 'deferred' ? 'The semester balance was added to your next installment.' : 'The semester payment was completed.'));
    } catch (error) { notify('error', error.message || 'The semester payment could not be completed.'); }
    finally { submitting.current = false; setSettling(false); }
  }

  function confirm(method) {
    setToast(null);
    const description = money(payment.duePiasters / 100, payment.currency) + ' for ' + termLabel(payment.term);
    setConfirmation({ method, message: method === 'wallet' ? 'Pay ' + description + ' from your wallet?'
      : method === 'card' ? 'Continue to card checkout to pay ' + description + '?'
      : 'Add ' + description + ' to your next installment?' });
  }
  const feedback = toast && (toast.kind === 'error'
    ? <ErrorToast key={toast.id} message={toast.message} onDismiss={() => setToast(null)} />
    : <LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss payment notification" onDismiss={() => setToast(null)} />);

  return <section className="approved-extra-hours-page">
    {!enhanced && <div className="feature-view-head"><div><div className="breadcrumb">University services › Extra hours</div><h1>Extra hours</h1></div></div>}
    {loading ? <Loading label="Loading approved extra-hours requests…"><div className="wallet-loading" role="status"><span className="transcript-spinner" />Loading approved extra-hours requests…</div></Loading>
      : loadError ? <button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button>
      : !requests.length ? <div className="approved-extra-hours-empty"><span>EGP</span><b>No approved extra-hours requests yet</b><p>Approved charges appear here, grouped by semester.</p></div>
      : <div className="approved-extra-hours-list">{semestersFor(requests).map(semester => <article className="approved-extra-hours-card" key={semester.key}>
        <header className="approved-extra-hours-header" dir="ltr"><div><span className="approved-extra-hours-eyebrow">COORDINATOR APPROVED</span>
          <h2>{termLabel(semester.term)}</h2><p>Approved {date(semester.approvedAt)}</p></div><span className="approved-extra-hours-badge">Approved</span></header>
        <div className="approved-extra-hours-table-wrap"><table className="approved-extra-hours-table">
          <thead><tr><th>Course</th><th>Course type</th><th>Credit hours</th><th>Price per hour</th><th>Subtotal</th><th>Receipt</th></tr></thead>
          <tbody>{semester.courses.map(course => <tr key={course.requestId + '-' + course.courseIndex}>
            <td><b>{course.code || 'Course'}</b>{course.name && <small>{course.name}</small>}</td>
            <td>{course.kind === 'repeated' ? 'Repeated course' : 'New course'}</td><td>{course.hours}</td>
            <td>{money(course.pricePerHour, semester.currency)} / hour</td><td><b>{money(course.subtotal, semester.currency)}</b></td>
            <td>{settled(course) ? <button type="button" className="approved-extra-hours-pay-link" onClick={() => setReceipt(course.settlement?.semesterPaymentId
              ? { semesterPaymentId: course.settlement.semesterPaymentId }
              : { requestId: course.requestId, courseIndex: course.courseIndex })}>View receipt</button> : <span className="approved-extra-hours-awaiting">—</span>}</td>
          </tr>)}</tbody>
        </table></div>
        <footer className="semester-payment-total"><div><span>Total cost</span><b>{money(semester.totalCost, semester.currency)}</b>
          {semester.duePiasters > 0 && semester.duePiasters !== Math.round(semester.totalCost * 100) && <small>Remaining balance: {money(semester.duePiasters / 100, semester.currency)}</small>}</div>
          <div className="semester-payment-total-actions"><span className={'approved-extra-hours-settlement-badge' + (semester.duePiasters ? ' is-awaiting' : '')}>{semester.status}</span>
            {semester.duePiasters > 0 && <button type="button" className="action-submit" aria-label={'Pay for ' + termLabel(semester.term)} onClick={() => { setToast(null); setMethodChoice(false); setPayment(semester); }}>Pay</button>}
          </div>
        </footer>
        {[...new Set(semester.responses)].map(response => <div className="approved-extra-hours-response" key={response}><b>Coordinator response</b><p>{response}</p></div>)}
      </article>)}</div>}
    {receipt && <ExtraHoursReceiptDialog base={base} token={token} selection={receipt} onClose={() => setReceipt(null)} />}
    {payment && <PaymentWindow title={methodChoice ? 'Choose payment method' : 'Choose how to pay'} busy={settling} onClose={() => { setPayment(null); setMethodChoice(false); }}>
      <p className="semester-payment-description">{termLabel(payment.term)} · {payment.courses.length} {payment.courses.length === 1 ? 'course' : 'courses'}</p>
      <div className="semester-payment-amount"><span>Semester balance</span><b>{money(payment.duePiasters / 100, payment.currency)}</b></div>
      <p className="semester-payment-hint">This covers all unpaid approved extra-hours charges for this semester.</p>
      <div className="approved-extra-hours-payment-actions">{methodChoice ? <>
        <button type="button" className="action-submit" disabled={settling} onClick={() => confirm('wallet')}>{settling ? 'Processing…' : 'Pay from wallet'}</button>
        <button type="button" className="secondary-button" disabled={settling} onClick={() => confirm('card')}>Pay By Card</button>
      </> : <><button type="button" className="action-submit" disabled={settling} onClick={() => setMethodChoice(true)}>Pay now</button>
        <button type="button" className="secondary-button" disabled={settling} onClick={() => confirm('defer')}>Add to next installment</button></>}</div>
      {!confirmation && feedback}
    </PaymentWindow>}
    {confirmation && <PaymentWindow title="Confirm payment choice" confirmation busy={settling} onClose={() => setConfirmation(null)}>
      <p className="semester-payment-description">{confirmation.message}</p><div className="approved-extra-hours-payment-actions">
        <button type="button" className="secondary-button" data-cancel onClick={() => setConfirmation(null)}>No</button>
        <button type="button" className="action-submit" onClick={() => { const method = confirmation.method; setConfirmation(null); settle(method); }}>Yes</button>
      </div></PaymentWindow>}
    {!payment && feedback}
  </section>;
}

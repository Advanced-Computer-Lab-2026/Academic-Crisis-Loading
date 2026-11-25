import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';
import { closeCardCheckout, money, settled, termLabel } from './semesterPayment.js';
import './payment-link.css';

// The payment is created with its number, so the number also tells when that was.
const linkDate = id => /^[a-f\d]{24}$/i.test(id) ? new Date(parseInt(id.slice(0, 8), 16) * 1000) : new Date();
const dayOf = value => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Cairo' }).format(value);

/* The order of a card payment, shown before the card page opens. */
export default function PaymentLinkPage({ base, token, user, payment, checkout, onPay, onPaid, onCancelled }) {
  const pageRef = useRef(null);
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const root = document.getElementById('root');
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = 'hidden';
    pageRef.current?.focus({ preventScroll: true });
    return () => { if (root) root.inert = false; document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  async function cancel() {
    setAsking(false);
    setBusy('cancel');
    try {
      if (await closeCardCheckout({ base, token, paymentId: checkout.semesterPaymentId, action: 'stripe-cancel' })) onPaid('Your semester payment was confirmed.');
      else onCancelled('Card checkout was cancelled. No payment was taken.');
    } catch (problem) {
      setError(problem.message);
      setBusy('');
    }
  }

  const courses = payment.courses.filter(course => !settled(course));
  const price = value => money(value, payment.currency);
  const total = price(payment.duePiasters / 100);
  return createPortal(<div ref={pageRef} className="pl" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
    <article className="pl-sheet">
      <div className="pl-top"><span aria-hidden="true">US</span><b>University Schedule</b><button type="button" aria-label="Cancel card payment" disabled={Boolean(busy)} onClick={() => setAsking(true)}><Icon name="close" size={20}/></button></div>
      <div className="pl-body">
        <h1 id={titleId}>Thank you for your order from University Schedule</h1>
        <div className="pl-hello">
          <p>Hello {user?.fullName || user?.name || 'Student'},<br/>Your payment link number is <b>{checkout.semesterPaymentId}</b></p>
          <p>You can now make the payment by clicking on the link below.</p>
        </div>
        <h2>Payment link</h2>
        <dl className="pl-facts">
          <div><dt>Payment link number</dt><dd>{checkout.semesterPaymentId}</dd></div>
          <div><dt>Payment link date</dt><dd>{dayOf(linkDate(checkout.semesterPaymentId))}</dd></div>
        </dl>
        <table className="pl-items">
          <thead><tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Total</th></tr></thead>
          <tbody>{courses.map(course => <tr key={course.requestId + ':' + course.courseIndex}>
            <td><b>{course.code || 'Course'}</b><small>{[course.name !== course.code && course.name, course.kind === 'repeated' ? 'Repeated course' : 'New course', termLabel(payment.term)].filter(Boolean).join(' · ')}</small></td>
            <td>{course.hours} {course.hours === 1 ? 'hour' : 'hours'}</td><td>{price(course.subtotal)}</td>
          </tr>)}</tbody>
        </table>
        <dl className="pl-total">
          <div><dt>Subtotal</dt><dd>{price(courses.reduce((sum, course) => sum + Math.round(course.subtotal * 100), 0) / 100)}</dd></div>
          <div><dt>Total</dt><dd>{total}</dd></div>
        </dl>
        <button type="button" className="pl-pay" disabled={Boolean(busy)} onClick={() => { setBusy('pay'); onPay(); }}>{busy === 'pay' ? 'Opening…' : 'Pay now'}</button>
      </div>
    </article>
    {asking && <AccountStatusConfirmation dismissLabel="Close confirmation" message="Are you sure you want to cancel this card payment?" onCancel={() => setAsking(false)} onConfirm={cancel}/>}
    {error && <ErrorDialog message={error} onClose={() => setError('')}/>}
  </div>, document.body);
}

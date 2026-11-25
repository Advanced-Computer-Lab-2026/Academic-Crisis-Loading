import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon, SeasonTile } from './CourseHubParts.jsx';
import { closeCardCheckout, money, settled, termLabel } from './semesterPayment.js';
import { cardAppearance, loadStripe } from './cardFields.js';
import './card-checkout.css';

const FAILED = 'The card fields could not be loaded.';

/* The card payment of one semester, in the look of the system. Only the card fields come from Stripe, so no card number reaches our pages.
   It is not a modal window: the bank's own verification window has to open above it. */
export default function CardCheckoutPage({ base, token, payment, checkout, onPaid, onCancelled, onClose }) {
  const pageRef = useRef(null);
  const fieldsRef = useRef(null);
  const actionsRef = useRef(null);
  const confirmedRef = useRef(false); // the card was charged, only our own check is missing
  const titleId = useId();
  const emailId = useId();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [complete, setComplete] = useState(false);
  const [email, setEmail] = useState('');
  const [total, setTotal] = useState('');
  const [question, setQuestion] = useState(null); // 'pay' | 'cancel'
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const term = termLabel(payment.term);
  const courses = payment.courses.filter(course => !settled(course));
  const amount = total || money(payment.duePiasters / 100, payment.currency);

  // The page behind stays as it is until this one closes.
  useEffect(() => {
    const root = document.getElementById('root');
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = 'hidden';
    pageRef.current?.focus({ preventScroll: true });
    return () => { if (root) root.inert = false; document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    let alive = true, element;
    setState('loading');
    setComplete(false);
    (async () => {
      try {
        const Stripe = await loadStripe();
        if (!alive) return;
        const session = Stripe(checkout.publishableKey, { locale: 'en' }).initCheckoutElementsSdk({ clientSecret: checkout.clientSecret, elementsOptions: cardAppearance(pageRef.current) });
        const loaded = await session.loadActions();
        if (!alive) return;
        if (loaded.type === 'error') throw Error(loaded.error.message);
        actionsRef.current = loaded.actions;
        setTotal(loaded.actions.getSession().total.total.amount);
        session.on('change', next => { if (alive) setTotal(next.total.total.amount); });
        element = session.createPaymentElement({ layout: 'tabs' });
        element.on('ready', () => { if (alive) setState('ready'); });
        element.on('change', event => { if (alive) setComplete(event.complete); });
        element.on('loaderror', () => { if (alive) setState('failed'); });
        element.mount(fieldsRef.current);
      } catch { if (alive) setState('failed'); }
    })();
    return () => { alive = false; actionsRef.current = null; element?.destroy(); };
  }, [checkout, attempt]);

  async function pay() {
    setQuestion(null);
    setBusy('pay');
    try {
      if (!confirmedRef.current) {
        const result = await actionsRef.current.confirm({ redirect: 'if_required', email: email.trim() });
        if (result.type === 'error') throw Error(result.error.message || 'The card payment could not be completed.');
        confirmedRef.current = true;
      }
      if (!await closeCardCheckout({ base, token, paymentId: checkout.semesterPaymentId, action: 'stripe-confirm', sessionId: checkout.sessionId })) throw Error('The card payment is still being checked. Please try again.');
      onPaid('Your semester payment was confirmed.');
    } catch (problem) {
      setError(problem.message);
      setBusy('');
    }
  }

  async function cancel() {
    setQuestion(null);
    setBusy('cancel');
    try {
      const paid = await closeCardCheckout({ base, token, paymentId: checkout.semesterPaymentId, action: 'stripe-cancel' });
      if (paid) onPaid('Your semester payment was confirmed.');
      else onCancelled('Card checkout was cancelled. No payment was taken.');
    } catch (problem) {
      setError(problem.message);
      setBusy('');
    }
  }

  const charged = confirmedRef.current;
  const leave = () => charged ? onClose() : setQuestion('cancel');
  const valid = charged || (state === 'ready' && complete && /^\S+@\S+\.\S+$/.test(email.trim()));
  return createPortal(<div ref={pageRef} className="cx" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
    <aside className="cx-side">
      <header>
        <button type="button" className="cx-back" aria-label={charged ? 'Close card payment' : 'Cancel card payment'} disabled={Boolean(busy)} onClick={leave}><Icon name="arrow" size={20}/></button>
        <div className="cx-logo"><span aria-hidden="true">US</span><div><b>University Schedule</b><small>Management System</small></div></div>
      </header>
      <div className="cx-bill">
        <div className="cx-total"><span>Extra hours: {term}</span><strong>{amount}</strong></div>
        <ul className="cx-lines">{courses.map(course => <li key={course.requestId + ':' + course.courseIndex}>
          <i aria-hidden="true"><Icon name={course.kind === 'repeated' ? 'sync' : 'book'} size={21}/></i>
          <div><b>{course.code || 'Course'}</b>{course.name && course.name !== course.code && <span>{course.name}</span>}
            <small>{course.kind === 'repeated' ? 'Repeated course' : 'New course'} · {course.hours} credit {course.hours === 1 ? 'hour' : 'hours'} × {money(course.pricePerHour, payment.currency)}</small></div>
          <em>{money(course.subtotal, payment.currency)}</em>
        </li>)}</ul>
        <div className="cx-sum"><span>Total</span><b>{amount}</b></div>
      </div>
    </aside>
    <main className="cx-main">
      <form className="cx-form" noValidate onSubmit={event => { event.preventDefault(); if (!valid || busy) return; if (charged) pay(); else setQuestion('pay'); }}>
        <header><SeasonTile season={payment.term?.season}/><div><h1 id={titleId}>Pay By Card</h1><p>{term}</p></div><Icon name="card" size={30}/></header>
        {state === 'failed' && <div className="cx-failed" role="alert"><Icon name="alert" size={30}/><b>{FAILED}</b><button type="button" className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>}
        <div className="cx-entry" hidden={state === 'failed'}>
          <label className="cx-field" htmlFor={emailId}><span>Email</span><input id={emailId} type="email" autoComplete="email" inputMode="email" placeholder="email@example.com" value={email} disabled={Boolean(busy) || charged} onChange={event => setEmail(event.target.value)}/></label>
          <div className="cx-fields" aria-busy={state === 'loading'}>
            {state === 'loading' && <div className="cx-shimmer" role="status" aria-label="Loading card fields…"><i/><i/><i/></div>}
            <div key={attempt} ref={fieldsRef} className={state === 'loading' ? 'is-hidden' : ''}/>
          </div>
        </div>
        <div className="cx-actions">
          <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={leave}>{charged ? 'Close' : 'Cancel'}</button>
          <button type="submit" className="cx-pay" disabled={!valid || Boolean(busy)} aria-busy={busy === 'pay' || undefined}>{busy === 'pay' ? <><i className="cx-spin" aria-hidden="true"/>Processing…</> : charged ? 'Check payment status' : <>Pay {amount}<Icon name="arrow" size={18}/></>}</button>
        </div>
      </form>
    </main>
    {question && <AccountStatusConfirmation dismissLabel="Close confirmation" onCancel={() => setQuestion(null)} onConfirm={question === 'pay' ? pay : cancel}
      message={question === 'pay' ? `Are you sure you want to pay ${amount} for ${term}?` : 'Are you sure you want to cancel this card payment?'}/>}
    {error && <ErrorDialog message={error} onClose={() => setError('')}/>}
  </div>, document.body);
}

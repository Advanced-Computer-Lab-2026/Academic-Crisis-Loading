import { FieldError } from './Enhanced.jsx';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import { REVERSIBLE_STATUSES, capitalise, financeApi, initials, money, optionLabel, statusTone, studentLabel, toQuery, when } from './financialRecordsApi.js';
import './financial-refund-flow.css';

const MIN_REASON = 5;
const MAX_REASON = 500;
const DONE_PAUSE = 1000; // how long a finished step shows its check mark
const LEAVE_TIME = 260;  // must match the is-leaving animation
const CANCEL_REASONS = ['Student withdrew the request', 'Course no longer offered', 'Request approved by mistake'];
const REVERSAL_REASONS = ['Request was cancelled', 'Duplicate charge', 'Charged by mistake'];

const Check = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path className="refund-flow-check-path" d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

function ReasonField({ label, value, onChange, disabled, suggestions, placeholder, missing }) {
  const hintId = useId();
  return <div className="refund-flow-reason">
    <label><span>{label} <b>(required)</b></span>
      <textarea rows={3} maxLength={MAX_REASON} disabled={disabled} value={value} placeholder={placeholder} aria-describedby={hintId} aria-invalid={missing > 0 || undefined} onChange={event => onChange(event.target.value)} />
      {missing > 0 && <FieldError key={missing}>{value.trim() ? `At least ${MIN_REASON} characters.` : 'This field is required'}</FieldError>}
    </label>
    <div className="refund-flow-reason-meta" id={hintId}><span>{value.trim().length < MIN_REASON ? `At least ${MIN_REASON} characters.` : 'Saved with the record.'}</span><span>{value.length}/{MAX_REASON}</span></div>
    <div className="refund-flow-suggestions" role="group" aria-label="Suggested reasons">{suggestions.map(text => <button type="button" key={text} disabled={disabled} aria-pressed={value === text} onClick={() => onChange(text)}>{text}</button>)}</div>
  </div>;
}

/*
 * Cancel and refund, one step at a time: 1) cancel the request, 2) refund / cancel the charge, 3) finished.
 * Every step that changes data asks for confirmation, shows its result, then slides to the next one.
 */
export default function FinancialRefundFlow({ base, token, details, onDetails, onRefresh, onNotify, onError, onClose, onContinue, children }) {
  const [startedAt] = useState(() => details.requestDecision === 'approved' && !details.requestCancelledAt && !details.reversal ? 1 : 2);
  const [refund] = useState(() => details.reversal ? details.reversal.type === 'refund' : details.status === 'Paid');
  const [step, setStep] = useState(startedAt);
  const [phase, setPhase] = useState('idle'); // idle -> busy -> done -> leaving -> idle (next step)
  const [reason, setReason] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [attempts, setAttempts] = useState(0); // tries with something required missing
  const [confirmation, setConfirmation] = useState(null);
  const [otherCharges, setOtherCharges] = useState([]);
  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const bodyRef = useRef(null);
  const timers = useRef([]);
  const locked = useRef(false);
  const titleId = useId();

  const busy = phase !== 'idle';
  const showingResult = phase === 'done' || phase === 'leaving';
  const resuming = Boolean(details.reversal) && !details.reversal.completed;
  const check = details.reversalEligibility || {};
  const blockedReason = !details.reversal && check.eligible === false ? check.reason : '';
  // In step 1 the charge is always blocked by the open request; any other reason will still apply afterwards.
  const laterProblem = step === 1 && blockedReason && !/has not been cancelled/i.test(blockedReason) ? blockedReason : '';
  const name = studentLabel(details);
  const steps = [
    ['Cancel request', 'Close the approved request'],
    refund ? ['Refund payment', "To the student's wallet"] : ['Cancel charge', 'Remove the deferred charge'],
    ['Finished', 'Review the result']
  ];

  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const dialog = dialogRef.current;
    const pending = timers.current;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    headingRef.current?.focus();
    return () => {
      pending.forEach(id => window.clearTimeout(id));
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; headingRef.current?.focus({ preventScroll: true }); }, [step]);

  // Other charges of the same request: cancelling the request affects them, and each is reversed on its own.
  useEffect(() => {
    const controller = new AbortController();
    financeApi(base, `?${toQuery({ q: details.requestId })}`, token, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setOtherCharges((data.records || []).filter(r => r.requestId === details.requestId && r.studentId === details.studentId && r.id !== details.id && REVERSIBLE_STATUSES.includes(r.status)));
      })
      .catch(() => {}); // only extra guidance; the flow works without it
    return () => controller.abort();
  }, [base, token, details.requestId, details.studentId, details.id]);

  function advance() {
    setPhase('done');
    timers.current.push(window.setTimeout(() => {
      setPhase('leaving');
      timers.current.push(window.setTimeout(() => { setStep(current => current + 1); setPhase('idle'); locked.current = false; }, LEAVE_TIME));
    }, DONE_PAUSE));
  }

  async function reload() {
    try { return (await financeApi(base, `/${encodeURIComponent(details.id)}`, token)).record; } catch { return null; }
  }

  async function run(work) {
    if (locked.current) return;
    locked.current = true;
    setPhase('busy');
    try {
      await work();
      onRefresh();
      advance();
    } catch (error) {
      const latest = await reload(); // a reversal can stop half-way; show where it really is
      if (latest) onDetails(latest);
      onRefresh();
      setPhase('idle');
      locked.current = false;
      onError(error.message);
    }
  }

  const cancelRequest = () => run(async () => {
    await financeApi(base, `/requests/${encodeURIComponent(details.requestId)}/cancel`, token, { method: 'POST', body: { reason: reason.trim() } });
    const latest = await reload();
    onDetails(latest || { ...details, requestDecision: 'cancelled', requestCancelledAt: new Date().toISOString(), reversalEligibility: { eligible: true, action: refund ? 'refund' : 'cancel', reason: null } });
    onNotify(`The request of ${name} was cancelled successfully.`);
  });

  const reverseCharge = () => run(async () => {
    const result = await financeApi(base, `/${encodeURIComponent(details.id)}/reversal`, token, { method: 'POST', body: { reason: (resuming ? details.reversal.reason : reason).trim() } });
    onDetails({ ...details, ...result.record });
    onNotify(result.message || 'Reversal completed successfully.');
  });

  const ask = (message, execute) => setConfirmation({ message, execute });

  function submit() {
    if (busy) return;
    if (step === 1) ask(`Are you sure you want to cancel the approved request of ${name}? This cannot be undone.`, cancelRequest);
    else if (resuming) ask(`Are you sure you want to finish this ${refund ? 'refund' : 'cancellation'}?`, reverseCharge);
    else if (refund) ask(`Are you sure you want to refund ${money(details.amount)} to ${name}'s wallet? This cannot be undone.`, reverseCharge);
    else ask(`Are you sure you want to cancel the ${money(details.amount)} deferred charge of ${name}? This cannot be undone.`, reverseCharge);
  }

  function requestClose() {
    if (busy) return;
    if (step === 1 && reason.trim()) ask('Are you sure you want to leave? The request will stay approved and your reason will not be saved.', onClose);
    else if (step === 2 && startedAt === 1) ask(`Are you sure you want to leave? The request is cancelled, but the ${money(details.amount)} charge has not been ${refund ? 'refunded' : 'cancelled'} yet.`, onClose);
    else onClose();
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    requestClose();
  }

  const reasonReady = reason.trim().length >= MIN_REASON;
  const canSubmit = !busy && (step === 1 ? reasonReady : resuming || (!blockedReason && understood && reasonReady));
  let submitLabel = refund ? `Refund ${money(details.amount)}` : 'Cancel deferred charge';
  if (step === 1) submitLabel = phase === 'busy' ? 'Cancelling request…' : 'Cancel request';
  else if (phase === 'busy') submitLabel = refund ? 'Refunding…' : 'Cancelling charge…';
  else if (resuming) submitLabel = `Finish ${refund ? 'refund' : 'cancellation'}`;

  const charge = <div className="refund-flow-charge">
    <span className="admin-directory-avatar" aria-hidden="true">{initials(name)}</span>
    <div><b>{name}</b><small>{details.studentId} · {(details.courses || []).map(course => course.courseCode).join(', ') || 'Extra hours'}</small></div>
    <div className="refund-flow-charge-amount"><strong>{money(details.amount)}</strong><span className={`admin-directory-badge ${statusTone(details.status)}`}>{details.status}</span></div>
  </div>;

  return <>
    {createPortal(<dialog ref={dialogRef} className="refund-flow" aria-labelledby={titleId} onKeyDown={onKeyDown} onCancel={event => { event.preventDefault(); requestClose(); }}>
      <header className="refund-flow-head">
        <div><span>EXTRA-HOURS FINANCIAL RECORD</span><h2 id={titleId}>{refund ? 'Cancel and refund' : 'Cancel deferred charge'}</h2></div>
        <button type="button" className="admin-directory-close refund-flow-x" aria-label="Close cancel and refund" disabled={busy} onClick={requestClose}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
      </header>

      <ol className="refund-flow-steps" aria-label="Progress">{steps.map(([label, hint], index) => {
        const number = index + 1;
        const complete = number < step || (number === step && (step === 3 || showingResult));
        return <li key={label} className={`${complete ? 'is-complete' : ''}${number === step ? ' is-current' : ''}`} aria-current={number === step ? 'step' : undefined}>
          <span className="refund-flow-node" aria-hidden="true">{complete ? <Check size={16} /> : number}</span>
          <div><b>{label}</b><small>{hint}</small>{complete && <span className="admin-directory-sr">Completed</span>}</div>
        </li>;
      })}</ol>

      <div className="refund-flow-body" ref={bodyRef}>
        <div key={step} className={`refund-flow-pane${phase === 'leaving' ? ' is-leaving' : ''}`}>
          {showingResult && <div className="refund-flow-stepdone" role="status">
            <span className="refund-flow-bigcheck"><Check size={38} /></span>
            <h3>{step === 1 ? 'Request cancelled' : refund ? 'Refund completed' : 'Charge cancelled'}</h3>
            <p>{step === 1 ? `Moving on to the ${refund ? 'refund' : 'charge'}…` : 'Preparing the summary…'}</p>
          </div>}

          {!showingResult && step === 1 && <>
            <h3 ref={headingRef} tabIndex={-1}>Cancel the approved request</h3>
            <p className="refund-flow-lead">The request must be cancelled before its charge can be {refund ? 'refunded' : 'cancelled'}. No money moves in this step.</p>
            {charge}
            <ReasonField label="Cancellation reason" value={reason} onChange={setReason} disabled={busy} suggestions={CANCEL_REASONS} placeholder="Why is this request being cancelled?" missing={reasonReady ? 0 : attempts} />
            {otherCharges.length > 0 && <p className="refund-flow-note is-amber">This request has {otherCharges.length} other {otherCharges.length === 1 ? 'charge' : 'charges'}. Cancelling affects the whole request, and each charge is then reversed separately.</p>}
            {laterProblem && <p className="refund-flow-note is-red">After cancelling, this charge still cannot be reversed: {laterProblem}</p>}
          </>}

          {!showingResult && step === 2 && <>
            <h3 ref={headingRef} tabIndex={-1}>{resuming ? `Finish the ${refund ? 'refund' : 'cancellation'}` : refund ? 'Refund the payment' : 'Cancel the deferred charge'}</h3>
            <p className="refund-flow-lead">{resuming ? 'This reversal started but one step is unfinished. Finishing it will not move the money twice.' : 'Review what will happen, then confirm.'}</p>
            {charge}
            <dl className="refund-flow-facts">
              <div><dt>{refund ? 'Refund to' : 'Action'}</dt><dd>{refund ? "Student's wallet" : 'Remove unpaid charge'}</dd></div>
              <div><dt>{refund ? 'Paid with' : 'Settlement'}</dt><dd>{capitalise(details.paymentMethod) || optionLabel(details.settlementOption)}</dd></div>
              <div><dt>Date</dt><dd>{when(details.date)}</dd></div>
              <div className="is-wide"><dt>Reference</dt><dd>{details.transactionReference || details.deferredChargeReference || '—'}</dd></div>
            </dl>
            {blockedReason && <p className="refund-flow-note is-red">This charge cannot be reversed: {blockedReason}</p>}
            {!blockedReason && !resuming && <>
              <ul className="refund-flow-effects">
                <li>{refund ? <><b>{money(details.amount)}</b> is credited to the student's wallet, once only.</> : <>The wallet is <b>not</b> credited, because nothing was paid.</>}</li>
                <li>The related extra hours and unapplied schedule additions are removed.</li>
              </ul>
              <ReasonField label={refund ? 'Refund reason' : 'Reason'} value={reason} onChange={setReason} disabled={busy} suggestions={REVERSAL_REASONS} placeholder="Why is this charge being reversed?" missing={reasonReady ? 0 : attempts} />
              <label className="refund-flow-understood"><input type="checkbox" checked={understood} disabled={busy} onChange={event => setUnderstood(event.target.checked)} /><span>I understand this {refund ? 'refund' : 'cancellation'} cannot be undone.</span></label>
              {attempts > 0 && !understood && <FieldError key={attempts}>This field is required</FieldError>}
            </>}
          </>}

          {!showingResult && step === 3 && <div className="refund-flow-result">
            <span className="refund-flow-bigcheck"><Check size={38} /></span>
            <h3 ref={headingRef} tabIndex={-1}>{refund ? 'Payment refunded' : 'Deferred charge cancelled'}</h3>
            <strong>{money(details.amount)}</strong>
            <p>{refund ? `Credited to ${name}'s wallet.` : `Removed from ${name}'s extra-hours records.`}</p>
            <ol className="financial-detail-timeline">{(details.statusHistory || []).slice(-4).map((item, index) => <li key={`${item.status}-${index}`}><span className="financial-detail-timeline-dot" /><div><div className="financial-detail-timeline-head"><b>{item.status}</b><time>{when(item.at)}</time></div>{item.note && <p>{item.note}</p>}</div></li>)}</ol>
            {otherCharges.length > 0 && <p className="refund-flow-note is-amber">{otherCharges.length} other {otherCharges.length === 1 ? 'charge of this request still needs' : 'charges of this request still need'} to be reversed.</p>}
          </div>}
        </div>
      </div>

      <footer className={`refund-flow-footer${showingResult ? ' is-hidden' : ''}`}>
        {step === 3 ? <>
          {otherCharges.length > 0 && <button type="button" className="secondary-button" onClick={() => onContinue(otherCharges[0])}>Continue to next charge</button>}
          <button type="button" className="primary-button" onClick={onClose}>Back to records</button>
        </> : <>
          <button type="button" className="secondary-button" disabled={busy} onClick={requestClose}>{step === 1 ? 'Keep request' : 'Not now'}</button>
          <button type="button" className="danger-button" disabled={busy || (step === 2 && !resuming && Boolean(blockedReason))} onClick={event => { if (!canSubmit) { setAttempts(count => count + 1); return; } setAttempts(0); submit(event); }}>{phase === 'busy' && <span className="refund-flow-spinner" aria-hidden="true" />}{submitLabel}</button>
        </>}
      </footer>
      {children}
    </dialog>, document.body)}
    {confirmation && createPortal(<AccountStatusConfirmation message={confirmation.message} dismissLabel="Close confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const { execute } = confirmation; setConfirmation(null); execute(); }} />, document.body)}
  </>;
}

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advisor-membership.css';

const normalizeEmail = value => String(value || '').trim().toLowerCase();
const validEmail = value => /^[^\s@]+@guc\.edu\.eg$/.test(value);

export default function AdvisorMembershipPage({ base, token, user, embedded = false, onMembershipChange }) {
  const [email, setEmail] = useState('');
  const [advisors, setAdvisors] = useState([]);
  const [advisor, setAdvisor] = useState(null);
  const [lookupState, setLookupState] = useState('idle');
  const [lookupError, setLookupError] = useState('');
  const [lookupKey, setLookupKey] = useState(0);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const mounted = useRef(false);
  const actionPending = useRef(false);
  const suggestionsId = useId();
  const feedbackId = useId();
  const api = String(base || '').replace(/\/$/, '');
  const lookupEmail = normalizeEmail(email);
  const emailError = touched && !validEmail(lookupEmail)
    ? lookupEmail ? 'Enter a valid staff GUC email (name@guc.edu.eg).' : 'This field is required'
    : '';
  const dismissSuccess = useCallback(() => setFeedback(current => current?.ok ? null : current), []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Suggestions save typing; the existing lookup remains authoritative for membership.
  useEffect(() => {
    const controller = new AbortController();
    async function loadSuggestions() {
      try {
        const response = await fetch(`${api}/api/users`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setAdvisors((data.users || []).filter(item => item.role === 'advisor'));
      } catch { /* Email lookup still works if suggestions are unavailable. */ }
    }
    loadSuggestions();
    return () => controller.abort();
  }, [api, token]);

  useEffect(() => {
    const controller = new AbortController();
    setAdvisor(null);
    setLookupError('');
    if (!validEmail(lookupEmail)) {
      setLookupState('idle');
      return () => controller.abort();
    }
    setLookupState('loading');
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${api}/api/advisors/lookup?${new URLSearchParams({ email: lookupEmail })}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal
        });
        const data = await response.json();
        if (!response.ok) throw new Error(response.status === 404 ? 'No advisor was found with this GUC email.' : data.message || 'Could not look up this advisor.');
        if (!data.advisor || normalizeEmail(data.advisor.email) !== lookupEmail) throw new Error('Could not verify this advisor. Please try again.');
        if (controller.signal.aborted) return;
        setAdvisor(data.advisor);
        setLookupState('ready');
      } catch (error) {
        if (!controller.signal.aborted) { setLookupError(error.message); setLookupState('error'); }
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [api, token, lookupEmail, lookupKey]);

  const matched = advisors.find(item => normalizeEmail(item.email) === normalizeEmail(advisor?.email));
  const fullName = advisor?.fullName || matched?.fullName || advisor?.name || matched?.name || 'Advisor';
  const member = advisor?.isAdvisingAdvisor;
  const verified = lookupState === 'ready' && advisor && normalizeEmail(advisor.email) === lookupEmail;

  function changeEmail(event) {
    const nextEmail = event.target.value;
    setEmail(nextEmail);
    if (normalizeEmail(nextEmail) === lookupEmail) return;
    setAdvisor(null);
    setLookupError('');
    setLookupState('idle');
    setTouched(false);
    setFeedback(current => current?.ok ? current : null);
  }

  async function changeMembership(adding) {
    if (!verified || typeof member !== 'boolean' || member === adding || actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setFeedback(null);
    const selected = advisor;
    try {
      const query = !adding && user?.email ? `?${new URLSearchParams({ viewerEmail: user.email })}` : '';
      const response = await fetch(`${api}/api/advisors${query}`, {
        method: adding ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ email: normalizeEmail(selected.email) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update advisor membership.');
      if (!mounted.current) return;
      setAdvisor({ ...selected, ...data.advisor, isAdvisingAdvisor: typeof data.advisor?.isAdvisingAdvisor === 'boolean' ? data.advisor.isAdvisingAdvisor : adding });
      onMembershipChange?.();
      setFeedback({ ok: true, message: `${fullName} has been ${adding ? 'added to' : 'removed from'} the advising system.` });
    } catch (error) {
      if (mounted.current) {
        setFeedback({ ok: false, message: error.message });
        if (error.message.includes('already')) setLookupKey(value => value + 1);
      }
    } finally {
      actionPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const successToast = feedback?.ok ? <LoginSuccessToast key={feedback.message} message={feedback.message} onDismiss={dismissSuccess} dismissLabel="Dismiss advisor membership notification"/> : null;
  return <section className="feature-view advisor-membership-page">
    {!embedded && <div className="feature-view-head"><div><h1>Advisor membership</h1></div></div>}
    {embedded && successToast ? createPortal(successToast, document.body) : successToast}
    {confirmation !== null && <AccountStatusConfirmation
      message={`Are you sure you want to ${confirmation ? 'add this advisor to' : 'remove this advisor from'} the advising system?`}
      dismissLabel="Close advisor confirmation" onCancel={() => setConfirmation(null)}
      onConfirm={() => { const adding = confirmation; setConfirmation(null); changeMembership(adding); }}
    />}

    <section className="advisor-membership-card" aria-label="Manage advisor membership">
      <form noValidate onSubmit={event => { event.preventDefault(); setTouched(true); if (validEmail(lookupEmail)) setLookupKey(value => value + 1); }}>
        <label className={`student-search advisor-membership-search${emailError || lookupError ? ' has-error' : ''}`}>
          <span className="header-sr-only">Advisor GUC email</span>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5" strokeLinecap="round"/></svg>
          <input type="email" aria-label="Advisor GUC email" placeholder="Enter or select an advisor’s GUC email" autoComplete="off" list={suggestionsId} value={email} disabled={busy}
            onChange={changeEmail} onBlur={() => { if (lookupEmail) setTouched(true); }} aria-invalid={Boolean(emailError || lookupError)} aria-describedby={emailError || lookupError ? feedbackId : undefined}/>
          {lookupState === 'loading' && <span className="advisor-membership-spinner" aria-hidden="true"/>}
        </label>
        <datalist id={suggestionsId}>{advisors.map(item => <option key={item.id || item.email} value={item.email}>{item.fullName || item.name}</option>)}</datalist>
        {(emailError || lookupError) && <div id={feedbackId} className="advisor-membership-field-error" role="alert">{emailError || lookupError}{lookupError && <button type="button" onClick={() => setLookupKey(value => value + 1)}>Try again</button>}</div>}
      </form>

      {feedback && !feedback.ok && <div className="notice error-notice advisor-membership-action-error" role="alert">{feedback.message}</div>}

      <div className="advisor-membership-result" aria-live="polite" aria-busy={lookupState === 'loading' || busy}>
        {verified ? <div className="advisor-membership-record">
          <div className="advisor-membership-person">
            <span className="advisor-membership-avatar" aria-hidden="true">{fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
            <div><span className="advisor-membership-label">Advisor</span><h2>{fullName}</h2><p>{advisor.email}</p></div>
          </div>
          <div className="advisor-membership-status"><span className="advisor-membership-label">Membership</span><span className={`advisor-membership-badge ${member === true ? 'is-member' : 'is-not-member'}`}><span aria-hidden="true"/>{member === true ? 'In advising system' : member === false ? 'Not in advising system' : 'Unavailable'}</span></div>
          <div className="advisor-membership-controls"><span className="advisor-membership-label">Actions</span><div className="advisor-membership-buttons">
            <button type="button" className="advisor-membership-add" disabled={busy || member !== false} onClick={() => setConfirmation(true)}>Add advisor</button>
            <button type="button" className="advisor-membership-remove" disabled={busy || member !== true} onClick={() => setConfirmation(false)}>Remove advisor</button>
          </div></div>
        </div> : <div className="advisor-membership-empty">
          <span className="advisor-membership-empty-icon" aria-hidden="true"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2"/></svg></span>
          <p>{lookupState === 'loading' ? 'Checking advisor…' : lookupState === 'error' ? 'Check the email address or try again.' : 'Enter a GUC email to view the advisor and manage their membership.'}</p>
        </div>}
      </div>
    </section>
  </section>;
}

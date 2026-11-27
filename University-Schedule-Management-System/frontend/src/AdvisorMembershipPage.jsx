import { Directory, useEnhanced } from './Enhanced.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SearchBar from './SearchBar.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advisor-membership.css';

/*
 * Advisor membership (Coordinator)
 *  - add an advisor to the advising system using the advisor's GUC email:
 *    once a valid email is entered, the advisor's full name is displayed.
 *  - remove an advisor from the advising system using the advisor's GUC email:
 *    removing does not delete the advisor's previous schedule activity history.
 */

const normalizeEmail = value => String(value || '').trim().toLowerCase();
const GUC_STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/i;
const nameOf = item => item?.fullName || item?.name || item?.email || 'Advisor';
const initialsOf = text => String(text || '?').replace(/^(dr|eng|prof)\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const Icon = {
  add: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9.5" cy="8" r="3.6"/><path d="M3 19.5c.8-3.3 3.4-5.2 6.5-5.2 1.5 0 2.9.4 4 1.2M18 13v7M14.5 16.5h7"/></svg>,
  remove: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9.5" cy="8" r="3.6"/><path d="M3 19.5c.8-3.3 3.4-5.2 6.5-5.2 1.5 0 2.9.4 4 1.2M14.5 16.5h7"/></svg>,
  mail: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7.5 8 5.5 8-5.5"/></svg>,
  check: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>,
  alert: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>,
  shield: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.7-7 9-4.1-1.3-7-4.7-7-9V6l7-2.5Z"/><path d="m9 12 2.2 2.2L15.5 10"/></svg>,
  people: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.7-3 2.9-4.7 5.5-4.7S13.8 16 14.5 19M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.6c1.6.6 2.6 2.1 3 4.4"/></svg>,
  history: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6"/><path d="M4 4v4.6h4.6M12 8v4.3l3 1.8"/></svg>,
  bell: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15L6 16.5ZM10 20.5h4"/></svg>,
  key: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16.5 6.5l2 2M14.5 8.5l1.5 1.5"/></svg>,
  close: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/></svg>
};

export default function AdvisorMembershipPage({ base, token, user, embedded = false, onMembershipChange }) {
  const enhanced = useEnhanced();
  const api = String(base || '').replace(/\/$/, '');
  const authHeaders = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : {}), [token]);
  const fieldId = useId();

  // ---- directory of advisors ----
  const [advisors, setAdvisors] = useState([]);
  const [query, setQuery] = useState('');
  const [listFilter, setListFilter] = useState('all');
  const [advisorsLoading, setAdvisorsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // ---- email console ----
  const [mode, setMode] = useState('add'); // 'add' | 'remove'
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [lookup, setLookup] = useState({ state: 'idle' }); // idle | checking | found | missing | error
  const [lookupNonce, setLookupNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [lastResult, setLastResult] = useState(null);

  const mounted = useRef(false);
  const consoleRef = useRef(null);
  const inputRef = useRef(null);
  const dismissSuccess = useCallback(() => setFeedback(current => current?.ok ? null : current), []);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    const controller = new AbortController();
    setAdvisorsLoading(true);
    setLoadError('');
    (async () => {
      try {
        const response = await fetch(`${api}/api/users`, { headers: authHeaders, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Could not load advisors.');
        setAdvisors((data.users || []).filter(item => String(item.role || '').toLowerCase() === 'advisor'));
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message || 'Could not load advisors.');
      } finally { if (!controller.signal.aborted) setAdvisorsLoading(false); }
    })();
    return () => controller.abort();
  }, [api, authHeaders, reloadKey]);

  // ---- live lookup: a valid GUC email shows the advisor's full name ----
  const normalized = normalizeEmail(email);
  const isStudentEmail = /@student\.guc\.edu\.eg$/i.test(normalized);
  const formatValid = GUC_STAFF_EMAIL.test(normalized);

  useEffect(() => {
    if (!formatValid) { setLookup({ state: 'idle' }); return undefined; }
    const controller = new AbortController();
    setLookup(current => ({ state: 'checking', previous: current.advisor && normalizeEmail(current.advisor.email) === normalized ? current : null }));
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${api}/api/advisors/lookup?${new URLSearchParams({ email: normalized })}`, { headers: authHeaders, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (response.status === 404) return setLookup({ state: 'missing', message: data.message || 'No advisor account uses this GUC email.' });
        if (!response.ok) throw new Error(data.message || 'Could not look up this email.');
        setLookup({ state: 'found', advisor: data.advisor, impact: data.impact || null });
      } catch (error) {
        if (!controller.signal.aborted) setLookup({ state: 'error', message: error.message || 'Could not look up this email.' });
      }
    }, 320);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [normalized, formatValid, api, authHeaders, lookupNonce]);

  const found = lookup.state === 'found' ? lookup.advisor : lookup.previous?.advisor || null;
  const impact = lookup.state === 'found' ? lookup.impact : lookup.previous?.impact || null;
  const member = found?.isAdvisingAdvisor === true;
  const canAct = Boolean(found) && lookup.state === 'found' && !busy && (mode === 'add' ? !member : member);

  const formatError = touched && normalized && !formatValid
    ? (isStudentEmail ? 'Student emails cannot be used. Enter the advisor’s staff email ending in @guc.edu.eg.' : 'Enter a valid GUC staff email, for example name.surname@guc.edu.eg.')
    : '';

  const fieldState = formatError || lookup.state === 'missing' || lookup.state === 'error' ? 'is-invalid'
    : lookup.state === 'checking' ? 'is-checking'
    : lookup.state === 'found' ? 'is-valid' : '';

  function chooseMode(next) {
    setMode(next);
    setLastResult(null);
  }

  function prefill(item, nextMode) {
    setMode(nextMode);
    setEmail(item.email || '');
    setTouched(true);
    setLastResult(null);
    consoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 250);
  }

  function clearEmail() {
    setEmail('');
    setTouched(false);
    setLastResult(null);
    inputRef.current?.focus();
  }

  function submit(event) {
    event.preventDefault();
    setTouched(true);
    if (canAct) setConfirming(true);
  }

  async function changeMembership() {
    if (!found || busy) return;
    const adding = mode === 'add';
    const target = found;
    setBusy(true);
    setFeedback(null);
    try {
      const params = !adding && user?.email ? `?${new URLSearchParams({ viewerEmail: user.email })}` : '';
      const response = await fetch(`${api}/api/advisors${params}`, {
        method: adding ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ email: normalizeEmail(target.email) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update advisor membership.');
      if (!mounted.current) return;
      const next = typeof data.advisor?.isAdvisingAdvisor === 'boolean' ? data.advisor.isAdvisingAdvisor : adding;
      const key = normalizeEmail(target.email);
      setAdvisors(list => list.map(item => normalizeEmail(item.email) === key ? { ...item, isAdvisingAdvisor: next } : item));
      setLastResult({
        adding,
        name: nameOf(target),
        email: target.email,
        unassigned: data.advisor?.unassignedStudentsCount ?? 0,
        preserved: data.preservedActivityRecords ?? impact?.activityRecords ?? 0
      });
      setLookupNonce(value => value + 1); // refresh the card with the new status
      onMembershipChange?.();
      setFeedback({ ok: true, message: `${nameOf(target)} has been ${adding ? 'added to' : 'removed from'} the advising system.` });
    } catch (error) {
      if (!mounted.current) return;
      setFeedback({ ok: false, message: error.message });
      if (/already/i.test(error.message)) { setLookupNonce(value => value + 1); setReloadKey(value => value + 1); }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  // ---- directory ----
  const counts = useMemo(() => ({
    all: advisors.length,
    in: advisors.filter(item => item.isAdvisingAdvisor === true).length,
    out: advisors.filter(item => item.isAdvisingAdvisor !== true).length
  }), [advisors]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return advisors
      .filter(item => listFilter === 'all' || (listFilter === 'in' ? item.isAdvisingAdvisor === true : item.isAdvisingAdvisor !== true))
      .filter(item => !q || [item.fullName, item.name, item.email].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }, [query, advisors, listFilter]);

  const selectedEmail = found ? normalizeEmail(found.email) : '';
  const rows = visible.map(item => {
    const inSystem = item.isAdvisingAdvisor === true;
    return {
      id: item.id || item.email,
      name: nameOf(item),
      cells: [<span className="am-cell-email">{item.email}</span>],
      badge: [inSystem ? 'In advising system' : 'Not in system', inSystem ? 'green' : 'neutral'],
      extra: <span className="am-row-action">
        <button type="button" className={`am-row-btn ${inSystem ? 'is-remove' : 'is-add'}${normalizeEmail(item.email) === selectedEmail ? ' is-current' : ''}`}
          onClick={() => prefill(item, inSystem ? 'remove' : 'add')}
          aria-label={`${inSystem ? 'Remove' : 'Add'} ${nameOf(item)} using their GUC email`}>
          {inSystem ? Icon.remove : Icon.add}{inSystem ? 'Remove' : 'Add'}
        </button>
      </span>
    };
  });

  const successToast = feedback?.ok ? <LoginSuccessToast key={feedback.message} message={feedback.message} onDismiss={dismissSuccess} dismissLabel="Dismiss advisor membership notification"/> : null;

  const confirmDialog = confirming && found && <AccountStatusConfirmation
    className="am-confirm"
    message={mode === 'add'
      ? `Add ${nameOf(found)} (${found.email}) to the advising system?`
      : `Remove ${nameOf(found)} (${found.email}) from the advising system? Their previous schedule activity will stay in the history.`}
    dismissLabel="Close advisor confirmation"
    onCancel={() => setConfirming(false)}
    onConfirm={() => { setConfirming(false); changeMembership(); }}/>;

  // ---- result card under the email field ----
  let resultCard = null;
  if (lastResult && !busy && (!found || normalizeEmail(found.email) === normalizeEmail(lastResult.email))) {
    resultCard = <div className={`am-done ${lastResult.adding ? 'is-add' : 'is-remove'}`} role="status">
      <span className="am-done-icon">{Icon.check}</span>
      <div>
        <b>{lastResult.name} {lastResult.adding ? 'was added to' : 'was removed from'} the advising system.</b>
        <p>{lastResult.adding
          ? 'They now have access to the advising workspace and have been notified by email.'
          : `${lastResult.unassigned ? `${plural(lastResult.unassigned, 'student')} ${lastResult.unassigned === 1 ? 'was' : 'were'} unassigned. ` : ''}${plural(lastResult.preserved, 'schedule activity record')} remain${lastResult.preserved === 1 ? 's' : ''} in the history. They have been notified by email.`}</p>
      </div>
      <button type="button" className="am-link" onClick={clearEmail}>Manage another advisor</button>
    </div>;
  } else if (found) {
    const blocked = mode === 'add' ? member : !member;
    resultCard = <div className={`am-person${lookup.state === 'checking' ? ' is-stale' : ''}${blocked ? ' is-blocked' : ''}`}>
      <div className="am-person-head">
        <span className="am-avatar" aria-hidden="true">{initialsOf(nameOf(found))}</span>
        <div className="am-person-copy">
          <span className="am-eyebrow">Advisor found</span>
          <h3 id={`${fieldId}-name`}>{nameOf(found)}</h3>
          <p>{found.email}</p>
        </div>
        <span className={`am-pill ${member ? 'is-in' : 'is-out'}`}><i aria-hidden="true"/>{member ? 'In advising system' : 'Not in advising system'}</span>
      </div>

      {blocked ? <div className="am-note is-info">{Icon.alert}<p>{mode === 'add'
        ? <>This advisor is already in the advising system. <button type="button" className="am-link" onClick={() => chooseMode('remove')}>Switch to Remove</button></>
        : <>This advisor is not in the advising system, so there is nothing to remove. <button type="button" className="am-link" onClick={() => chooseMode('add')}>Switch to Add</button></>}</p></div>
        : mode === 'add'
          ? <ul className="am-impact">
              <li>{Icon.key}<span><b>Workspace access</b>They can view and manage advising students assigned to them.</span></li>
              <li>{Icon.bell}<span><b>Email notification</b>They are emailed and notified that they were added.</span></li>
              <li>{Icon.history}<span><b>Existing account kept</b>Their account and any earlier activity stay as they are.</span></li>
            </ul>
          : <ul className="am-impact">
              <li className="is-warn">{Icon.people}<span><b>{plural(impact?.assignedStudents ?? 0, 'assigned student')}</b>{impact?.assignedStudents ? 'will be unassigned and need a new advisor.' : 'No students are currently assigned to them.'}</span></li>
              <li className="is-safe">{Icon.shield}<span><b>{plural(impact?.activityRecords ?? 0, 'schedule activity record')}</b>stay in the schedule activity history. Nothing is deleted.</span></li>
              <li>{Icon.bell}<span><b>Email notification</b>They are emailed and notified that they were removed.</span></li>
            </ul>}

      <div className="am-person-actions">
        <button type="submit" className={`am-primary ${mode === 'remove' ? 'is-danger' : ''}`} disabled={!canAct} aria-describedby={`${fieldId}-name`}>
          {busy ? <span className="am-spinner" aria-hidden="true"/> : mode === 'add' ? Icon.add : Icon.remove}
          {busy ? (mode === 'add' ? 'Adding…' : 'Removing…') : mode === 'add' ? 'Add to advising system' : 'Remove from advising system'}
        </button>
      </div>
    </div>;
  } else if (lookup.state === 'missing' || lookup.state === 'error') {
    resultCard = <div className="am-empty is-error" role="alert">{Icon.alert}<div><b>{lookup.state === 'missing' ? 'No advisor found' : 'Lookup failed'}</b><p>{lookup.message}</p></div>
      {lookup.state === 'error' && <button type="button" className="am-link" onClick={() => setLookupNonce(value => value + 1)}>Try again</button>}</div>;
  } else if (lookup.state === 'checking') {
    resultCard = <div className="am-person is-loading" aria-busy="true" aria-label="Looking up advisor">
      <div className="am-person-head"><span className="am-avatar am-shimmer"/><div className="am-person-copy"><span className="am-line am-shimmer" style={{ width: 90 }}/><span className="am-line is-lg am-shimmer" style={{ width: 220 }}/><span className="am-line am-shimmer" style={{ width: 160 }}/></div></div>
    </div>;
  } else {
    resultCard = <div className="am-empty">{Icon.mail}<div><b>Enter an advisor’s GUC email</b><p>Their full name appears here as soon as the email is recognised, so you can confirm it is the right person before you {mode === 'add' ? 'add' : 'remove'} them.</p></div></div>;
  }

  const hint = formatError || (lookup.state === 'checking' ? 'Checking this email…' : lookup.state === 'found' ? 'Email recognised.' : 'Use the advisor’s staff email ending in @guc.edu.eg.');

  const page = <section className={`${enhanced ? 'eh-page ' : 'feature-view '}advisor-membership-page am-page`}>
    {successToast && (enhanced || embedded ? createPortal(successToast, document.body) : successToast)}
    {confirmDialog}
    {!enhanced && !embedded && <div className="feature-view-head"><div><h1>Advisor membership</h1></div></div>}

    <form className={`am-console is-${mode}`} ref={consoleRef} onSubmit={submit} noValidate aria-labelledby={`${fieldId}-title`}>
      <div className="am-console-head">
        <div className="am-console-title">
          <span className="am-eyebrow">Advising system membership</span>
          <h2 id={`${fieldId}-title`}>{mode === 'add' ? 'Add an advisor by GUC email' : 'Remove an advisor by GUC email'}</h2>
          <p>{mode === 'add'
            ? 'Give an existing advisor account access to the advising system.'
            : 'Take an advisor out of the advising system. Their past schedule activity is kept.'}</p>
        </div>
        <dl className="am-stats" aria-label="Advisor summary">
          <div><dt>In system</dt><dd>{advisorsLoading ? '–' : counts.in}</dd></div>
          <div><dt>Not in system</dt><dd>{advisorsLoading ? '–' : counts.out}</dd></div>
          <div><dt>Total advisors</dt><dd>{advisorsLoading ? '–' : counts.all}</dd></div>
        </dl>
      </div>

      <div className="am-console-body">
        <div className="am-mode" role="radiogroup" aria-label="Action">
          {[['add', 'Add advisor', Icon.add], ['remove', 'Remove advisor', Icon.remove]].map(([key, label, icon]) =>
            <button key={key} type="button" role="radio" aria-checked={mode === key} className={`am-mode-btn is-${key}`} onClick={() => chooseMode(key)}>{icon}{label}</button>)}
        </div>

        <label className="am-label" htmlFor={`${fieldId}-email`}>Advisor’s GUC email</label>
        <div className={`am-field ${fieldState}`}>
          <span className="am-field-icon">{Icon.mail}</span>
          <input
            ref={inputRef}
            id={`${fieldId}-email`}
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            placeholder="name.surname@guc.edu.eg"
            value={email}
            disabled={busy}
            aria-invalid={Boolean(formatError) || lookup.state === 'missing'}
            aria-describedby={`${fieldId}-hint`}
            onChange={event => { setEmail(event.target.value); setLastResult(null); }}
            onBlur={() => setTouched(true)}
          />
          <span className="am-field-status" aria-hidden="true">
            {lookup.state === 'checking' ? <span className="am-spinner"/> : lookup.state === 'found' ? Icon.check : (formatError || lookup.state === 'missing') ? Icon.alert : null}
          </span>
          {email && !busy && <button type="button" className="am-field-clear" aria-label="Clear email" onClick={clearEmail}>{Icon.close}</button>}
        </div>
        <p className={`am-hint${formatError || lookup.state === 'missing' ? ' is-error' : ''}`} id={`${fieldId}-hint`} aria-live="polite">{hint}</p>

        <div className="am-result" aria-live="polite">{resultCard}</div>
      </div>
    </form>

    <div className="am-directory">
      <div className="am-directory-tools">
        <div className="am-filter" role="group" aria-label="Filter advisors">
          {[['all', 'All', counts.all], ['in', 'In system', counts.in], ['out', 'Not in system', counts.out]].map(([key, label, n]) =>
            <button key={key} type="button" aria-pressed={listFilter === key} onClick={() => setListFilter(key)}>{label}<span>{advisorsLoading ? '–' : n}</span></button>)}
        </div>
        <SearchBar value={query} onChange={setQuery} ariaLabel="Search advisors" placeholder="Search by advisor name or GUC email" className="am-search"/>
      </div>
      <Directory
        label="Advisors"
        className="am-list"
        head={`${visible.length} ${visible.length === 1 ? 'advisor' : 'advisors'}`}
        note="Choose Add or Remove to load the advisor’s email into the form above."
        loading={advisorsLoading}
        loadingLabel="Loading advisors…"
        error={loadError}
        onRetry={() => setReloadKey(value => value + 1)}
        empty={advisors.length ? 'No advisors match these filters.' : 'No advisors were found.'}
        columns={['Advisor', 'GUC email', 'Status', '']}
        template="minmax(240px, 1.4fr) minmax(220px, 1.2fr) minmax(150px, .8fr) minmax(120px, .5fr)"
        rows={rows}/>
    </div>

    {feedback && !feedback.ok && <ErrorDialog message={feedback.message} onClose={() => setFeedback(null)}/>}
  </section>;

  return page;
}

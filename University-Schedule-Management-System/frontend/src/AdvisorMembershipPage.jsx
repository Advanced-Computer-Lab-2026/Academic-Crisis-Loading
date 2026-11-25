import { Directory, PageHead, useEnhanced } from './Enhanced.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SearchBar from './SearchBar.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advisor-membership.css';

const normalizeEmail = value => String(value || '').trim().toLowerCase();

export default function AdvisorMembershipPage({ base, token, user, embedded = false, onMembershipChange }) {
  const enhanced = useEnhanced();
  const [advisors, setAdvisors] = useState([]);
  const [query, setQuery] = useState('');
  const [advisorsLoading, setAdvisorsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [busyEmail, setBusyEmail] = useState('');
  const [confirmation, setConfirmation] = useState(null); // { advisor, adding }
  const [feedback, setFeedback] = useState(null);
  const mounted = useRef(false);
  const actionPending = useRef(false);
  const api = String(base || '').replace(/\/$/, '');
  const dismissSuccess = useCallback(() => setFeedback(current => current?.ok ? null : current), []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setAdvisorsLoading(true);
    setLoadError('');
    async function loadAdvisors() {
      try {
        const response = await fetch(`${api}/api/users`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Could not load advisors.');
        if (!controller.signal.aborted) setAdvisors((data.users || []).filter(item => String(item.role || '').toLowerCase() === 'advisor'));
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message || 'Could not load advisors.');
      } finally { if (!controller.signal.aborted) setAdvisorsLoading(false); }
    }
    loadAdvisors();
    return () => controller.abort();
  }, [api, token, reloadKey]);

  const name = item => item.fullName || item.name || item.email || 'Advisor';
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return advisors.filter(item => !q || [item.fullName, item.name, item.email].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => name(a).localeCompare(name(b)));
  }, [query, advisors]);

  async function changeMembership(selected, adding) {
    if (actionPending.current) return;
    actionPending.current = true;
    const email = normalizeEmail(selected.email);
    setBusyEmail(email);
    setFeedback(null);
    try {
      const params = !adding && user?.email ? `?${new URLSearchParams({ viewerEmail: user.email })}` : '';
      const response = await fetch(`${api}/api/advisors${params}`, {
        method: adding ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ email })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update advisor membership.');
      if (!mounted.current) return;
      const next = typeof data.advisor?.isAdvisingAdvisor === 'boolean' ? data.advisor.isAdvisingAdvisor : adding;
      setAdvisors(list => list.map(item => normalizeEmail(item.email) === email ? { ...item, isAdvisingAdvisor: next } : item));
      onMembershipChange?.();
      setFeedback({ ok: true, message: `${name(selected)} has been ${adding ? 'added to' : 'removed from'} the advising system.` });
    } catch (error) {
      if (mounted.current) {
        setFeedback({ ok: false, message: error.message });
        if (error.message.includes('already')) setReloadKey(value => value + 1);
      }
    } finally {
      actionPending.current = false;
      if (mounted.current) setBusyEmail('');
    }
  }

  const successToast = feedback?.ok ? <LoginSuccessToast key={feedback.message} message={feedback.message} onDismiss={dismissSuccess} dismissLabel="Dismiss advisor membership notification"/> : null;
  const busy = busyEmail !== '';
  const memberOf = item => typeof item.isAdvisingAdvisor === 'boolean' ? item.isAdvisingAdvisor : null;
  const confirmDialog = confirmation !== null && <AccountStatusConfirmation
      message={`Are you sure you want to ${confirmation.adding ? 'add' : 'remove'} ${name(confirmation.advisor)} ${confirmation.adding ? 'to' : 'from'} the advising system?`}
      dismissLabel="Close advisor confirmation" onCancel={() => setConfirmation(null)}
      onConfirm={() => { const { advisor, adding } = confirmation; setConfirmation(null); changeMembership(advisor, adding); }}/>;

  if (enhanced) return <section className="eh-page advisor-membership-page">
    {successToast && createPortal(successToast, document.body)}
    {confirmDialog}
    <SearchBar value={query} onChange={setQuery} ariaLabel="Search advisors" placeholder="Search by advisor name or GUC email"/>
    <Directory label="Advisors" head={`${visible.length} ${visible.length === 1 ? 'advisor' : 'advisors'}`} loading={advisorsLoading} loadingLabel="Loading advisors…" error={loadError} onRetry={() => setReloadKey(value => value + 1)}
      empty={advisors.length ? 'No advisors match your search.' : 'No advisors were found.'} columns={['Advisor', 'GUC email', 'Status', 'Actions']} template="minmax(230px, 1.3fr) minmax(220px, 1.2fr) minmax(130px, .7fr) minmax(190px, .9fr)"
      rows={visible.map(item => { const member = memberOf(item); return { id: item.id || item.email, name: name(item), sub: item.email, cells: [item.email], badge: [member === true ? 'Assigned' : member === false ? 'Not assigned' : 'Unknown', member === true ? 'green' : member === false ? 'amber' : 'neutral'],
        extra: <span className="eh-row-actions">
          <button type="button" className="eh-approve" disabled={busy || member === true} aria-label={`Add ${name(item)} to the advising system`} onClick={() => setConfirmation({ advisor: item, adding: true })}>Add</button>
          <button type="button" className="eh-reject" disabled={busy || member === false} aria-label={`Remove ${name(item)} from the advising system`} onClick={() => setConfirmation({ advisor: item, adding: false })}>Remove</button>
        </span> }; })}/>
    {feedback && !feedback.ok && <ErrorDialog message={feedback.message} onClose={() => setFeedback(null)}/>}
  </section>;

  return <section className="feature-view advisor-membership-page">
    {!embedded && <div className="feature-view-head"><div><h1>Advisor membership</h1></div></div>}
    {embedded && successToast ? createPortal(successToast, document.body) : successToast}
    {confirmation !== null && <AccountStatusConfirmation
      message={`Are you sure you want to ${confirmation.adding ? 'add' : 'remove'} ${name(confirmation.advisor)} ${confirmation.adding ? 'to' : 'from'} the advising system?`}
      dismissLabel="Close advisor confirmation" onCancel={() => setConfirmation(null)}
      onConfirm={() => { const { advisor, adding } = confirmation; setConfirmation(null); changeMembership(advisor, adding); }}
    />}

    <div className="ssl-search gp-form sb-host">
      <SearchBar value={query} onChange={setQuery} ariaLabel="Search advisors" placeholder="Search by advisor name or GUC email" />
    </div>

    <div className="ssl-layout">
      <div className="ssl-results">
        <div className="gp-summary">
          <b>Results</b>
          <span role="status">{advisorsLoading ? 'Loading advisors…' : `${visible.length} ${visible.length === 1 ? 'advisor' : 'advisors'}`}</span>
        </div>
        {feedback && !feedback.ok && <div className="notice error-notice advisor-membership-action-error" role="alert">{feedback.message}</div>}
        {loadError ? (
          <div className="notice error-notice" role="alert">{loadError}<button type="button" onClick={() => setReloadKey(value => value + 1)}>Try again</button></div>
        ) : !advisorsLoading && visible.length === 0 ? (
          <div className="gp-empty">{advisors.length ? 'No advisors match your search.' : 'No advisors were found.'}</div>
        ) : (
          <div className="data-table-wrap ssl-scroll">
            <table className="data-table gp-table">
              <thead><tr><th>Advisor</th><th className="ssl-extra">GUC email</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {visible.map(item => {
                  const member = typeof item.isAdvisingAdvisor === 'boolean' ? item.isAdvisingAdvisor : null;
                  const rowBusy = normalizeEmail(item.email) === busyEmail;
                  return <tr key={item.id || item.email} aria-busy={rowBusy}>
                    <td>{name(item)}</td>
                    <td className="ssl-extra">{item.email}</td>
                    <td><span className={`advisor-membership-badge ${member === true ? 'is-member' : 'is-not-member'}`}><span aria-hidden="true"/>{member === true ? 'Assigned' : member === false ? 'Not assigned' : 'Unknown'}</span></td>
                    <td><div className="advisor-membership-buttons">
                      <button type="button" className="advisor-membership-add" disabled={busy || member === true} aria-label={`Add ${name(item)} to the advising system`} onClick={() => setConfirmation({ advisor: item, adding: true })}>Add</button>
                      <button type="button" className="advisor-membership-remove" disabled={busy || member === false} aria-label={`Remove ${name(item)} from the advising system`} onClick={() => setConfirmation({ advisor: item, adding: false })}>Remove</button>
                    </div></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  </section>;
}
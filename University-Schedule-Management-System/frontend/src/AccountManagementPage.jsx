import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeRole, roleNames } from './features.js';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './account-management.css';

const userKey = user => user.id || user._id || user.email;
const accountActive = user => typeof user.isActive === 'boolean' ? user.isActive
  : user.accountStatus === 'active' ? true : user.accountStatus === 'inactive' ? false : null;

export default function AccountManagementPage({ base, token }) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [pending, setPending] = useState({});
  const [reload, setReload] = useState(0);
  const pendingIds = useRef(new Set());
  const mounted = useRef(false);
  const api = String(base || '').replace(/\/$/, '');
  const dismissSuccess = useCallback(() => setFeedback(current => current?.ok ? null : current), []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    async function loadUsers() {
      try {
        const response = await fetch(`${api}/api/users`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load accounts.');
        if (!Array.isArray(data.users)) throw new Error('Could not load accounts.');
        if (!controller.signal.aborted) setUsers(data.users);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadUsers();
    return () => controller.abort();
  }, [api, token, reload]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter(user => (!query || [user.fullName, user.name, user.email, user.studentId, user.id]
      .some(value => String(value || '').toLowerCase().includes(query)))
      && (!status || accountActive(user) === (status === 'active')));
  }, [users, search, status]);

  async function updateStatus(user, isActive) {
    const id = userKey(user);
    if (!id || pendingIds.current.has(id) || accountActive(user) === null || accountActive(user) === isActive) return;
    pendingIds.current.add(id);
    setPending(current => ({ ...current, [id]: true }));
    setFeedback(null);
    try {
      const response = await fetch(`${api}/api/users/${encodeURIComponent(id)}/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ isActive })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update this account.');
      if (!mounted.current) return;
      setUsers(current => current.map(item => userKey(item) === id
        ? { ...item, ...data.user, isActive: typeof data.user?.isActive === 'boolean' ? data.user.isActive : isActive }
        : item));
      setFeedback({ ok: true, message: `${user.fullName || user.name || user.email}'s account has been ${isActive ? 'activated' : 'deactivated'}.` });
    } catch (error) {
      if (mounted.current) setFeedback({ ok: false, message: error.message });
    } finally {
      pendingIds.current.delete(id);
      if (mounted.current) setPending(current => { const next = { ...current }; delete next[id]; return next; });
    }
  }

  return <section className="feature-view account-management-page">
    <div className="feature-view-head"><div><h1>Activate/deactivate account</h1></div></div>
    {feedback?.ok && <LoginSuccessToast key={feedback.message} message={feedback.message} onDismiss={dismissSuccess} dismissLabel="Dismiss account notification" />}
    {confirmation && <AccountStatusConfirmation isActive={confirmation.isActive}
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { setConfirmation(null); updateStatus(confirmation.user, confirmation.isActive); }} />}

    <section className="account-management-card" aria-label="User accounts">
      <div className="account-management-toolbar">
        <label className="student-search account-management-search">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5" strokeLinecap="round"/></svg>
          <input type="search" aria-label="Search accounts" placeholder="Search by email, full name or student ID" value={search} onChange={event => setSearch(event.target.value)}/>
        </label>
        <label className="account-management-status-filter">
          <span className="header-sr-only">Filter by status</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8v7l-4 2v-9Z"/></svg>
          <select data-native-select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">All accounts</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>

      <div className="account-management-count" role="status" aria-live="polite">{loading ? 'Loading accounts…' : loadError ? 'Accounts unavailable' : `${filtered.length} user${filtered.length === 1 ? '' : 's'}`}</div>
      {feedback && !feedback.ok && <div className="notice error-notice" role="alert">{feedback.message}</div>}

      {loadError ? <div className="account-management-empty" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>
        : <div className="account-management-table-wrap" tabIndex="0" role="region" aria-label="User accounts table" aria-busy={loading}>
          <table className="account-management-table">
            <thead><tr><th scope="col">Full name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {!loading && filtered.map(user => {
                const id = userKey(user);
                const active = accountActive(user);
                const busy = Boolean(pending[id]);
                const name = user.fullName || user.name || user.email || 'User';
                return <tr key={id} aria-busy={busy}>
                  <td><div className="account-management-identity"><b className="account-management-name">{name}</b>{user.studentId && <span className="account-management-student-id">{user.studentId}</span>}</div></td>
                  <td>{user.email || '—'}</td>
                  <td><span className="account-management-role">{roleNames[normalizeRole(user.role)] || user.role || '—'}</span></td>
                  <td><span className={`account-management-badge ${active === null ? 'is-unknown' : active ? 'is-active' : 'is-inactive'}`}><span aria-hidden="true"/>{active === null ? 'Unavailable' : active ? 'Active' : 'Inactive'}</span></td>
                  <td><div className="account-management-actions">
                    <button type="button" className="account-activate" disabled={busy || active !== false || !id} aria-label={`Activate ${name}`} onClick={() => setConfirmation({ user, isActive: true })}>Activate</button>
                    <button type="button" className="account-deactivate" disabled={busy || active !== true || !id} aria-label={`Deactivate ${name}`} onClick={() => setConfirmation({ user, isActive: false })}>Deactivate</button>
                  </div></td>
                </tr>;
              })}
              {(loading || !filtered.length) && <tr><td colSpan="5" className="account-management-empty">{loading ? 'Loading accounts…' : users.length ? 'No accounts match your search or status filter.' : 'No accounts available.'}</td></tr>}
            </tbody>
          </table>
        </div>}
    </section>
  </section>;
}

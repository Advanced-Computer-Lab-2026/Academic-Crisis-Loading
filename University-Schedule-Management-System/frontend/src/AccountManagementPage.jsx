import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeRole, roleNames } from './features.js';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './account-management.css';
import PageTitleBack from './PageTitleBack.jsx';

const userKey = user => user.id || user._id || user.email;
const accountActive = user => typeof user.isActive === 'boolean' ? user.isActive
  : user.accountStatus === 'active' ? true : user.accountStatus === 'inactive' ? false : null;
const initials = user => String(user.fullName || user.name || user.email || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

export default function AccountManagementPage({ base, token, onBackToDashboard }) {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState('name');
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
      && (!status || accountActive(user) === (status === 'active'))
      && (!role || normalizeRole(user.role) === role))
      .sort((a, b) => {
        const left = sort === 'email' ? a.email || '' : a.fullName || a.name || a.email || '';
        const right = sort === 'email' ? b.email || '' : b.fullName || b.name || b.email || '';
        return String(left).localeCompare(String(right), undefined, {numeric: true, sensitivity: 'base'});
      });
  }, [users, search, status, role, sort]);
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
    <div className="feature-view-head"><div><PageTitleBack onBack={onBackToDashboard}><h1>Accounts' Management</h1></PageTitleBack></div></div>
    {feedback?.ok && <LoginSuccessToast key={feedback.message} message={feedback.message} onDismiss={dismissSuccess} dismissLabel="Dismiss account notification" />}
    {confirmation && <AccountStatusConfirmation isActive={confirmation.isActive}
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { setConfirmation(null); updateStatus(confirmation.user, confirmation.isActive); }} />}

    <SearchBar value={search} onChange={setSearch} ariaLabel="Search accounts" placeholder="Search by student ID, full name or GUC email" activeCount={(status ? 1 : 0) + (role ? 1 : 0)} filterIconOnly>
      <label className="form-field"><span>Account status</span>
        <select data-native-select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">All accounts</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </label>
      <label className="form-field"><span>Role</span>
        <select data-native-select value={role} onChange={event => setRole(event.target.value)}>
          <option value="">All roles</option>
          {Object.entries(roleNames).sort(([, a], [, b]) => a.localeCompare(b)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <ClearButton className="secondary-button" disabled={!status && !role} onClear={() => { setStatus(''); setRole(''); }}>Clear</ClearButton>
    </SearchBar>

    {feedback && !feedback.ok && <div className="notice error-notice account-management-error" role="alert">{feedback.message}</div>}
    <div className="account-management-layout">
      <section className="account-management-list-card" aria-label="User accounts">
        <div className="account-management-list-head">
          <h2 role="status" aria-live="polite">{loading ? 'Loading accounts…' : loadError ? 'Accounts unavailable' : `${filtered.length} ${filtered.length === 1 ? 'account' : 'accounts'}`}</h2>
          <label className="account-management-sort"><span className="account-management-sr">Sort accounts</span><select data-native-select value={sort} onChange={event => setSort(event.target.value)}><option value="name">Sort: Name</option><option value="email">Sort: Email</option></select></label>
        </div>
        {loadError ? <div className="account-management-empty" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>
          : loading ? <ListSkeleton inset rows={6} label="Loading accounts…"/>
            : !filtered.length ? <p className="account-management-empty">{users.length ? 'No accounts match your search or status filter.' : 'No accounts available.'}</p>
              : <div className="account-management-list-table">
                <div className="account-management-columns" aria-hidden="true"><span>Full name</span><span>Email</span><span>Role</span><span>Account status</span><span>Actions</span></div>
                <div className="account-management-rows">
                  {filtered.map(user => {
                    const id = String(userKey(user));
                    const active = accountActive(user);
                    const name = user.fullName || user.name || user.email || 'User';
                    const busy = Boolean(pending[id]);
                    return <div key={id} className="account-management-row" aria-busy={busy}>
                      <span className="account-management-person"><span className="account-management-avatar" aria-hidden="true">{initials(user)}</span><span className="account-management-person-copy"><b>{name}</b>{user.studentId && <small>{user.studentId}</small>}</span></span>
                      <span className="account-management-cell">{user.email || '—'}</span>
                      <span className="account-management-cell"><span className="account-management-role">{roleNames[normalizeRole(user.role)] || user.role || '—'}</span></span>
                      <span className={`account-management-badge ${active === null ? 'is-unknown' : active ? 'is-active' : 'is-inactive'}`}><span aria-hidden="true"/>{active === null ? 'Unavailable' : active ? 'Active' : 'Inactive'}</span>
                      <span className="account-management-actions">
                        <button type="button" className="account-activate" disabled={busy || active !== false || !id} aria-label={`Activate ${name}`} onClick={() => setConfirmation({user, isActive: true})}>Activate</button>
                        <button type="button" className="account-deactivate" disabled={busy || active !== true || !id} aria-label={`Deactivate ${name}`} onClick={() => setConfirmation({user, isActive: false})}>Deactivate</button>
                      </span>
                    </div>;
                  })}
                </div>
              </div>}
      </section>
    </div>
  </section>;
}

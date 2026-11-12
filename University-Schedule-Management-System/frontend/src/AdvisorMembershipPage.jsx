import {useCallback, useEffect, useMemo, useState} from 'react';

const FILTERS = [
  {id: 'all', label: 'All advisors'},
  {id: 'in', label: 'In advising system'},
  {id: 'out', label: 'Not in advising system'},
];

async function api(base, token, path, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(options.body ? {'Content-Type': 'application/json'} : {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || data.error || `Request failed (${response.status})`);
  return data;
}

const initials = (name) => (name || '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

// One lookup list of every advisor. Search it, then add or remove an advisor straight from the row.
export default function AdvisorMembershipPage({base, token, user}) {
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      const d = await api(base, token, '/api/users');
      setAdvisors((d.users || [])
        .filter((u) => String(u.role || '').toLowerCase() === 'advisor')
        .map((u) => ({
          email: u.email,
          name: u.fullName || u.name || u.email,
          member: u.isAdvisingAdvisor !== false,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return advisors.filter((a) =>
      (!t || a.name.toLowerCase().includes(t) || a.email.toLowerCase().includes(t))
      && (filter === 'all' || (filter === 'in' ? a.member : !a.member)));
  }, [advisors, q, filter]);

  const memberCount = advisors.filter((a) => a.member).length;

  async function change(a) {
    if (a.member && !window.confirm(`Remove ${a.name} from the advising system?`)) return;
    setBusy(a.email);
    setFlash(null);
    try {
      if (a.member) {
        const query = user?.email ? `?viewerEmail=${encodeURIComponent(user.email)}` : '';
        await api(base, token, `/api/advisors${query}`, {method: 'DELETE', body: JSON.stringify({email: a.email})});
        setFlash({kind: 'success', text: `${a.name} is successfully removed from the advising system.`});
      } else {
        await api(base, token, '/api/advisors', {method: 'POST', body: JSON.stringify({email: a.email})});
        setFlash({kind: 'success', text: `${a.name} is successfully added to the advising system.`});
      }
    } catch (e) {
      setFlash({kind: 'error', text: e.message});
    } finally {
      setBusy('');
      await load();
    }
  }

  return (
    <section className="advisor-workflow">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Advisor membership</div>
          <h1>Advisor membership</h1>
          <p>Look up an advisor, then add them to or remove them from the advising system.</p>
        </div>
      </div>

      <section className="student-picker" style={{marginTop: 20}}>
        <label className="student-search">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search advisors" placeholder="Search by advisor name or GUC email" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="swap-tabs" role="tablist" style={{marginBottom: 6}}>
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={filter === f.id}
              className={`swap-tab ${filter === f.id ? 'is-active' : ''}`} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="picker-head" style={{marginTop: 10}}>
          <p>{loading ? 'Loading…' : `${shown.length} of ${advisors.length} advisors · ${memberCount} in the advising system`}</p>
        </div>

        {flash && (
          <div className={`notice ${flash.kind === 'error' ? 'error-notice' : 'success-notice'}`} role={flash.kind === 'error' ? 'alert' : 'status'} style={{margin: '12px 0'}}>
            <span className="notice-icon">{flash.kind === 'error' ? '!' : '✓'}</span><div><b>{flash.text}</b></div>
          </div>
        )}

        {error ? (
          <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>
        ) : shown.length ? (
          <div className="student-list" style={{maxHeight: 520}}>
            {shown.map((a) => (
              <div key={a.email} className="student-row">
                <span className="student-avatar">{initials(a.name)}</span>
                <span className="student-row-info"><b>{a.name}</b><small>{a.email}</small></span>
                <span className={`assignment-indicator ${a.member ? 'assigned' : ''}`}>{a.member ? 'In advising system' : 'Not in system'}</span>
                <button type="button" disabled={busy === a.email}
                  className={`swap-btn ${a.member ? 'swap-btn-danger' : 'swap-btn-primary'}`}
                  style={{flex: 'none', minWidth: 84}} onClick={() => change(a)}>
                  {busy === a.email ? 'Please wait…' : a.member ? 'Remove' : 'Add'}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="workflow-state">{loading ? 'Loading advisors…' : 'No advisors match your search.'}</div>
        )}
      </section>
    </section>
  );
}
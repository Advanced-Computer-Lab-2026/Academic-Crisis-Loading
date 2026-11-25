import { useEffect, useMemo, useRef, useState } from 'react';
import { roleNames } from './features.js';
import NotificationDetailsDialog from './NotificationDetailsDialog.jsx';
import OverviewDashboard from './OverviewDashboard.jsx';
import './workspace-feedback.css';

// Rule 18: statistics, then shortcuts, then recent notifications.
// Rule 8: statistics live only here. Rule 9: 2-3 shortcuts only.
const SHORTCUTS = {
  'normal-student': [/swap/i, /schedule/i, /registered/i],
  'advising-student': [/slot/i, /schedule/i, /wallet/i],
  advisor: [/advising student list|advisee/i, /schedule/i, /graduation|request/i],
  coordinator: [/pending-work/i, /student/i, /graduation/i],
  administrator: [/account/i, /student/i, /course|catalogue/i]
};

function Icon({ title }) {
  let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
  if (/notification/i.test(title)) path = <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>;
  else if (/swap/i.test(title)) path = <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>;
  else if (/wallet|payment|financial|credit|balance|extra.hours/i.test(title)) path = <><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M17 13h4v4h-4a2 2 0 0 1 0-4Z"/></>;
  else if (/pending/i.test(title)) path = <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>;
  else if (/graduation/i.test(title)) path = <path d="m2 9 10-5 10 5-10 5ZM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>;
  else if (/^courses & terms$/i.test(title)) path = <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/>;
  else if (/schedule|calendar|slot|preference|term/i.test(title)) path = <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/></>;
  else if (/^deactivated/i.test(title)) path = <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0M17 9l4.5 4.5M21.5 9 17 13.5"/></>;
  else if (/^active/i.test(title)) path = <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0M16.5 11l2 2 4-4"/></>;
  else if (/without advisor/i.test(title)) path = <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20.5a6.5 6.5 0 0 1 13 0M18.8 7.5v5M18.8 16h.01"/></>;
  else if (/accounts.? management/i.test(title)) path = <><circle cx="9.5" cy="7.5" r="3.8" /><path d="M2.5 20.5a7 7 0 0 1 8.6-6.8" /><path d="m17.2 12.2 4.3 1.6v3c0 2.6-1.8 4.3-4.3 5.2-2.5-.9-4.3-2.6-4.3-5.2v-3Z" /></>;
  else if (/student|advisor|advising|account|active|deactivated/i.test(title)) path = <><circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-4-5.65"/></>;
  else if (/course|offering|catalogue|credit/i.test(title)) path = <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/>;
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
}

const css = `
.dash{display:grid;gap:20px}
.dash h2{margin:0;font-size:1.05rem;color:var(--md-on-surface)}
.dash-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px}
.dash-stat,.dash-card{background:var(--md-surface-c);border:1px solid var(--md-outline-v);border-radius:var(--md-radius-card)}
.dash{--c0-bg:var(--status-blue-bg);--c0-on:var(--status-blue-text);--c0-ac:var(--status-blue-bar);--c1-bg:var(--status-green-bg);--c1-on:var(--status-green-text);--c1-ac:var(--status-green-bar);--c2-bg:var(--status-amber-bg);--c2-on:var(--status-amber-text);--c2-ac:var(--status-amber-bar);--c3-bg:var(--status-red-bg);--c3-on:var(--status-red-text);--c3-ac:var(--status-red-bar);--c4-bg:var(--status-violet-bg);--c4-on:var(--status-violet-text);--c4-ac:var(--status-violet-bar)}
.a0{--ac:var(--c0-ac);--acc:var(--c0-bg);--on:var(--c0-on)}
.a1{--ac:var(--c1-ac);--acc:var(--c1-bg);--on:var(--c1-on)}
.a2{--ac:var(--c2-ac);--acc:var(--c2-bg);--on:var(--c2-on)}
.a3{--ac:var(--c3-ac);--acc:var(--c3-bg);--on:var(--c3-on)}
.a4{--ac:var(--c4-ac);--acc:var(--c4-bg);--on:var(--c4-on)}
.dash-stat{padding:9px 12px;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:2px 12px;border:0}
.dash-stat.dash-card{background:var(--acc)}
.dash-ico{grid-row:span 3;width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:color-mix(in srgb,var(--md-surface) 62%,transparent);color:var(--on)}
.dash-stat span{color:var(--on);opacity:.85;font-size:.78rem;line-height:1.2}
.dash-stat b{font-size:1.25rem;color:var(--on)}
.dash-stat small{grid-column:2;color:var(--on);opacity:.75;font-size:.72rem;line-height:1.2}
.dash-card{padding:16px;display:grid;gap:12px}
.overview-hero{border-radius:var(--md-radius-card,15px)}.overview-hero h1{margin:8px 0 6px;overflow-wrap:anywhere;font:700 1.625rem/1.35 Manrope,sans-serif;color:inherit}
.dash-bars{display:grid;gap:8px}
.dash-bar{display:grid;grid-template-columns:130px 1fr 40px;align-items:center;gap:10px;font-size:.85rem;color:var(--md-on-surface-v)}
.dash-bar i{display:block;height:10px;border-radius:6px;background:color-mix(in srgb,var(--ac) 45%,var(--md-surface));min-width:3px}
.dash-shortcuts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.dash-shortcut{all:unset;box-sizing:border-box;cursor:pointer;padding:16px;border-radius:var(--md-radius-card);background:var(--acc);color:var(--on);font-weight:600;display:flex;align-items:center;gap:12px;transition:transform .15s,box-shadow .15s}
.dash-shortcut.a0,.dash-shortcut.a1,.dash-shortcut.a2{--acc:var(--violet-200);--on:var(--violet-800);--ac:var(--violet-600)}
:root[data-theme="dark"] .dash-shortcut.a0,:root[data-theme="dark"] .dash-shortcut.a1,:root[data-theme="dark"] .dash-shortcut.a2{--acc:var(--md-primary-c);--on:var(--md-on-primary-c);--ac:var(--md-primary)}
.dash-shortcut .dash-ico{width:44px;height:44px}
.dash-shortcut em{margin-left:auto;font-style:normal;color:var(--on);opacity:.7}
.dash-shortcut:hover,.dash-shortcut:focus-visible{transform:translateY(-2px);box-shadow:0 6px 16px color-mix(in srgb,var(--ac) 28%,transparent)}
.dash-notes{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.dash-note{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:grid;gap:2px;padding:10px 12px;border-radius:10px;background:var(--md-surface-ch);border-left:3px solid transparent;transition:background .15s}
.dash-note.unread{border-left-color:var(--md-primary);background:var(--md-primary-c)}
.dash-note.is-read{background:var(--t-card);border:1px solid var(--md-outline-v);gap:6px}
.dash-note.is-read:hover,.dash-note.is-read:focus-visible{background:var(--t-inset)}
.dash-note-read-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dash-note-read-head .dash-note-type{font-size:.7rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.dash-note-read-head time{font-size:.7rem;color:var(--md-on-surface-v)}
.dash-note:hover,.dash-note:focus-visible{background:var(--c0-bg)}
.dash-note b{color:var(--md-on-surface)}
.dash-note span,.dash-note small{color:var(--md-on-surface-v)}
.dash-card h2{display:flex;align-items:center;gap:8px}
.dash-card h2 svg{color:var(--c0-ac)}
.dash-note small,.dash-empty{color:var(--md-on-surface-v)}
.dash-link{all:unset;cursor:pointer;color:var(--c0-ac);font-weight:600;justify-self:start}
.dash-swap-chart{gap:16px}
.dash-swap-chart p{margin:0;color:var(--md-on-surface-v);font-size:.875rem}
.dash-swap-track{display:flex;overflow:hidden;height:18px;border-radius:999px;background:var(--md-surface-ch)}
.dash-swap-segment{height:100%;min-width:0}
.dash-swap-legend{display:flex;flex-wrap:wrap;gap:12px 22px;margin:0;padding:0;list-style:none;color:var(--md-on-surface);font-size:.8125rem}
.dash-swap-legend li{display:flex;align-items:center;gap:7px}
.dash-swap-dot{width:11px;height:11px;border-radius:3px}
`;

const SWAP_OUTCOMES = [
  { key: 'Completed', tone: 'green', color: 'var(--status-green-bar)' },
  { key: 'Withdrawn', tone: 'red', color: 'var(--status-red-bar)' },
  { key: 'Expired', tone: 'amber', color: 'var(--status-amber-bar)' },
  { key: 'Open', tone: 'violet', color: 'var(--status-violet-bar)' }
];

const fmtTime = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); };

export default function OverviewPage({ user, role, features, onNavigate, base, token }) {
  const [stats, setStats] = useState([]);
  const [swapRequests, setSwapRequests] = useState(null);
  const [notes, setNotes] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [noteError, setNoteError] = useState('');
  const notesRef = useRef(null);
  const name = user.fullName || user.name || 'Your account';
  const accountType = roleNames[role] || 'University account';
  const userId = user.id || user._id || user.studentId || user.email || '';

  useEffect(() => {
    const controller = new AbortController();
    const root = base.replace(/\/$/, '');
    const get = path => fetch(`${root}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal })
      .then(r => { if (!r.ok) throw Error('failed'); return r.json(); });
    const list = (data, key) => (Array.isArray(data?.[key]) ? data[key] : null);
    const count = (items, test) => (items ? items.filter(test).length : null);
    const phaseOf = st => (/process/i.test(st) ? 'processed' : /ready/i.test(st) ? 'ready' : 'draft');
    const statusOf = x => String(x?.scheduleStatus || x?.workflowStatus || '').trim();
    const hasValue = v => !!v && !/^(none|-|—)$/i.test(String(v).trim());

    const jobs = { notifications: get(`/api/notifications?${new URLSearchParams({ userId })}`) };
    if (role === 'normal-student') { jobs.open = get('/api/schedule-swap/requests/open'); jobs.mine = get('/api/schedule-swap/requests/mine'); }
    if (role === 'normal-student' || role === 'advising-student') jobs.courses = get('/api/registered-courses');
    if (role === 'advising-student') jobs.wallet = get(`/api/wallet?${new URLSearchParams({ studentEmail: user.email || '' })}`);
    if (role === 'advisor') jobs.advisees = get('/api/advisors/students?advisor=me');
    if (role === 'coordinator') jobs.pending = get('/api/coordinator/pending-work');
    if (role === 'administrator') { jobs.users = get('/api/users'); jobs.students = get('/api/students'); }

    const keys = Object.keys(jobs);
    Promise.allSettled(keys.map(k => jobs[k])).then(results => {
      if (controller.signal.aborted) return;
      const d = {};
      keys.forEach((k, i) => { d[k] = results[i].status === 'fulfilled' ? results[i].value : null; });
      const items = list(d.notifications, 'notifications');
      setNotes(items ? items.slice(0, 3) : []);
      const unread = d.notifications ? (Number.isSafeInteger(d.notifications.unreadCount) ? d.notifications.unreadCount : count(items, n => !n.isRead)) : null;
      const out = [];
      if (role === 'normal-student') {
        const mine = list(d.mine, 'requests');
        setSwapRequests(mine ? mine.filter(request => request.role === 'requester') : false);
        out.push({ label: 'Open swap requests', value: list(d.open, 'requests')?.length ?? null, chart: true });
        out.push({ label: 'My swap requests', value: list(d.mine, 'requests')?.length ?? null, chart: true });
      }
      if (d.courses !== undefined) {
        out.push({ label: 'Registered courses', value: list(d.courses, 'courses')?.length ?? null, chart: true });
        out.push({ label: 'Credit hours', value: d.courses?.totalCreditHours ?? null, chart: true });
      }
      if (d.wallet !== undefined) out.push({ label: 'Wallet balance (EGP)', value: (d.wallet?.wallet || d.wallet)?.balance ?? null });
      if (d.advisees !== undefined) {
        const a = list(d.advisees, 'students');
        out.push({ label: 'Schedules to build', value: count(a, x => phaseOf(statusOf(x)) === 'draft'), chart: true });
        out.push({ label: 'Ready to process', value: count(a, x => phaseOf(statusOf(x)) === 'ready'), chart: true });
        out.push({ label: 'Processed', value: count(a, x => phaseOf(statusOf(x)) === 'processed'), chart: true });
        out.push({ label: 'Pending requests', value: count(a, x => hasValue(x.pendingRequestType)), chart: true });
      }
      if (d.pending !== undefined) {
        // Same figures as the stat cards on the Pending-work dashboard (/api/coordinator/pending-work totals).
        const t = d.pending?.totals;
        out.push({ label: 'Students', value: t?.students ?? null, chart: true, note: t ? `${t.advising} advising · ${t.normal} normal` : '' });
        out.push({ label: 'Open', value: t?.open ?? null, chart: true, note: 'work still in progress' });
        out.push({ label: 'Completed', value: t?.completed ?? null, chart: true, note: 'nothing pending' });
        out.push({ label: 'Blocked', value: t?.blocked ?? null, chart: true, note: 'have a blocking step' });
        out.push({ label: 'Awaiting action', value: t?.awaitingRequests ?? null, chart: true, note: t ? `${t.studentsWithRequests} students` : '' });
      }
      if (d.users !== undefined) {
        const u = list(d.users, 'users');
        out.push({ label: 'Deactivated accounts', value: count(u, x => x.isActive === false), chart: true });
        out.push({ label: 'Active accounts', value: count(u, x => x.isActive !== false), chart: true });
      }
      if (d.students !== undefined) {
        const st = list(d.students, 'students');
        out.push({ label: 'Students without advisor', value: count(st, x => !x.assignedAdvisor), chart: true });
      }
      setStats(out);
    });
    return () => controller.abort();
  }, [base, token, role, userId, user.email]);

  const selected = notes?.find(n => n.id === selectedId) || null;
  async function markRead(n) {
    if (busy || n.isRead) return;
    setBusy(true); setNoteError('');
    try {
      const r = await fetch(`${base.replace(/\/$/, '')}/api/notifications/${n.id}/read`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ userId })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.message || 'We could not mark that notification as read.');
      const updated = data.notification || { ...n, isRead: true, readAt: new Date().toISOString() };
      setNotes(items => items.map(x => (x.id === n.id ? updated : x)));
      setStats(items => items.map(x => (x.label === 'Unread notifications' && Number.isFinite(x.value) ? { ...x, value: Math.max(0, x.value - 1) } : x)));
    } catch (e) { setNoteError(e.message); } finally { setBusy(false); }
  }

  const shortcuts = useMemo(() => {
    const pool = features.filter(f => String(f.id) !== '4' && !['unavailable', 'indirect'].includes(f.status));
    const picked = [];
    (SHORTCUTS[role] || []).forEach(re => { const hit = pool.find(f => re.test(f.title) && !picked.includes(f)); if (hit) picked.push(hit); });
    if (role === 'administrator') {
      const courses = pool.find(f => String(f.id) === '19' || /course catalogue/i.test(f.title));
      if (courses) {
        const index = picked.findIndex(f => /course|catalogue/i.test(f.title));
        const shortcut = { ...courses, title: 'Courses & Terms' };
        if (index >= 0) picked[index] = shortcut;
        else picked.push(shortcut);
      }
      const directory = picked.findIndex(f => String(f.id) === '6');
      if (directory >= 0) picked[directory] = { ...picked[directory], title: 'Student directory' };
    }
    pool.forEach(f => { if (picked.length < 3 && !picked.includes(f)) picked.push(f); });
    return picked.slice(0, 3);
  }, [features, role]);

  const notificationsFeature = features.find(f => /notification/i.test(f.title));
  const chartRows = stats.filter(s => s.chart && Number.isFinite(Number(s.value)));
  const max = Math.max(1, ...chartRows.map(s => Number(s.value)));

  const initials = name.split(/\s+/).filter(w => !/^(dr|eng|prof)\.?$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const openNote = n => { setNoteError(''); setSelectedId(n.id); };
  const noteDialog = selected && (
    <NotificationDetailsDialog notification={selected} formattedTime={fmtTime(selected.createdAt)} returnFocusRef={notesRef}
      busy={busy} error={noteError} onClose={() => { setSelectedId(null); setNoteError(''); }} onMarkRead={() => markRead(selected)} />
  );

  if (role === 'administrator' || role === 'normal-student') return (
    <OverviewDashboard name={name} initials={initials} accountType={accountType} role={role} stats={stats} swapRequests={swapRequests} swapOutcomes={SWAP_OUTCOMES}
      shortcuts={shortcuts} notes={notes} notesRef={notesRef} notificationsFeature={notificationsFeature} onOpenNote={openNote} onNavigate={onNavigate} formatTime={fmtTime} Icon={Icon}>
      {noteDialog}
    </OverviewDashboard>
  );

  return (
    <section className="overview-page dash" aria-labelledby="overview-title">
      <header className="profile-hero overview-hero">
        <span className="profile-hero-avatar" aria-hidden="true">{initials}</span>
        <div className="profile-hero-identity">
          <span className="overview-profile-kicker">MY ACCOUNT</span>
          <h1 id="overview-title">Welcome, {name}</h1>
          <div className="profile-hero-badges"><span className="profile-role-badge">{accountType}</span></div>
        </div>
        <button type="button" className="overview-profile-link" onClick={() => onNavigate('profile')}>Go to profile</button>
      </header>
      <style>{css}</style>

      <section aria-labelledby="dash-stats-title" className="dash">
        <h2 id="dash-stats-title">Statistics</h2>
        {role !== 'normal-student' && <div className="dash-stats">
          {stats.length === 0 && <p className="dash-empty">Loading…</p>}
          {stats.map((s, i) => <div className={`dash-stat dash-card a${i % 5}`} key={s.label}><span className="dash-ico"><Icon title={s.label}/></span><span>{s.label}</span><b>{s.value ?? '—'}</b>{s.note ? <small>{s.note}</small> : null}</div>)}
        </div>}
        {role === 'normal-student' ? <div className="dash-card dash-swap-chart">
          <h2>Swap requests</h2>
          {swapRequests === null ? <p role="status">Loading swap requests…</p> : swapRequests === false ? <p>Swap requests are unavailable.</p> : <>
            <p>{swapRequests.length ? `Your ${swapRequests.length} ${swapRequests.length === 1 ? 'request' : 'requests'} by status` : 'You have no swap requests yet.'}</p>
            <div className="dash-swap-track" role="img" aria-label={SWAP_OUTCOMES.map(({key}) => `${key}: ${swapRequests.filter(request => request.status === key).length}`).join(', ')}>
              {SWAP_OUTCOMES.map(({key, color}) => { const count = swapRequests.filter(request => request.status === key).length; return count > 0 ? <span key={key} className="dash-swap-segment" style={{background: color, width: `${count / swapRequests.length * 100}%`}} /> : null; })}
            </div>
            <ul className="dash-swap-legend">{SWAP_OUTCOMES.map(({key, color}) => <li key={key}><span className="dash-swap-dot" style={{background: color}} aria-hidden="true" />{key} {swapRequests.filter(request => request.status === key).length}</li>)}</ul>
          </>}
        </div> : chartRows.length > 1 && (
          <div className="dash-card dash-bars" role="img" aria-label="Bar chart of the statistics above">
            {chartRows.map((s, i) => (
              <div className={`dash-bar a${i % 5}`} key={s.label}><span>{s.label}</span><i style={{ width: `${(Number(s.value) / max) * 100}%` }} /><b>{s.value}</b></div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="dash-shortcuts-title" className="dash">
        <h2 id="dash-shortcuts-title">Shortcuts</h2>
        <div className="dash-shortcuts">
          {shortcuts.map((f, i) => <button type="button" className={`dash-shortcut a${i % 4}`} key={String(f.id)} onClick={() => onNavigate(String(f.id))}><span className="dash-ico"><Icon title={f.title}/></span>{f.title}<em aria-hidden="true">↗</em></button>)}
        </div>
      </section>

      <section aria-labelledby="dash-notes-title" className="dash-card">
        <h2 id="dash-notes-title"><Icon title="notification"/>Recent notifications</h2>
        {notes === null ? <p className="dash-empty">Loading…</p> : notes.length === 0 ? <p className="dash-empty">No notifications yet.</p> : (
          <ul className="dash-notes" ref={notesRef}>
            {notes.map(n => (
              <li key={n.id}>
                <button type="button" className={`dash-note${n.isRead ? ' is-read' : ' unread'}`} aria-haspopup="dialog" aria-label={`View notification: ${n.title || 'Notification'}`} onClick={() => openNote(n)}>
                  {n.isRead && <span className="dash-note-read-head"><span className="dash-note-type">{(n.type || 'general').replace(/[_-]+/g, ' ')}</span><time dateTime={n.createdAt}>{fmtTime(n.createdAt)}</time></span>}
                  <b>{n.title}</b><span>{n.message}</span><small>{n.isRead ? 'Read · View notification' : fmtTime(n.createdAt)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {notificationsFeature && <button type="button" className="dash-link" onClick={() => onNavigate(String(notificationsFeature.id))}>View all notifications</button>}
      </section>
      {noteDialog}
    </section>
  );
}

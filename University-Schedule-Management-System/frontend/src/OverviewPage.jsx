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

const SHORTCUT_IDS = {
  coordinator: ['6', '111', 'extra-hours-request-history']
};

const SHORTCUT_LABELS = {
  'normal-student': { 31: 'My schedule', 33: 'Registered courses', 34: 'Schedule swap' },
  'advising-student': { 31: 'My schedule', 89: 'Wallet', 119: 'Slot-change request' },
  advisor: { 31: 'Student schedule', 103: 'Advisee requests', 'extra-hours-request-history': 'Extra-hours history' },
  coordinator: { 6: 'Student directory', 111: 'Graduation plans', 'extra-hours-request-history': 'Extra-hours history' },
  administrator: { 10: 'Account management', 6: 'Student directory', 19: 'Courses & terms' }
};

function Icon({ title }) {
  let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
  if (/notification/i.test(title)) path = <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>;
  else if (title === 'done') path = <path d="m5 12.5 4.5 4.5L19 7.5"/>;
  else if (title === 'blocked') path = <><circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/></>;
  else if (title === 'requests') path = <path d="M4 13 6.5 5h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM4 13h5a3 3 0 0 0 6 0h5"/>;
  else if (title === 'undo') path = <path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12H9"/>;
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

const SWAP_OUTCOMES = [
  { key: 'Open', tone: 'violet', icon: 'swap' },
  { key: 'Completed', tone: 'green', icon: 'done' },
  { key: 'Expired', tone: 'blue', icon: 'pending' },
  { key: 'Withdrawn', tone: 'amber', icon: 'undo' }
];

const plural = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;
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
        out.push({ label: 'Registered courses', value: list(d.courses, 'courses')?.length ?? null, chart: true, note: 'in total' });
        out.push({ label: 'Credit hours', icon: 'pending', value: d.courses?.totalCreditHours ?? null, chart: true, note: 'all courses' });
      }
      if (d.wallet !== undefined) out.push({ label: 'Wallet balance', value: (d.wallet?.wallet || d.wallet)?.balance ?? null, note: 'EGP' });
      if (d.advisees !== undefined) {
        const a = list(d.advisees, 'students');
        const note = a ? `of ${plural(a.length, 'student')}` : '';
        out.push({ label: 'Schedules to build', value: count(a, x => phaseOf(statusOf(x)) === 'draft'), chart: true, note });
        out.push({ label: 'Ready to process', icon: 'pending', value: count(a, x => phaseOf(statusOf(x)) === 'ready'), chart: true, note });
        out.push({ label: 'Processed', icon: 'done', value: count(a, x => phaseOf(statusOf(x)) === 'processed'), chart: true, note });
        out.push({ label: 'Pending requests', icon: 'requests', value: count(a, x => hasValue(x.pendingRequestType)), chart: true, note });
      }
      if (d.pending !== undefined) {
        // Same figures as the stat cards on the Pending-work dashboard (/api/coordinator/pending-work totals).
        const t = d.pending?.totals;
        out.push({ label: 'Students', tone: 'blue', value: t?.students ?? null, chart: true, note: t ? `${t.advising} advising · ${t.normal} normal` : '' });
        out.push({ label: 'Open', tone: 'violet', icon: 'pending', value: t?.open ?? null, chart: true, note: 'work still in progress' });
        out.push({ label: 'Completed', icon: 'done', value: t?.completed ?? null, chart: true, note: 'nothing pending' });
        out.push({ label: 'Blocked', icon: 'blocked', value: t?.blocked ?? null, chart: true, note: 'have a blocking step' });
        out.push({ label: 'Awaiting action', icon: 'requests', value: t?.awaitingRequests ?? null, chart: true, note: t ? plural(t.studentsWithRequests, 'student') : '' });
      }
      if (d.users !== undefined) {
        const u = list(d.users, 'users');
        const note = u ? `of ${plural(u.length, 'account')}` : '';
        out.push({ label: 'Deactivated accounts', value: count(u, x => x.isActive === false), chart: true, note });
        out.push({ label: 'Active accounts', value: count(u, x => x.isActive !== false), chart: true, note });
      }
      if (d.students !== undefined) {
        const st = list(d.students, 'students');
        out.push({ label: 'Students without advisor', value: count(st, x => !x.assignedAdvisor), chart: true, note: st ? `of ${plural(st.length, 'student')}` : '' });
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
    if (SHORTCUT_IDS[role]) {
      SHORTCUT_IDS[role].forEach(id => {
        const hit = pool.find(f => String(f.id) === id);
        if (hit) picked.push(hit);
      });
    } else {
      (SHORTCUTS[role] || []).forEach(re => { const hit = pool.find(f => re.test(f.title) && !picked.includes(f)); if (hit) picked.push(hit); });
    }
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
    return picked.slice(0, 3).map(feature => {
      const title = SHORTCUT_LABELS[role]?.[String(feature.id)];
      return title ? { ...feature, title } : feature;
    });
  }, [features, role]);

  const notificationsFeature = features.find(f => /notification/i.test(f.title));

  const openNote = n => { setNoteError(''); setSelectedId(n.id); };
  const noteDialog = selected && (
    <NotificationDetailsDialog notification={selected} formattedTime={fmtTime(selected.createdAt)} returnFocusRef={notesRef}
      busy={busy} error={noteError} onClose={() => { setSelectedId(null); setNoteError(''); }} onMarkRead={() => markRead(selected)} />
  );

  return (
    <OverviewDashboard name={name} accountType={accountType} role={role} stats={stats} swapRequests={swapRequests} swapOutcomes={SWAP_OUTCOMES}
      shortcuts={shortcuts} notes={notes} notesRef={notesRef} notificationsFeature={notificationsFeature} onOpenNote={openNote} onNavigate={onNavigate} formatTime={fmtTime} Icon={Icon}>
      {noteDialog}
    </OverviewDashboard>
  );
}
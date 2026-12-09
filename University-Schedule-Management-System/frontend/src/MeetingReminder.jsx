import { useCallback, useEffect, useState } from 'react';

/*
 * "Incoming meeting" banner (like a FaceTime call). From 5 minutes before an ACCEPTED meeting until it ends, a slim
 * see-through bar slides in at the top right: who it is with, the time and a live countdown, then Close and Join now.
 * Works for advisors and advising students. Closing it hides it for that meeting (and again only if the time changes).
 *
 * Rendered once in App.jsx:  <MeetingReminder base={base} token={token} role={role} />
 */
const EARLY_MS = 5 * 60 * 1000; // show this long before the start
const POLL_MS = 20000;          // how often the meetings are re-read from the server
const ROLES = ['advisor', 'advising-student'];
const STORE = 'unifyDismissedMeetingReminders';

const readDismissed = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || '[]'); } catch { return []; } };
const writeDismissed = list => { try { sessionStorage.setItem(STORE, JSON.stringify(list.slice(-50))); } catch { /* storage unavailable */ } };
const nameOf = p => p?.fullName || p?.name || p?.email || 'Your meeting';
const initialsOf = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
const keyOf = m => `${m._id}@${m.startsAt}`;

function clock(value, timezone) {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: timezone || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)); }
  catch { return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
}

function countdown(start, end, now) {
  if (now >= end) return 'Ended';
  if (now >= start) return 'In progress';
  const sec = Math.ceil((start - now) / 1000);
  return sec >= 60 ? `In ${Math.ceil(sec / 60)} min` : `In ${sec} s`;
}

export default function MeetingReminder({ base, token, role }) {
  const enabled = Boolean(token) && ROLES.includes(role);
  const [meetings, setMeetings] = useState([]);
  const [timezone, setTimezone] = useState('');
  const [now, setNow] = useState(Date.now());
  const [dismissed, setDismissed] = useState(readDismissed);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${String(base || '').replace(/\/$/, '')}/api/advising-meetings`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await res.json();
      setMeetings(Array.isArray(data.meetings) ? data.meetings : []);
      setTimezone(data.timezone || '');
    } catch { /* offline or server restarting: try again on the next poll */ }
  }, [base, token]);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', load);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', load); };
  }, [enabled, load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!enabled) return null;

  const due = meetings
    .filter(m => m.status === 'accepted' && !dismissed.includes(keyOf(m))
      && now >= new Date(m.startsAt).getTime() - EARLY_MS && now < new Date(m.endsAt).getTime())
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))[0];
  if (!due) return null;

  const other = role === 'advisor' ? due.student : due.advisor;
  const name = nameOf(other);
  const start = new Date(due.startsAt).getTime();
  const end = new Date(due.endsAt).getTime();
  const close = () => { const next = [...dismissed, keyOf(due)]; setDismissed(next); writeDismissed(next); };

  return (
    <aside className="mr-pop" role="alertdialog" aria-live="assertive" aria-label={`Meeting with ${name}: ${countdown(start, end, now)}`}>
      <style>{`
        .mr-pop{position:fixed;top:96px;right:20px;z-index:1000;display:flex;align-items:center;gap:12px;
          width:min(460px,calc(100vw - 40px));box-sizing:border-box;padding:10px 10px 10px 12px;border-radius:30px;
          background:rgba(30,27,46,.68);color:#fff;border:1px solid rgba(255,255,255,.14);
          -webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);
          box-shadow:0 12px 36px rgba(0,0,0,.28);animation:mr-in .35s ease-out both;font-family:inherit}
        .mr-av{position:relative;flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:#6d4cc4;font-weight:700;font-size:1rem}
        .mr-av::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:2px solid rgba(155,125,235,.7);animation:mr-ring 1.6s ease-out infinite}
        .mr-text{flex:1;min-width:0}
        .mr-name{margin:0;font-size:1rem;font-weight:700;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .mr-sub{margin:1px 0 0;font-size:.82rem;line-height:1.25;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .mr-sub b{font-weight:700;opacity:1}
        .mr-actions{flex:none;display:flex;gap:8px}
        .mr-btn{border:0;border-radius:999px;padding:10px 16px;font:inherit;font-size:.9rem;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;box-sizing:border-box;line-height:1.2;white-space:nowrap}
        .mr-join{background:#2fb35a;color:#fff}
        .mr-join:hover{background:#28a04f}
        .mr-join.is-off{background:rgba(255,255,255,.14);color:rgba(255,255,255,.7);cursor:default}
        .mr-close{background:rgba(255,255,255,.16);color:#fff}
        .mr-close:hover{background:rgba(255,255,255,.26)}
        .mr-btn:focus-visible{outline:3px solid #b9a3f5;outline-offset:2px}
        @keyframes mr-in{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:none}}
        @keyframes mr-ring{0%{transform:scale(.9);opacity:.9}100%{transform:scale(1.35);opacity:0}}
        @media (max-width:420px){.mr-av{display:none}}
        @media (prefers-reduced-motion:reduce){.mr-pop,.mr-av::after{animation:none}}
      `}</style>
      <span className="mr-av" aria-hidden="true">{initialsOf(name)}</span>
      <div className="mr-text">
        <p className="mr-name">{name}</p>
        <p className="mr-sub"><b>{countdown(start, end, now)}</b> · {clock(due.startsAt, timezone)} – {clock(due.endsAt, timezone)}</p>
      </div>
      <div className="mr-actions">
        <button type="button" className="mr-btn mr-close" onClick={close}>Close</button>
        {due.meetLink
          ? <a className="mr-btn mr-join" href={due.meetLink} target="_blank" rel="noopener noreferrer" onClick={close}>Join now</a>
          : <span className="mr-btn mr-join is-off" title="The Google Meet link is not ready yet">No link yet</span>}
      </div>
    </aside>
  );
}
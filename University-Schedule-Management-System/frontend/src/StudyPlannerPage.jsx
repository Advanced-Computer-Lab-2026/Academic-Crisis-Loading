import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import { createPortal } from 'react-dom';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import './study-planner.css';

// Study Planner: pick who you study with, see when you're all free, pick a free room, book it.
// "Just you" + "Now" is the room finder. Feedback uses the app's shared components: a success toast,
// an error window, and a Yes/No confirmation before every action (same as the swap page).

function useApi(base, token) {
  return useCallback(async (path, options = {}) => {
    const response = await fetch(`${String(base || '').replace(/\/$/, '')}/api/study-planner${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong. Please try again.');
    return data;
  }, [base, token]);
}

const WHEN_OPTIONS = [['today', 'Today'], ['week', 'This week']];
const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const firstName = (name) => String(name || '').split(' ')[0];
const DAY_START = 8 * 60;
const DAY_END = 18 * 60;

// The best free cell: highest score first, then the earliest.
function pickCell(days, keep) {
  if (keep) {
    const day = days.find((d) => d.date === keep.date);
    if (day?.cells[keep.slotIndex]?.state === 'free') return keep;
  }
  let best = null;
  for (const d of days) {
    for (const c of d.cells) {
      if (c.state !== 'free') continue;
      if (!best || c.score > best.score) best = { date: d.date, slotIndex: c.slotIndex, score: c.score };
    }
  }
  return best ? { date: best.date, slotIndex: best.slotIndex } : null;
}

// A drawn star (not a text glyph), so it sits exactly in the centre of cells and of the legend swatch.
const Star = ({ size = 12 }) => (
  <svg className="sp-star" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="m12 2.8 2.8 5.7 6.3.9-4.55 4.43 1.07 6.27L12 17.1l-5.62 2.95 1.07-6.27L2.9 9.4l6.3-.9Z" />
  </svg>
);

const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// Why a slot is busy, in the planner's own words: the weekly schedule is "In class", a club is "Club meeting",
// and a booked study session is "Studying".
const KIND_LABEL = { class: 'In class', club: 'Club meeting', study: 'Studying' };

// Course dropdown drawn by the page (the browser's <select> picks up other pages' styles in this app).
function CourseSelect({ value, options, onChange, allowNone, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  const listRef = useRef(null);
  const items = useMemo(() => [...(allowNone ? [{ id: '', code: 'No specific course', name: 'Study on your own' }] : []), ...options], [allowNone, options]);
  const current = items.find((o) => o.id === value) || items[0];

  useEffect(() => {
    if (!open) return undefined;
    setActive(Math.max(0, items.findIndex((o) => o.id === value)));
    const close = (event) => { if (ref.current && !ref.current.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, items, value]);

  useEffect(() => { if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [open, active]);

  function choose(option) { onChange(option.id); setOpen(false); }
  function onKeyDown(event) {
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(items.length - 1, i + 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(items[active]); }
  }

  return (
    <div className="sp-dropdown" ref={ref}>
      <button type="button" className={`sp-control sp-dropdown-trigger${open ? ' is-open' : ''}`} aria-haspopup="listbox" aria-expanded={open}
        disabled={disabled} onClick={() => setOpen((v) => !v)} onKeyDown={onKeyDown}>
        <span className="sp-dropdown-value">
          {current?.id ? <><b>{current.code}</b><span>{current.name}</span></> : <span className="sp-dropdown-none">{current?.code}</span>}
        </span>
        <svg className="sp-dropdown-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <ul className="sp-menu sp-dropdown-menu" role="listbox" ref={listRef} aria-label="Course">
          {items.map((o, i) => (
            <li key={o.id || 'none'} role="option" aria-selected={o.id === value}
              className={`${i === active ? 'is-active' : ''}${o.id === value ? ' is-chosen' : ''}`}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}>
              <span className="sp-menu-text"><b>{o.code}</b><span>{o.name}</span></span>
              {o.id === value && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4 10-10" /></svg>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GridSkeleton({ cols = 5, rows = 6 }) {
  return (
    <div className="sp-skeleton-wrap" role="status" aria-label="Loading free times">
      <div className="sp-grid sp-grid-skeleton" style={{ gridTemplateColumns: `minmax(52px, 72px) repeat(${cols}, minmax(0, 1fr))` }}>
        <span />
        {Array.from({ length: cols }, (_, i) => <i key={`h${i}`} className="sp-sk sp-sk-head" />)}
        {Array.from({ length: rows }, (_, r) => (
          <div className="sp-grid-row" key={r}>
            <i className="sp-sk sp-sk-day" />
            {Array.from({ length: cols }, (_, c) => <i key={c} className="sp-sk sp-sk-cell" style={{ animationDelay: `${(r + c) * 60}ms` }} />)}
          </div>
        ))}
      </div>
      <p className="sp-skeleton-note"><span className="sp-spinner" aria-hidden="true" />Checking everyone’s classes, club meetings and study sessions…</p>
    </div>
  );
}

function RoomsSkeleton({ rows = 4 }) {
  return (
    <ul className="sp-room-list" role="status" aria-label="Finding free rooms">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="sp-room sp-room-skeleton">
          <div className="sp-room-info">
            <i className="sp-sk" style={{ width: '45%', height: 14 }} />
            <i className="sp-sk" style={{ width: '65%', height: 10 }} />
            <i className="sp-sk" style={{ width: '100%', height: 6 }} />
          </div>
          <i className="sp-sk" style={{ width: 64, height: 34, borderRadius: 8 }} />
        </li>
      ))}
    </ul>
  );
}

function ClassmatePicker({ api, courseId, exclude, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      api(`/classmates?course=${encodeURIComponent(courseId)}&q=${encodeURIComponent(q)}`)
        .then((data) => { if (alive) { setList(data.classmates); setError(''); } })
        .catch((err) => { if (alive) setError(err.message); });
    }, 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, courseId, q]);

  useEffect(() => {
    const close = (event) => { if (ref.current && !ref.current.contains(event.target)) onClose(); };
    const esc = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [onClose]);

  const shown = (list || []).filter((c) => !exclude.includes(c.id));
  return (
    <div className="sp-picker" ref={ref} role="dialog" aria-label="Add a classmate">
      <div className="sp-picker-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input autoFocus type="search" placeholder="Name or student ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search classmates" />
      </div>
      <p className="sp-picker-hint">Classmates who can join</p>
      {error && <p className="sp-picker-empty">{error}</p>}
      {!error && list === null && <p className="sp-picker-empty"><span className="sp-spinner" aria-hidden="true" />Finding classmates who can join…</p>}
      {!error && list !== null && !shown.length && <p className="sp-picker-empty">No classmates in this course can join a study session yet.</p>}
      {shown.length > 0 && (
        <ul className="sp-menu sp-picker-list">
          {shown.map((c) => (
            <li key={c.id} role="option" aria-selected="false" tabIndex={0}
              onClick={() => onPick(c)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(c); } }}>
              <span className="sp-avatar" aria-hidden="true">{initials(c.name)}</span>
              <span className="sp-menu-text"><b>{c.name}</b>{c.studentCode && <span>{c.studentCode}</span>}</span>
              <span className="sp-menu-add" aria-hidden="true">+ Add</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DayBar({ blocks, from, to, now }) {
  const span = DAY_END - DAY_START;
  const pos = (t) => `${Math.max(0, Math.min(100, ((minutes(t) - DAY_START) / span) * 100))}%`;
  const width = (a, b) => `${Math.max(0, ((Math.min(minutes(b), DAY_END) - Math.max(minutes(a), DAY_START)) / span) * 100)}%`;
  return (
    <div className="sp-daybar" aria-hidden="true">
      {blocks.map((b, i) => <span key={i} className={`sp-daybar-busy is-${b.kind}`} style={{ left: pos(b.start), width: width(b.start, b.end) }} />)}
      <span className="sp-daybar-pick" style={{ left: pos(from), width: width(from, to) }} />
      {now && <span className="sp-daybar-now" style={{ left: pos(now) }} />}
    </div>
  );
}

// Booking review: a ticket with the time, room, course and people, the checks that passed, then confirm.
const DIcon = ({ d }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const D = {
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z" /><path d="M4 19a2 2 0 0 1 2-2h13" /></>,
  door: <><path d="M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M3 21h18" /><circle cx="13" cy="12" r=".9" fill="currentColor" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M21 20c0-2.6-1.6-4.8-4-5.6" /></>,
  user: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  seat: <><path d="M6 11V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6M4 11h16v4H4zM6 15v6M18 15v6" /></>,
  check: <path d="m5 12 4 4 10-10" />,
  hourglass: <><path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" /></>
};

function BookDialog({ data, onCancel, onConfirm, busy }) {
  const editing = data.editing;
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal?.();
    return () => dialog?.close?.();
  }, []);
  const group = data.people.length > 1;
  const [dow, day, month] = data.dateLabel.split(' ');
  const length = minutes(data.endTime) - minutes(data.startTime);
  const checks = [
    [D.user, group ? `All ${data.people.length} of you are free` : 'You are free then'],
    [D.door, `${data.room.code} has no class, club or booking`],
    [D.seat, data.room.seats ? `${data.room.seats} seats for ${data.people.length}` : 'Room fits your group']
  ];
  // Rendered at the end of the page (like the app's ErrorDialog), so no page layout can push it off the centre.
  return createPortal(
    <dialog ref={ref} className="sp-dialog sp-book" aria-labelledby="sp-dialog-title" aria-describedby="sp-dialog-sub"
      onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }}>
      <button type="button" className="sign-out-close" aria-label="Close booking" onClick={onCancel} disabled={busy}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
      </button>

      <header className="sp-book-head">
        <span className="sp-book-head-icon" aria-hidden="true"><DIcon d={D.door} /></span>
        <div>
          <h2 id="sp-dialog-title">{editing ? 'Move this study session' : group ? 'Hold room & invite classmates' : 'Book this study room'}</h2>
          <p id="sp-dialog-sub">{editing
            ? <>From <s>{editing.dateLabel} · {editing.startTime} · {editing.room}</s>{group ? ' · your classmates will be notified' : ''}</>
            : group ? 'Review the details before your classmates are invited.' : 'Review the details before you confirm.'}</p>
        </div>
      </header>

      <div className="sp-ticket">
        <div className="sp-ticket-date" aria-label={`${data.dateLabel}, ${data.startTime} to ${data.endTime}`}>
          <span className="sp-ticket-dow">{dow}</span>
          <span className="sp-ticket-day">{day}</span>
          <span className="sp-ticket-month">{month}</span>
        </div>
        <div className="sp-ticket-main">
          <div className="sp-ticket-time">
            <b>{data.startTime}</b><i aria-hidden="true" /><b>{data.endTime}</b>
            <span className="sp-ticket-length"><DIcon d={D.clock} />{length} min</span>
          </div>
          <dl className="sp-ticket-rows">
            <div><dt><DIcon d={D.door} /><span>Room</span></dt><dd><b>{data.room.code}</b><span>{data.room.typeLabel}{data.room.seats ? ` · ${data.room.seats} seats` : ''}</span></dd></div>
            <div><dt><DIcon d={D.book} /><span>Course</span></dt><dd>{data.course ? <><b>{data.course.code}</b><span>{data.course.name}</span></> : <span>No specific course</span>}</dd></div>
            <div><dt><DIcon d={D.people} /><span>Who</span></dt>
              <dd className="sp-ticket-people">
                {data.people.map((p) => (
                  <span key={p.id} className={`sp-ticket-person${p.isYou ? ' is-you' : ''}`}>
                    <span className="sp-avatar sp-avatar-sm" aria-hidden="true">{initials(p.name)}</span>
                    {p.isYou ? 'You' : firstName(p.name)}
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <ul className="sp-book-checks" aria-label="Checks passed">
        {checks.map(([icon, text]) => (
          <li key={text}><span className="sp-book-check-icon" aria-hidden="true"><DIcon d={D.check} /></span><DIcon d={icon} /><span>{text}</span></li>
        ))}
      </ul>

      {group && !editing && (
        <p className="sp-book-note"><DIcon d={D.hourglass} />
          <span>The room is held for <b>{data.holdHours} hours</b>. It’s confirmed as soon as one classmate accepts, and released if nobody does.</span>
        </p>
      )}

      <div className="sign-out-actions sp-book-actions">
        <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="primary-button sp-book-confirm" onClick={onConfirm} disabled={busy}>
          {busy ? <><span className="sp-spinner sp-spinner-light" aria-hidden="true" />{editing ? 'Saving…' : 'Booking…'}</>
            : <><DIcon d={D.check} />{editing ? 'Save changes' : group ? 'Hold room & send invites' : 'Confirm booking'}</>}
        </button>
      </div>
    </dialog>,
    document.body
  );
}

// ---------- My sessions ----------

// Cairo "now" in the browser, so countdowns match the server's dates.
function cairoClock() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const fmtDuration = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);

function dayHeading(date, clock) {
  const diff = dayDiff(clock.date, date);
  const d = new Date(`${date}T12:00:00Z`);
  const long = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  if (diff === 0) return { title: 'Today', sub: long };
  if (diff === 1) return { title: 'Tomorrow', sub: long };
  return { title: d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }), sub: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) };
}

// "Happening now", "Starts in 45 min", "In 3 days"…
function timing(s, clock) {
  const diff = dayDiff(clock.date, s.date);
  const start = minutes(s.startTime);
  const end = minutes(s.endTime);
  if (diff === 0) {
    if (clock.minutes >= start && clock.minutes < end) return { text: `Happening now · ends in ${fmtDuration(end - clock.minutes)}`, live: true };
    if (clock.minutes < start) return { text: `Starts in ${fmtDuration(start - clock.minutes)}`, soon: start - clock.minutes <= 120 };
    return { text: 'Earlier today' };
  }
  if (diff === 1) return { text: `Tomorrow at ${s.startTime}` };
  return { text: `In ${diff} days` };
}

const SI = ({ d, size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const SIc = {
  pin: <><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z" /><path d="M4 19a2 2 0 0 1 2-2h13" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  check: <path d="m5 12 4 4 10-10" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  alert: <><path d="M12 3 2 20h20Z" /><path d="M12 10v4M12 17h.01" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  hourglass: <><path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" /></>,
  exit: <><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" /></>,
  refresh: <><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18" /></>,
  edit: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></>
};

function AvatarStack({ people, max = 4 }) {
  const shown = people.slice(0, max);
  return (
    <span className="sx-stack">
      {shown.map((p, i) => (
        <span key={i} className={`sx-face${p.isYou ? ' is-you' : ''}${p.status === 'invited' ? ' is-waiting' : ''}${p.status === 'declined' ? ' is-declined' : ''}`}
          title={`${p.isYou ? 'You' : p.name}${p.status === 'invited' ? ' (waiting)' : p.status === 'accepted' ? ' (accepted)' : p.status === 'declined' ? ' (declined)' : ''}`}>
          {initials(p.name)}
          {p.status === 'accepted' && <i className="sx-face-ok" aria-hidden="true"><SI d={SIc.check} size={8} /></i>}
          {p.status === 'declined' && <i className="sx-face-no" aria-hidden="true"><SI d={SIc.x} size={8} /></i>}
        </span>
      ))}
      {people.length > max && <span className="sx-face is-more">+{people.length - max}</span>}
    </span>
  );
}

// Classmates who said no: shown on the session as small red pills.
function Declined({ s }) {
  const list = s.participants.filter((p) => p.status === 'declined' && !p.isYou);
  if (!list.length) return null;
  return (
    <div className="sx-declined-row">
      {list.map((p) => (
        <span key={p.id || p.name} className="sx-declined" title={`${p.name} declined the invitation`}>
          <span className="sx-declined-face" aria-hidden="true">{initials(p.name)}</span>
          {firstName(p.name)} declined
        </span>
      ))}
    </div>
  );
}

const whoText = (s) => {
  const others = s.participants.filter((p) => !p.isYou && p.status !== 'declined');
  if (!others.length) return 'Just you';
  const names = others.map((p) => firstName(p.name));
  return `You, ${names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(' & ')}`;
};

function SessionTicket({ s, clock, onAction, onEdit, busyId, editingId }) {
  const busy = busyId === s.id;
  const pending = s.status === 'pending';
  const t = timing(s, clock);
  const holdPct = pending && s.holdHoursLeft ? Math.max(4, Math.min(100, (s.holdHoursLeft / 24) * 100)) : 0;
  return (
    <article className={`sx-ticket ${pending ? 'is-pending' : 'is-confirmed'}${t.live ? ' is-live' : ''}`}>
      <div className="sx-stub">
        <b>{s.startTime}</b>
        <span>{s.endTime}</span>
        <em>{minutes(s.endTime) - minutes(s.startTime)} min</em>
      </div>
      <div className="sx-body">
        <div className="sx-title-row">
          <h3>{s.courseCode || 'Study session'}</h3>
          {s.courseName && <span className="sx-course-name">{s.courseName}</span>}
        </div>
        <div className="sx-meta">
          <span><SI d={SIc.pin} />{s.room}</span>
          <span className="sx-meta-people"><AvatarStack people={s.participants} />{whoText(s)}</span>
        </div>
        <Declined s={s} />
        {pending && (
          <div className="sx-hold">
            <div className="sx-hold-bar" aria-hidden="true"><span style={{ width: `${holdPct}%` }} /></div>
            <span><SI d={SIc.hourglass} size={13} />Room held for {s.holdHoursLeft || '<1'} h · {s.acceptedCount} of {s.invitedCount} accepted</span>
          </div>
        )}
      </div>
      <div className="sx-side">
        <span className={`sx-status ${pending ? 'is-amber' : 'is-green'}`}>
          <i aria-hidden="true" />{pending ? 'Waiting for classmates' : s.invitedCount ? 'Confirmed' : 'Confirmed · solo'}
        </span>
        <span className={`sx-when${t.live ? ' is-live' : ''}${t.soon ? ' is-soon' : ''}`}>{t.live && <i className="sx-pulse" aria-hidden="true" />}{!t.live && <SI d={SIc.clock} size={13} />}{t.text}</span>
        <div className="sx-actions">
          {s.isOrganizer && (
            <button type="button" className={`sx-btn sx-btn-edit${editingId === s.id ? ' is-on' : ''}`} disabled={busy} onClick={() => onEdit(s)}
              aria-label={`Edit the ${s.courseCode || 'study'} session on ${s.dateLabel} at ${s.startTime}`}>
              <SI d={SIc.edit} size={14} />{editingId === s.id ? 'Editing…' : 'Edit'}
            </button>
          )}
          {s.isOrganizer
            ? <button type="button" className="sx-btn sx-btn-danger" disabled={busy} onClick={() => onAction(s, 'cancel')}><SI d={SIc.x} size={14} />{busy ? 'Cancelling…' : 'Cancel'}</button>
            : <button type="button" className="sx-btn sx-btn-danger" disabled={busy} onClick={() => onAction(s, 'decline')}><SI d={SIc.exit} size={14} />{busy ? 'Leaving…' : 'Leave'}</button>}
        </div>
      </div>
    </article>
  );
}

function InvitationCard({ s, clock, onAction, busyId }) {
  const busy = busyId === s.id;
  const organizer = s.participants.find((p) => p.status === 'organizer');
  const t = timing(s, clock);
  return (
    <article className="sx-invite">
      <div className="sx-invite-head">
        <span className="sx-invite-avatar" aria-hidden="true">{initials(organizer?.name || s.organizerName)}<i><SI d={SIc.mail} size={10} /></i></span>
        <div>
          <b>{s.organizerName} invited you to study</b>
          <span>{s.holdHoursLeft ? `Answer within ${s.holdHoursLeft} h · ` : ''}{t.text}</span>
        </div>
        <span className="sx-new">New</span>
      </div>
      <div className="sx-invite-ticket">
        <div><small>Course</small><b>{s.courseCode}</b></div>
        <div><small>When</small><b>{s.dateLabel}</b><span className="sx-invite-time">{s.startTime}–{s.endTime}</span></div>
        <div><small>Room</small><b>{s.room}</b></div>
        <div><small>With</small><AvatarStack people={s.participants} /></div>
      </div>
      <Declined s={s} />
      <div className="sx-invite-actions">
        <button type="button" className="sx-btn sx-btn-ghost" disabled={busy} onClick={() => onAction(s, 'decline')}><SI d={SIc.x} size={14} />Decline</button>
        <button type="button" className="sx-btn sx-btn-primary" disabled={busy} onClick={() => onAction(s, 'accept')}><SI d={SIc.check} size={14} />{busy ? 'Accepting…' : 'Accept invitation'}</button>
      </div>
    </article>
  );
}

function RebookCard({ s, onAction, busyId }) {
  const busy = busyId === s.id;
  return (
    <article className="sx-rebook">
      <div className="sx-rebook-head">
        <span className="sx-rebook-icon" aria-hidden="true"><SI d={SIc.alert} size={18} /></span>
        <div>
          <b>{s.courseCode || 'Study session'} needs a new time</b>
          <span>{s.statusReason}</span>
        </div>
      </div>
      <div className="sx-swap">
        <div className="sx-swap-old"><small>Was</small><b>{s.dateLabel}</b><span className="sx-strike">{s.startTime}–{s.endTime}</span><span className="sx-strike sx-swap-room"><SI d={SIc.pin} size={12} />{s.room}</span></div>
        <span className="sx-swap-arrow" aria-hidden="true"><SI d={SIc.arrow} size={18} /></span>
        {s.suggestion
          ? <div className="sx-swap-new"><small>Suggested</small><b>{s.suggestion.dateLabel}</b><span>{s.suggestion.startTime}–{s.suggestion.endTime}</span><span className="sx-swap-room"><SI d={SIc.pin} size={12} />{s.suggestion.room}</span><span className="sx-swap-ok"><SI d={SIc.check} size={12} />Everyone free</span></div>
          : <div className="sx-swap-new is-none"><small>Suggested</small><b>No free time found</b><span>Pick a new time above</span></div>}
      </div>
      {s.isOrganizer && s.suggestion && (
        <button type="button" className="sx-btn sx-btn-primary sx-rebook-btn" disabled={busy} onClick={() => onAction(s, 'rebook')}>
          <SI d={SIc.refresh} size={14} />{busy ? 'Rebooking…' : 'Rebook in one click'}
        </button>
      )}
      {!s.isOrganizer && <p className="sx-rebook-note">The organizer can rebook it.</p>}
    </article>
  );
}

function SessionsPanel({ sessions, onAction, onEdit, busyId, editingId }) {
  const [clock, setClock] = useState(cairoClock);
  const [showHistory, setShowHistory] = useState(false);
  useEffect(() => { const t = setInterval(() => setClock(cairoClock()), 30000); return () => clearInterval(t); }, []);

  if (!sessions) {
    return <div className="sx-loading" role="status" aria-label="Loading your sessions">{[0, 1].map((i) => <i key={i} className="sp-sk" />)}</div>;
  }
  const rebook = sessions.attention.filter((x) => x.status === 'invalidated');
  const history = sessions.attention.filter((x) => x.status !== 'invalidated');
  const upcoming = [...sessions.upcoming].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  const byDay = upcoming.reduce((m, x) => { (m[x.date] ||= []).push(x); return m; }, {});
  const needs = sessions.invitations.length + rebook.length;

  if (!upcoming.length && !needs && !history.length) {
    return (
      <div className="sx-empty">
        <span className="sx-empty-art" aria-hidden="true"><SI d={SIc.calendar} size={30} /></span>
        <b>No study sessions yet</b>
        <p>Pick a free time above, choose a room, and it shows up here and on your weekly schedule.</p>
      </div>
    );
  }

  return (
    <div className="sx-wrap">
      {needs > 0 && (
        <section className="sx-section" aria-label="Needs your attention">
          <h3 className="sx-section-title is-alert"><span className="sx-dot" aria-hidden="true" />Needs your attention <span className="sx-count">{needs}</span></h3>
          <div className="sx-attention">
            {sessions.invitations.map((x) => <InvitationCard key={x.id} s={x} clock={clock} onAction={onAction} busyId={busyId} />)}
            {rebook.map((x) => <RebookCard key={x.id} s={x} onAction={onAction} busyId={busyId} />)}
          </div>
        </section>
      )}

      <section className="sx-section" aria-label="Coming up">
        <h3 className="sx-section-title">Coming up <span className="sx-count">{upcoming.length}</span></h3>
        {!upcoming.length && <p className="sx-none">Nothing booked yet. Your confirmed sessions will appear here.</p>}
        <ol className="sx-timeline">
          {Object.entries(byDay).map(([date, list]) => {
            const h = dayHeading(date, clock);
            return (
              <li key={date} className={`sx-day${h.title === 'Today' ? ' is-today' : ''}`}>
                <div className="sx-day-head"><span className="sx-day-node" aria-hidden="true" /><b>{h.title}</b><span>{h.sub}</span></div>
                <div className="sx-day-list">
                  {list.map((x) => <SessionTicket key={x.id} s={x} clock={clock} onAction={onAction} onEdit={onEdit} busyId={busyId} editingId={editingId} />)}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {history.length > 0 && (
        <section className="sx-section sx-history">
          <button type="button" className="sx-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            <SI d={SIc.history} size={16} />Cancelled &amp; expired <span className="sx-count is-muted">{history.length}</span>
            <svg className="sx-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          {showHistory && (
            <ul className="sx-history-list">
              {history.map((x) => (
                <li key={x.id}>
                  <span className={`sx-history-tag is-${x.status}`}>{x.status === 'expired' ? 'Expired' : 'Cancelled'}</span>
                  <b>{x.courseCode || 'Study session'}</b>
                  <span className="sx-history-when">{x.dateLabel} · {x.startTime}–{x.endTime} · {x.room}</span>
                  <span className="sx-history-why">{x.statusReason}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

// ---------- locked state (schedule not processed yet) ----------

const Ico = ({ d, size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICONS = {
  people: <><circle cx="9" cy="8" r="3" /><circle cx="16" cy="9" r="2.5" /><path d="M3 19c0-3 3-5 6-5s6 2 6 5M14 14c3 0 6 1.5 6 4" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2" /></>,
  door: <><path d="M5 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M3 21h18" /><circle cx="13" cy="12" r=".8" fill="currentColor" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  check: <path d="m5 12 4 4 10-10" />,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z" /><path d="m9 12 2 2 4-4" /></>
};

function lockedCopy(o) {
  if (o.blockedReason === 'review') {
    return {
      title: 'Almost there: your schedule is waiting for approval',
      text: 'Your advisor has shared your schedule for review. The Study Planner unlocks as soon as it is approved and processed.',
      steps: [['Schedule drafted', 'done'], ['Ready for your review', 'current'], ['Processed', 'todo']]
    };
  }
  if (o.blockedReason === 'draft') {
    return {
      title: 'Your schedule is still being prepared',
      text: 'Your advisor is building your schedule for this term. The Study Planner unlocks once it is processed, so we can find times when you are free.',
      steps: [['Schedule drafted', 'current'], ['Ready for your review', 'todo'], ['Processed', 'todo']]
    };
  }
  return {
    title: 'Your weekly schedule isn’t ready yet',
    text: o.blockedDetail
      ? `${o.blockedDetail}. The Study Planner unlocks once your weekly classes are published.`
      : 'The Study Planner unlocks once your weekly classes are published.',
    steps: [['Study group assigned', o.blockedDetail?.toLowerCase().includes('study group') ? 'current' : 'done'], ['Weekly classes published', o.blockedDetail?.toLowerCase().includes('study group') ? 'todo' : 'current']]
  };
}

const PREVIEW = [
  ['b', 'f', 'b', 's', 'f'],
  ['f', 'b', 'f', 'b', 'f'],
  ['s', 'f', 'b', 'f', 'b'],
  ['b', 'f', 'f', 'b', 'f']
];

function LockedState({ overview, onOpenSchedule }) {
  const copy = lockedCopy(overview);
  return (
    <div className="sp-locked">
      <section className="sp-locked-hero">
        <div className="sp-locked-main">
          <span className="sp-locked-pill"><Ico d={ICONS.lock} size={14} /> Locked until your schedule is processed</span>
          <h2>{copy.title}</h2>
          <p>{copy.text}</p>
          <ol className="sp-progress" aria-label="Schedule progress">
            {copy.steps.map(([label, state], i) => (
              <li key={label} className={`is-${state}`}>
                <span className="sp-progress-dot">{state === 'done' ? <Ico d={ICONS.check} size={14} /> : i + 1}</span>
                <span className="sp-progress-label">{label}</span>
              </li>
            ))}
            <li className="is-goal">
              <span className="sp-progress-dot"><Ico d={ICONS.people} size={14} /></span>
              <span className="sp-progress-label">Study Planner unlocked</span>
            </li>
          </ol>
          <div className="sp-locked-actions">
            {onOpenSchedule && <button type="button" className="sp-btn sp-btn-light" onClick={onOpenSchedule}><Ico d={ICONS.calendar} size={18} /> View my schedule</button>}
            {overview.studentType === 'advising' && overview.scheduleStatus && <span className="sp-locked-status">Current status: <b>{overview.scheduleStatus}</b></span>}
          </div>
        </div>
        <div className="sp-locked-preview" aria-hidden="true">
          <div className="sp-preview-card">
            <div className="sp-preview-head"><span>When you're all free</span><span className="sp-preview-chips"><i>You</i><i>Omar</i><i>Sara</i></span></div>
            <div className="sp-preview-grid">
              {PREVIEW.flat().map((c, i) => <span key={i} className={`sp-preview-cell is-${c}`}>{c === 's' ? '★' : ''}</span>)}
            </div>
            <div className="sp-preview-room"><b>C7.201</b><span>Free until 12:00</span><em>Book</em></div>
          </div>
          <span className="sp-preview-lock"><Ico d={ICONS.lock} size={22} /></span>
        </div>
      </section>

      <section className="sp-howto" aria-label="How the Study Planner works">
        <h2 className="sp-section-title">What you can do once it unlocks</h2>
        <div className="sp-howto-grid">
          {[
            ['people', '1', 'Pick who and what', 'Study alone, or add up to 3 classmates registered in the same course.'],
            ['calendar', '2', 'See when you’re all free', 'Classes, club meetings and other study sessions are checked for everyone.'],
            ['door', '3', 'Book a free room', 'Only rooms with no class, club meeting or booking then, with enough seats.'],
            ['shield', '4', 'Stays valid', 'If a schedule or room changes, you get a new time and room in one click.']
          ].map(([icon, n, title, text]) => (
            <article key={n} className="sp-howto-card">
              <span className="sp-howto-icon"><Ico d={ICONS[icon]} /></span>
              <h3><span className="sp-howto-n">{n}</span>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

// The question shown before each session action, and the toast after it.
function confirmText(s, action) {
  const what = `${s.courseCode || 'study'} session on ${s.dateLabel} at ${s.startTime}`;
  if (action === 'accept') return `Are you sure you want to accept the ${what} in ${s.room}?`;
  if (action === 'decline') return s.myStatus === 'accepted' ? `Are you sure you want to leave the ${what}?` : `Are you sure you want to decline the ${what}?`;
  if (action === 'cancel') return `Are you sure you want to cancel the ${what}? The room will be released${s.invitedCount ? ' and your classmates notified' : ''}.`;
  return `Are you sure you want to rebook this session for ${s.suggestion.dateLabel} at ${s.suggestion.startTime} in ${s.suggestion.room}?`;
}

export default function StudyPlannerPage({ base, token, onOpenSchedule, onBack }) {
  const title = onBack ? <PageTitleBack onBack={onBack} noHelp><h1 className="sp-title">Study Planner</h1></PageTitleBack> : <h1 className="sp-title">Study Planner</h1>;
  const api = useApi(base, token);
  const [overview, setOverview] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [courseId, setCourseId] = useState('');
  const [mates, setMates] = useState([]);
  const [when, setWhen] = useState('week');
  const [picking, setPicking] = useState(false);
  const [avail, setAvail] = useState(null);
  const [availError, setAvailError] = useState('');
  const [selected, setSelected] = useState(null);
  const [rooms, setRooms] = useState(null);
  const [roomsError, setRoomsError] = useState('');
  const [sessions, setSessions] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [booking, setBooking] = useState(false);
  const [flash, setFlash] = useState(null); // { kind: 'success' | 'error', text }
  const [confirmation, setConfirmation] = useState(null); // { message, execute }
  const [busyId, setBusyId] = useState('');
  const [editing, setEditing] = useState(null); // the session being moved (Edit)
  const pageRef = useRef(null);
  const [reload, setReload] = useState(0);
  const sessionsRef = useRef(null);

  const withParam = mates.map((m) => m.id).join(',');
  const excludeParam = editing ? `&exclude=${encodeURIComponent(editing.id)}` : '';
  const course = overview?.courses.find((c) => c.id === courseId) || null;
  const dismissFlash = useCallback(() => setFlash(null), []);

  useEffect(() => {
    api('/overview')
      .then((data) => {
        setOverview(data);
        if (data.courses.length) setCourseId((current) => current || data.courses[0].id);
      })
      .catch((err) => setLoadError(err.message));
  }, [api]);

  const loadSessions = useCallback(() => api('/sessions').then(setSessions)
    .catch((err) => setFlash({ kind: 'error', text: err.message })), [api]);
  useEffect(() => { loadSessions(); }, [loadSessions, reload]);

  // The grid.
  useEffect(() => {
    if (!overview?.eligible) return undefined;
    let alive = true;
    setAvailError('');
    api(`/availability?when=${when}&with=${encodeURIComponent(withParam)}${excludeParam}`)
      .then((data) => {
        if (!alive) return;
        setAvail(data);
        setSelected((current) => {
          if (when === 'today' && data.now?.slotIndex != null && data.days[0]) return { date: data.days[0].date, slotIndex: data.now.slotIndex };
          return pickCell(data.days || [], current);
        });
      })
      .catch((err) => { if (alive) { setAvail(null); setAvailError(err.message); } });
    return () => { alive = false; };
  }, [api, overview, when, withParam, excludeParam, reload]);

  // Free rooms for the selected cell.
  useEffect(() => {
    if (!selected || !avail?.slots?.length) { setRooms(null); return undefined; }
    let alive = true;
    setRoomsError('');
    setRooms(null);
    const slot = avail.slots[selected.slotIndex];
    api(`/rooms?date=${selected.date}&start=${encodeURIComponent(slot.start)}&with=${encodeURIComponent(withParam)}${excludeParam}`)
      .then((data) => { if (alive) setRooms(data); })
      .catch((err) => { if (alive) setRoomsError(err.message); });
    return () => { alive = false; };
  }, [api, selected, avail, withParam, excludeParam]);

  const people = useMemo(() => avail?.participants || [], [avail]);
  const counts = sessions ? sessions.invitations.length + sessions.upcoming.length + sessions.attention.length : 0;
  const group = people.length > 1;

  // Edit: load the session's course and people into the planner, then pick a new time and room.
  function startEdit(s) {
    setEditing(s);
    setCourseId(s.courseId || '');
    setMates(s.participants.filter((p) => !p.isYou && ['invited', 'accepted'].includes(p.status)).map((p) => ({ id: p.id, name: p.name })));
    setWhen('week');
    setSelected(null);
    setPicking(false);
    pageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function stopEdit() {
    setEditing(null);
    setMates([]);
    setSelected(null);
  }

  function askRemoveMate(m) {
    setConfirmation({
      message: `Are you sure you want to remove ${firstName(m.name)} from this study session?`,
      execute: () => {
        setConfirmation(null);
        setMates((list) => list.filter((x) => x.id !== m.id));
        setFlash({ kind: 'success', text: `${m.name} was removed.` });
      }
    });
  }

  function changeCourse(id) {
    setCourseId(id);
    if (mates.length) {
      setMates([]); // classmates must take the chosen course
      setFlash({ kind: 'success', text: 'Course changed. Add classmates from the new course.' });
    }
  }

  function openBook(room) {
    setDialog({
      editing,
      course,
      date: rooms.date,
      dateLabel: rooms.dateLabel,
      startTime: rooms.startTime,
      endTime: rooms.endTime,
      room,
      people,
      holdHours: overview.rules.holdHours
    });
  }

  async function confirmBook() {
    setBooking(true);
    if (dialog.editing) {
      try {
        const moved = await api(`/sessions/${dialog.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ date: dialog.date, start: dialog.startTime, room: dialog.room.code })
        });
        setDialog(null);
        setEditing(null);
        setMates([]);
        setSelected(null);
        setFlash({ kind: 'success', text: `Session moved to ${moved.dateLabel} ${moved.startTime}–${moved.endTime} in ${moved.room}.${moved.invitedCount ? ' Your classmates were notified.' : ''}` });
      } catch (err) {
        setDialog(null);
        setFlash({ kind: 'error', text: err.message });
      } finally {
        setBooking(false);
        setReload((n) => n + 1);
      }
      return;
    }
    try {
      const created = await api('/sessions', {
        method: 'POST',
        body: JSON.stringify({ course: dialog.course?.id || null, with: mates.map((m) => m.id), date: dialog.date, start: dialog.startTime, room: dialog.room.code })
      });
      setDialog(null);
      setFlash({
        kind: 'success',
        text: created.status === 'pending'
          ? `Room ${created.room} is held for ${created.dateLabel} ${created.startTime}. Your classmates were invited.`
          : `Study room ${created.room} booked for ${created.dateLabel} ${created.startTime}–${created.endTime}.`
      });
    } catch (err) {
      setDialog(null);
      setFlash({ kind: 'error', text: err.message });
    } finally {
      setBooking(false);
      setReload((n) => n + 1);
    }
  }

  function askSessionAction(s, action) {
    setConfirmation({ message: confirmText(s, action), execute: () => runSessionAction(s, action) });
  }

  async function runSessionAction(s, action) {
    setConfirmation(null);
    setBusyId(s.id);
    try {
      const result = await api(`/sessions/${s.id}/${action}`, { method: 'POST' });
      const messages = {
        accept: `Invitation accepted. See you in ${s.room} on ${s.dateLabel} at ${s.startTime}.`,
        decline: s.myStatus === 'accepted' ? 'You left the study session.' : 'Invitation declined.',
        cancel: 'Study session cancelled and the room released.',
        rebook: result.status === 'pending'
          ? `Session rebooked in ${result.room}. Your classmates were invited again.`
          : `Session rebooked in ${result.room} for ${result.dateLabel} ${result.startTime}.`
      };
      setFlash({ kind: 'success', text: messages[action] });
    } catch (err) {
      setFlash({ kind: 'error', text: err.message });
    } finally {
      setBusyId('');
      setReload((n) => n + 1);
    }
  }

  const feedback = (
    <>
      {flash?.kind === 'success' && <LoginSuccessToast message={flash.text} onDismiss={dismissFlash} dismissLabel="Dismiss study planner notification" topLayer />}
      {flash?.kind === 'error' && <ErrorDialog message={flash.text} onClose={dismissFlash} />}
      {confirmation && <AccountStatusConfirmation message={confirmation.message} onConfirm={confirmation.execute}
        onCancel={() => setConfirmation(null)} dismissLabel="Close confirmation" />}
    </>
  );

  if (loadError) {
    return <section className="sp-page">{title}
      <ErrorDialog title="Couldn’t open the Study Planner" message={loadError} onClose={() => setLoadError('')} /></section>;
  }
  if (!overview) {
    return (
      <section className="sp-page" aria-busy="true">
        <header className="sp-head">{title}</header>
        <div className="sp-toolbar sp-toolbar-skeleton" aria-hidden="true">
          {[0, 1, 2].map((i) => <div className="sp-tool" key={i}><i className="sp-sk" style={{ width: 60, height: 10 }} /><i className="sp-sk" style={{ height: 44, borderRadius: 10 }} /></div>)}
        </div>
        <div className="sp-columns">
          <section className="sp-panel"><i className="sp-sk" style={{ width: 200, height: 18 }} /><GridSkeleton /></section>
          <section className="sp-panel"><i className="sp-sk" style={{ width: 140, height: 18 }} /><RoomsSkeleton /></section>
        </div>
      </section>
    );
  }

  const selDay = selected && avail?.days?.find((d) => d.date === selected.date);
  const selSlot = selected && avail?.slots?.[selected.slotIndex];
  const slotLength = avail?.slots?.[0] ? minutes(avail.slots[0].end) - minutes(avail.slots[0].start) : 90;
  const maxMates = overview.rules.maxParticipants - 1;
  const cols = avail?.slots?.length || 5;

  return (
    <section className="sp-page" ref={pageRef}>
      <header className="sp-head">
        {title}
        {(overview.eligible || counts > 0) && (() => {
          const invites = sessions?.invitations.length || 0;
          const upcoming = sessions?.upcoming.length || 0;
          const attention = sessions?.attention.filter((x) => x.status === 'invalidated').length || 0;
          const detail = !sessions ? 'Loading…'
            : [upcoming && `${upcoming} upcoming`, invites && `${invites} invitation${invites > 1 ? 's' : ''}`, attention && `${attention} to rebook`].filter(Boolean).join(' · ') || 'Nothing booked yet';
          return (
            <button type="button" className={`sp-sessions-btn${invites || attention ? ' has-alert' : ''}`}
              aria-label={`My sessions: ${detail}`} onClick={() => sessionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              <span className="sp-sessions-btn-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M9 16l2 2 4-4" /></svg>
                {counts > 0 && <span className="sp-sessions-btn-badge">{counts}</span>}
              </span>
              <span className="sp-sessions-btn-text">
                <b>My sessions</b>
                <span>{detail}</span>
              </span>
              <svg className="sp-sessions-btn-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
          );
        })()}
      </header>

      {!overview.eligible ? (
        <LockedState overview={overview} onOpenSchedule={onOpenSchedule} />
      ) : (
        <>
          {editing && (
            <div className="sp-edit-banner" role="status">
              <span className="sp-edit-icon" aria-hidden="true"><SI d={SIc.edit} size={18} /></span>
              <div>
                <b>Editing your {editing.courseCode || 'study'} session</b>
                <span>Now <s>{editing.dateLabel} · {editing.startTime}–{editing.endTime} · {editing.room}</s> · pick a new time in the grid, then a room.</span>
              </div>
              <button type="button" className="sx-btn sx-btn-ghost sp-edit-stop" onClick={stopEdit}><SI d={SIc.x} size={14} />Stop editing</button>
            </div>
          )}
          <section className={`sp-toolbar${editing ? ' is-locked' : ''}`} aria-label="Plan your session">
            <div className="sp-tool sp-tool-who">
              <span className="sp-tool-label">Who</span>
              <div className="sp-control sp-tokens">
                <span className="sp-chip is-you">You</span>
                {mates.map((m) => (
                  <span key={m.id} className="sp-chip" title={m.name}>
                    <span className="sp-avatar sp-avatar-sm" aria-hidden="true">{initials(m.name)}</span>
                    <span className="sp-chip-name">{firstName(m.name)}</span>
                    {!editing && <button type="button" className="sp-chip-x" aria-label={`Remove ${m.name}`} onClick={() => askRemoveMate(m)}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                    </button>}
                  </span>
                ))}
                {!editing && mates.length < maxMates && (
                  <span className="sp-add-wrap">
                    <button type="button" className="sp-add" disabled={!courseId} title={courseId ? '' : 'Choose a course first'} onClick={() => setPicking((v) => !v)}>
                      + Add classmate
                    </button>
                    {picking && courseId && (
                      <ClassmatePicker api={api} courseId={courseId} exclude={mates.map((m) => m.id)}
                        onPick={(c) => { setMates((list) => [...list, c]); setPicking(false); }}
                        onClose={() => setPicking(false)} />
                    )}
                  </span>
                )}
              </div>
            </div>
            <div className="sp-tool sp-tool-course">
              <span className="sp-tool-label">Course</span>
              <CourseSelect value={courseId} options={overview.courses} allowNone={!mates.length} onChange={changeCourse} disabled={Boolean(editing)} />
            </div>
            <div className="sp-tool sp-tool-when">
              <span className="sp-tool-label">When</span>
              <div className="sp-control sp-segmented" role="group" aria-label="When">
                {WHEN_OPTIONS.map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={when === value} className={when === value ? 'is-on' : ''} onClick={() => setWhen(value)}>{label}</button>
                ))}
              </div>
            </div>
          </section>

          {when === 'today' && avail?.now && (
            <div className={`sp-banner${avail.now.freeNow ? '' : ' is-busy'}`} role="status">
              <b>{avail.now.freeNow
                ? (avail.now.until ? `You're free until ${avail.now.until}` : 'You have no more classes today')
                : `You're in class until ${avail.now.until}`}</b>
              <span>
                {avail.now.slotIndex == null
                  ? 'There is no free slot left today.'
                  : avail.now.inProgress
                    ? `Rooms are shown for the current slot (${avail.slots[avail.now.slotIndex].label}).`
                    : `Rooms are shown for your next free slot (${avail.slots[avail.now.slotIndex].label}).`}
              </span>
            </div>
          )}

          <div className="sp-columns">
            <section className="sp-panel" aria-label="Common free time">
              <header className="sp-panel-head">
                <div>
                  <h2>{group ? "When you're all free" : "When you're free"}</h2>
                  <p>Classes, club meetings and study sessions{group ? ` of all ${people.length}` : ''} · {slotLength}-minute slots</p>
                </div>
              </header>
              {availError && <p className="sp-inline-error" role="alert">{availError}</p>}
              {!availError && !avail && <GridSkeleton cols={overview.slots?.length || 5} />}
              {avail?.message && <p className="sp-warning">{avail.message}</p>}
              {avail?.days?.length > 0 && (
                <div className="sp-grid" style={{ gridTemplateColumns: `minmax(52px, 72px) repeat(${cols}, minmax(0, 1fr))` }}>
                  <div className="sp-grid-corner" />
                  {avail.slots.map((s) => (
                    <div key={s.start} className="sp-grid-slot"><b>{s.start}</b><span>{s.end}</span></div>
                  ))}
                  {avail.days.map((d) => {
                    const [dow, ...rest] = d.label.split(' ');
                    return (
                      <div className="sp-grid-row" key={d.date}>
                        <div className="sp-grid-day"><b>{dow}</b><span>{rest.join(' ')}</span></div>
                        {d.cells.map((c) => {
                          const isSel = selected?.date === d.date && selected?.slotIndex === c.slotIndex;
                          const isCurrent = editing && editing.date === d.date && avail.slots[c.slotIndex].start === editing.startTime;
                          if (c.state === 'free') {
                            return (
                              <button key={c.slotIndex} type="button" aria-pressed={isSel}
                                aria-label={`${d.label} ${avail.slots[c.slotIndex].label}: ${group ? 'all free' : 'free'}${c.best ? ', best fit' : ''}`}
                                className={`sp-cell is-free${c.best ? ' is-best' : ''}${isSel ? ' is-selected' : ''}${isCurrent ? ' is-current' : ''}`}
                                onClick={() => setSelected({ date: d.date, slotIndex: c.slotIndex })}>
                                {isCurrent && <span className="sp-current-tag">Current</span>}
                                {c.best && <Star />}
                                <span>Free</span>
                              </button>
                            );
                          }
                          if (c.state === 'past') {
                            return <div key={c.slotIndex} className="sp-cell is-past" title="This time has passed"><span>Past</span></div>;
                          }
                          // Solo: why you're busy. Group: who is busy, and why underneath.
                          const kindText = KIND_LABEL[c.busyKind] || 'Busy';
                          const title = (c.busyPeople || []).map((x) => `${x.name}: ${x.kinds.map((k) => KIND_LABEL[k] || k).join(', ').toLowerCase()}`).join(' · ');
                          return (
                            <div key={c.slotIndex} className={`sp-cell is-busy is-busy-${c.busyKind || 'class'}`} title={title}>
                              {group
                                ? <span className="sp-cell-stack"><b>{c.busyCount > 1 ? `${c.busyCount} of ${people.length} busy` : c.busyNames[0]}</b><small>{c.busyKinds?.length > 1 ? 'Mixed' : kindText}</small></span>
                                : <span>{kindText}</span>}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
              {avail?.days?.length > 0 && (
                <div className="sp-legend">
                  <span><i className="sp-swatch is-free" />{group ? 'All free' : 'Free'}</span>
                  <span><i className="sp-swatch is-best"><Star size={9} /></i>Best fit: on campus, next to a class</span>
                  <span><i className="sp-swatch is-busy-class" />In class</span>
                  <span><i className="sp-swatch is-busy-club" />Club meeting</span>
                  <span><i className="sp-swatch is-busy-study" />Studying (booked session)</span>
                  <span><i className="sp-swatch is-selected" />Selected</span>
                </div>
              )}
            </section>

            <section className="sp-panel sp-rooms" aria-label="Free rooms">
              <header className="sp-panel-head">
                <div>
                  <h2>Free rooms</h2>
                  <p>{group ? `${people.length}+ seats, ` : ''}no class, club meeting or booking then</p>
                </div>
                {selDay && selSlot && <span className="sp-selected-chip">{selDay.label} · {selSlot.label}</span>}
              </header>
              {!selected && avail && (
                <div className="sp-empty-state">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18" /></svg>
                  <p>Pick a free time in the grid to see the rooms you can book.</p>
                </div>
              )}
              {roomsError && <p className="sp-inline-error" role="alert">{roomsError}</p>}
              {((selected && !rooms && !roomsError) || (!avail && !availError)) && <RoomsSkeleton />}
              {rooms && !rooms.rooms.length && <p className="sp-warning">No room is free then. Try another time.</p>}
              {rooms?.rooms.length > 0 && (
                <ul className="sp-room-list">
                  {rooms.rooms.map((r) => (
                    <li className="sp-room" key={r.code}>
                      <div className="sp-room-info">
                        <div className="sp-room-top">
                          <b>{r.code}</b>
                          <span className="sp-type">{r.typeLabel}</span>
                          {r.seats > 0 && <span className="sp-seats">{r.seats} seats</span>}
                        </div>
                        <div className="sp-room-meta">
                          <span className="sp-until">{r.freeUntil ? `Free until ${r.freeUntil}` : 'Free for the rest of the day'}</span>
                          {r.note && <span className="sp-muted sp-small">{r.note}</span>}
                        </div>
                        <DayBar blocks={r.dayBlocks} from={rooms.startTime} to={rooms.endTime} now={when === 'today' && avail?.now ? avail.now.time : null} />
                      </div>
                      {editing && editing.room === r.code && editing.date === rooms.date && editing.startTime === rooms.startTime
                        ? <span className="sp-room-current">Current</span>
                        : <button type="button" className="sp-btn sp-btn-primary sp-btn-sm" onClick={() => openBook(r)}>{editing ? 'Move here' : 'Book'}</button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {(overview.eligible || counts > 0) && (
        <section className="sp-panel" aria-label="Invitations and upcoming" ref={sessionsRef}>
          <header className="sp-panel-head">
            <div>
              <h2>My sessions</h2>
              <p>Invitations, your upcoming study sessions and anything that needs a new time</p>
            </div>
          </header>
          <SessionsPanel sessions={sessions} onAction={askSessionAction} onEdit={startEdit} busyId={busyId} editingId={editing?.id} />
        </section>
      )}

      {dialog && <BookDialog data={dialog} busy={booking} onCancel={() => setDialog(null)} onConfirm={confirmBook} />}
      {feedback}
    </section>
  );
}

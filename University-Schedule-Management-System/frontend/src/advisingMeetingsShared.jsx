import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './advising-meetings.css';

// Small fetch helper bound to the signed-in user's token.
export function useMeetingsApi(base, token) {
  const root = `${String(base || '').replace(/\/$/, '')}/api/advising-meetings`;
  return useCallback(async (path = '', options = {}) => {
    const response = await fetch(`${root}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.message || 'Something went wrong. Please try again.'), { code: data.code });
    return data;
  }, [root, token]);
}

export const personName = p => p?.fullName || p?.name || p?.email || 'Unknown';
export const initialsOf = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

export function formatWhen(startsAt, endsAt, timezone) {
  const tz = timezone ? { timeZone: timezone } : {};
  const day = new Intl.DateTimeFormat('en-GB', { ...tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(startsAt));
  const time = d => new Intl.DateTimeFormat('en-GB', { ...tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  return { day, time: `${time(startsAt)} – ${time(endsAt)}` };
}

const STATUS_TEXT = { pending: 'Waiting for advisor', accepted: 'Accepted', rejected: 'Declined', cancelled: 'Cancelled' };
export const StatusBadge = ({ meeting }) => (
  <span className={`am-status am-status-${meeting.status}`}>
    {meeting.status === 'accepted' && meeting.rescheduledByAdvisor ? 'Time changed by advisor' : STATUS_TEXT[meeting.status] || meeting.status}
  </span>
);

export const isUpcoming = m => new Date(m.endsAt).getTime() >= Date.now();

export const VideoIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="3" /><path d="m15.5 10 6-3.5v11l-6-3.5" /></svg>
);

export function JoinButton({ meeting }) {
  if (meeting.status !== 'accepted' || !meeting.meetLink || !isUpcoming(meeting)) return null;
  return <a className="am-join" href={meeting.meetLink} target="_blank" rel="noopener noreferrer"><VideoIcon /> Join</a>;
}

const hueOf = text => { let h = 0; for (const c of String(text || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

function phaseOf(m) {
  const now = Date.now(), start = new Date(m.startsAt).getTime(), end = new Date(m.endsAt).getTime();
  if (m.status === 'pending') return { text: 'Waiting', live: false };
  if (m.status === 'rejected') return { text: 'Declined', live: false };
  if (m.status === 'cancelled') return { text: 'Cancelled', live: false };
  if (now > end) return { text: 'Ended', live: false };
  if (now >= start) return { text: 'In progress', live: true };
  const mins = Math.round((start - now) / 60000);
  if (mins <= 15) return { text: 'Starting soon', live: true };
  if (mins < 60) return { text: `In ${mins} min`, live: false };
  if (mins < 24 * 60) return { text: `In ${Math.round(mins / 60)} h`, live: false };
  if (mins < 48 * 60) return { text: 'Tomorrow', live: false };
  return { text: `In ${Math.round(mins / 1440)} days`, live: false };
}

// A little video-call window: the other person fills the screen, you are the small tile.
export function CallTile({ meeting, name, me }) {
  const phase = phaseOf(meeting);
  const off = meeting.status !== 'accepted' || !isUpcoming(meeting);
  return (
    <div className={`am-tile${off ? ' is-off' : ''}`} style={{ '--am-h': hueOf(name) }} role="img" aria-label={`Video call with ${name}: ${phase.text}`}>
      <span className="am-chip">{phase.live && <i />}{phase.text}</span>
      <span className="am-pip">{initialsOf(me)}</span>
      <span className="am-avatar">{initialsOf(name)}</span>
      <span className="am-bar"><i /><i /><i className="end" /></span>
    </div>
  );
}

// Underline tabs (same look as the other pages).
export function Tabs({ tabs, value, onChange, trailing }) {
  return (
    <div className="am-tabbar" role="tablist">
      {tabs.map(([key, label, count]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} className="am-tab" onClick={() => onChange(key)}>
          {label}{count > 0 && <span className="am-count-pill">{count}</span>}
        </button>
      ))}
      {trailing && <span className="am-tab-trail">{trailing}</span>}
    </div>
  );
}

// ---------- free days + free times (taken times and full days never appear) ----------
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dayParts(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { dow: DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], num: d, mon: MON[m - 1] };
}
const weekdayOf = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

// When students can book: the advisor's open weekdays (0 = Sunday) and hours. Meetings are 30 minutes,
// so the last start time is 14:30. Change it here and the picker, calendar and chat announcement follow.
export const ADVISING_HOURS = { openDays: [0, 2, 3], from: '12:00', to: '15:00' };
const FULL_DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const listOf = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
const isOpenDay = ymd => ADVISING_HOURS.openDays.includes(weekdayOf(ymd));
const inHours = t => t >= ADVISING_HOURS.from && t < ADVISING_HOURS.to;

// Pinned at the top of the student's chat: when the advisor takes meetings and which days are off.
export function HoursNotice({ timezone }) {
  const open = ADVISING_HOURS.openDays.map(d => FULL_DAY[d]);
  const off = FULL_DAY.filter((_, i) => !ADVISING_HOURS.openDays.includes(i));
  return (
    <div className="am-hours" role="note">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <div>
        <b>Meeting hours</b>
        <p>{listOf(open)}, {ADVISING_HOURS.from} – {ADVISING_HOURS.to}{timezone ? ` (${timezone.split('/').pop().replace('_', ' ')} time)` : ''}.</p>
        <p className="am-hours-off">Off on {listOf(off)}.</p>
      </div>
    </div>
  );
}

const CAL_ICON = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
const MONTH_NAME = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = n => String(n).padStart(2, '0');
const monthKey = ymd => ymd.slice(0, 7);

// Month calendar where only days with free times can be clicked; off days and full days are greyed out.
function MiniCalendar({ available, value, onPick, minDay, maxDay }) {
  const first = value || [...available][0] || minDay;
  const [view, setView] = useState(() => monthKey(first));
  const [y, m] = view.split('-').map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shift = step => { const d = new Date(Date.UTC(y, m - 1 + step, 1)); setView(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`); };
  const canBack = !minDay || view > monthKey(minDay);
  const canNext = !maxDay || view < monthKey(maxDay);
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${view}-${pad2(i + 1)}`)];
  return (
    <div className="am-cal">
      <div className="am-cal-head">
        <button type="button" className="am-cal-nav" aria-label="Previous month" disabled={!canBack} onClick={() => shift(-1)}>‹</button>
        <b>{MONTH_NAME[m - 1]} {y}</b>
        <button type="button" className="am-cal-nav" aria-label="Next month" disabled={!canNext} onClick={() => shift(1)}>›</button>
      </div>
      <div className="am-cal-grid" role="grid">
        {DOW.map(d => <span key={d} className="am-cal-dow">{d.slice(0, 2)}</span>)}
        {cells.map((ymd, i) => ymd === null ? <span key={`x${i}`} /> : (
          <button key={ymd} type="button" disabled={!available.has(ymd)} aria-pressed={value === ymd}
            className={`am-cal-day${value === ymd ? ' is-chosen' : ''}`} onClick={() => onPick(ymd)}>{Number(ymd.slice(8))}</button>
        ))}
      </div>
    </div>
  );
}

export function SlotPicker({ api, timezone, date, time, onChange, excludeId, today, maxDate }) {
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');
  const [calOpen, setCalOpen] = useState(false);

  useEffect(() => {
    let live = true;
    setDays(null); setError('');
    api(`/availability${excludeId ? `?exclude=${excludeId}` : ''}`)
      // Only the advisor's open days, and only times inside meeting hours.
      .then(d => { if (live) setDays((d.days || []).filter(x => isOpenDay(x.date)).map(x => ({ ...x, times: (x.times || []).filter(inHours) })).filter(x => x.times.length)); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [api, excludeId]);

  const shown = days ? days.slice(0, 7) : [];
  const chosen = days?.find(d => d.date === date);
  // A day picked from the calendar that is not one of the cards above.
  const otherChosen = Boolean(date) && !shown.some(d => d.date === date);
  const available = new Set((days || []).map(d => d.date));
  const minDay = today || days?.[0]?.date || '';
  const maxDay = maxDate || days?.[days.length - 1]?.date || '';
  const pick = ymd => { setCalOpen(false); onChange({ date: ymd, time: '' }); };

  return (
    <div className="am-picker">
      <div className="form-field">
        <span>Day</span>
        {error ? <p className="am-hint am-error">{error}</p>
          : days === null ? <p className="am-hint">Loading free days…</p>
          : !days.length ? <p className="am-hint">There are no free times in the coming weeks. Send your advisor a message instead.</p>
          : <>
              <div className="am-days">
                {shown.map(d => {
                  const p = dayParts(d.date);
                  return (
                    <button key={d.date} type="button" aria-pressed={date === d.date} className={`am-day${date === d.date ? ' is-chosen' : ''}`}
                      onClick={() => pick(d.date)}>
                      <small>{p.dow}</small><b>{p.num}</b><small>{p.mon}</small>
                    </button>
                  );
                })}
                <button type="button" className={`am-day am-day-other${otherChosen ? ' is-chosen' : ''}${calOpen ? ' is-open' : ''}`}
                  title="Pick another day" aria-label="Pick another day" aria-expanded={calOpen} onClick={() => setCalOpen(o => !o)}>
                  {otherChosen ? (() => { const p = dayParts(date); return <><small>{p.dow}</small><b>{p.num}</b><small>{p.mon}</small></>; })() : CAL_ICON}
                </button>
              </div>
              {calOpen && <MiniCalendar available={available} value={date} onPick={pick} minDay={minDay} maxDay={maxDay} />}
            </>}
      </div>
      {days?.length > 0 && (
        <div className="form-field">
          <span>Time{timezone ? ` (${timezone.replace('_', ' ')})` : ''}</span>
          {chosen
            ? <div className="am-slots" role="radiogroup" aria-label="Available times">
                {chosen.times.map(t => (
                  <button key={t} type="button" role="radio" aria-checked={time === t} className={`am-slot${time === t ? ' is-chosen' : ''}`} onClick={() => onChange({ date, time: t })}>{t}</button>
                ))}
              </div>
            : <p className="am-hint">{date ? 'No free times on that day. Pick another day.' : 'Pick a day to see the free times.'}</p>}
        </div>
      )}
    </div>
  );
}

// Success messages go away by themselves after a few seconds; errors stay a little longer.
export function Notice({ notice, onClose }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => closeRef.current && closeRef.current(), notice.type === 'error' ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div className={`notice am-notice ${notice.type === 'error' ? 'error-notice' : 'success-notice'}`} role={notice.type === 'error' ? 'alert' : 'status'}>
      <span className="notice-icon">{notice.type === 'error' ? '!' : '✓'}</span>
      <div>{notice.text}</div>
      {onClose && <button type="button" className="quiet-button" onClick={onClose}>Dismiss</button>}
    </div>
  );
}

// A panel that slides in from the right (used for reject, change time and cancel).
export function SideSheet({ title, subtitle, onClose, children, footer }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const onKey = e => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    const first = ref.current && ref.current.querySelector('.am-sheet-body textarea, .am-sheet-body input, .am-sheet-body button');
    if (first) first.focus({ preventScroll: true });
    // Freeze the page behind the panel; pad for the hidden scrollbar so nothing shifts sideways.
    // Only the root element is locked: also locking <body> turns it into its own scroll box, which breaks sticky sidebars.
    const html = document.documentElement;
    const saved = { overflow: html.style.overflow, gutter: html.style.scrollbarGutter };
    html.style.scrollbarGutter = 'stable';
    html.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      html.style.overflow = saved.overflow; html.style.scrollbarGutter = saved.gutter;
      if (previous && previous.focus) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="am-sheet-root">
      <div className="am-scrim" onClick={onClose} />
      <aside className="am-sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="am-sheet-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="am-x" aria-label="Close" onClick={onClose}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="am-sheet-body">{children}</div>
        {footer && <footer className="am-sheet-foot">{footer}</footer>}
      </aside>
    </div>,
    document.body
  );
}

// ---------- chat ----------
export const ymdIn = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const utcOf = key => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
// "Today", "Yesterday", the weekday for the last week, then the full date (like WhatsApp).
function dayLabel(d, tz) {
  const diff = Math.round((utcOf(ymdIn(Date.now(), tz)) - utcOf(ymdIn(d, tz))) / 86400000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(new Date(d));
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));
}

export function shortWhen(d, tz) {
  const diff = Math.round((utcOf(ymdIn(Date.now(), tz)) - utcOf(ymdIn(d, tz))) / 86400000);
  if (diff <= 0) return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short' }).format(new Date(d));
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(d));
}

// One tick = sent, two blue ticks = read.
const Ticks = ({ read }) => (
  <svg className={`am-ticks${read ? ' is-read' : ''}`} width="18" height="11" viewBox="0 0 18 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={read ? 'Read' : 'Sent'}>
    <path d="M1.5 5.8 4.7 9 11.1 1.8" />
    {read && <path d="M6.7 8.2 7.5 9 13.9 1.8" />}
  </svg>
);

// The conversation. A student can switch on "Request a meeting" above the message box to pick a day and time.
export function ChatThread({ api, role, peerName, studentId, timezone, today, maxDate, refresh = 0, onChanged, emptyText, showHeader = true }) {
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [slot, setSlot] = useState({ date: '', time: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const listRef = useRef(null);
  const qs = studentId ? `?student=${studentId}` : '';
  const mineSender = role === 'student' ? 'student' : 'advisor';

  useEffect(() => { setMessages(null); setText(''); setAsking(false); setSlot({ date: '', time: '' }); setError(''); }, [studentId]);

  const load = useCallback(async () => {
    try { const d = await api(`/chat${qs}`); setMessages(d.messages || []); setLoadError(''); }
    catch (e) { setLoadError(e.message); }
  }, [api, qs]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 4000);
    return () => clearInterval(timer);
  }, [load, refresh]);

  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages?.length]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setError('');
    if (asking && !slot.time) { setError('Pick a day and a time for the meeting.'); return; }
    setSending(true);
    try {
      if (asking) {
        await api('', { method: 'POST', body: JSON.stringify({ description: body, ...slot }) });
        setAsking(false); setSlot({ date: '', time: '' });
      } else {
        await api('/chat', { method: 'POST', body: JSON.stringify({ text: body, student: studentId }) });
      }
      setText('');
      await load();
      if (onChanged) onChanged();
    } catch (e) { setError(e.message); }
    finally { setSending(false); }
  }

  const clock = d => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  // Meeting requests never show up in the chat; they live in Requests, Upcoming and History.
  const shownMessages = (messages || []).filter(m => m.kind !== 'meeting');
  const groups = [];
  for (const m of shownMessages) {
    const key = ymdIn(m.createdAt, timezone);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, label: dayLabel(m.createdAt, timezone), items: [] }; groups.push(g); }
    g.items.push(m);
  }

  return (
    <section className="am-chat">
      {showHeader && (
        <header className="am-chat-head">
          <span className="am-chat-av">{initialsOf(peerName)}</span>
          <div><b>{peerName}</b>{role !== 'student' && <small>Advising student</small>}</div>
        </header>
      )}
      <div className="am-thread" ref={listRef} aria-live="polite">
        {role === 'student' && <HoursNotice timezone={timezone} />}
        {messages === null ? <div className="am-skel" role="status" aria-label="Loading messages"><i /><i /><i /></div>
          : !shownMessages.length ? <p className="am-hint am-center">{emptyText}</p>
          : groups.map(g => (
            <div key={g.key} className="am-group">
              <span className="am-daychip">{g.label}</span>
              {g.items.map(m => {
                const mine = m.sender === mineSender;
                return (
                  <div key={m._id} className={`am-msg ${mine ? 'is-mine' : 'is-theirs'}`}>
                    <div className="am-bubble">
                      <span className="am-text">{m.text}</span>
                      <span className="am-stamp">{clock(m.createdAt)}{mine && <Ticks read={Boolean(m.readAt)} />}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      {loadError && <p className="am-hint am-error am-pad">{loadError}</p>}
      <div className="am-composer">
        {role === 'student' && (
          <button type="button" className={`am-tool${asking ? ' is-on' : ''}`} aria-pressed={asking} onClick={() => setAsking(v => !v)}>
            <VideoIcon /> Request a meeting
          </button>
        )}
        {asking && (
          <div className="am-reqpanel">
            <SlotPicker api={api} today={today} maxDate={maxDate} timezone={timezone} date={slot.date} time={slot.time} onChange={setSlot} />
            <p className="am-meta">Write what the meeting is for below, then send your request.</p>
          </div>
        )}
        {error && <p className="am-hint am-error" role="alert">{error}</p>}
        <div className="am-input">
          <textarea rows={2} maxLength={1000} value={text} aria-label="Message"
            placeholder={asking ? 'What is the meeting for?' : 'Write a message…'}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button type="button" className="am-sendbtn" disabled={sending || !text.trim()} onClick={send}>{asking ? 'Send request' : 'Send'}</button>
        </div>
      </div>
    </section>
  );
}

// If something in these pages ever throws, show a message here instead of a blank app.
export class MeetingsBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error('Advising meetings page crashed:', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="notice error-notice" role="alert">
        <span className="notice-icon">!</span>
        <div>
          <b>This page ran into a problem</b>
          <p>{String(this.state.error.message || this.state.error)}</p>
          <button type="button" className="quiet-button" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </div>
    );
  }
}
// ---------- Upcoming + History building blocks ----------
export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function countdown(start, end, now) {
  if (now > end) return { big: 'Ended', live: false };
  if (now >= start) return { big: 'In progress', live: true };
  const mins = Math.max(0, Math.ceil((start - now) / 60000));
  if (mins <= 1) return { big: 'Starting now', live: true };
  if (mins <= 15) return { big: `In ${mins} min`, live: true };
  if (mins < 60) return { big: `In ${mins} min`, live: false };
  if (mins < 24 * 60) { const h = Math.floor(mins / 60), r = mins % 60; return { big: r ? `In ${h} h ${r} min` : `In ${h} h`, live: false }; }
  const d = Math.floor(mins / 1440);
  return { big: d === 1 ? 'Tomorrow' : `In ${d} days`, live: false };
}

// The next accepted meeting: a compact card with a live countdown and the Join button on the right.
export function NextUpCard({ meeting, name, timezone, actions }) {
  const now = useNow();
  const c = countdown(new Date(meeting.startsAt).getTime(), new Date(meeting.endsAt).getTime(), now);
  const when = formatWhen(meeting.startsAt, meeting.endsAt, timezone);
  return (
    <article className={`am-next${c.live ? ' is-live' : ''}`}>
      <span className="am-next-av">{initialsOf(name)}</span>
      <div className="am-next-body">
        <span className="am-next-kicker">{c.live && <i />}Next meeting</span>
        <h3>{c.big}</h3>
        <p><b>{name}</b> <span className="am-meta">· {when.day} · {when.time}</span></p>
        {meeting.description && <p className="am-next-desc" title={meeting.description}>{meeting.description}</p>}
      </div>
      <div className="am-next-side"><JoinButton meeting={meeting} />{actions}</div>
    </article>
  );
}

// Calendar card with a floating camera (empty states).
export function EmptyArt() {
  return (
    <svg className="am-art" width="150" height="112" viewBox="0 0 150 112" fill="none" aria-hidden="true">
      <ellipse cx="75" cy="104" rx="44" ry="5" fill="currentColor" opacity=".12" />
      <rect x="26" y="24" width="92" height="74" rx="12" fill="#fff" stroke="currentColor" strokeWidth="1.6" />
      <path d="M26 46h92" stroke="currentColor" strokeWidth="1.6" />
      <path d="M26 36c0-6.6 5.4-12 12-12h68c6.6 0 12 5.4 12 12v10H26z" fill="var(--am-tint)" />
      <path d="M50 16v16M94 16v16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      {[0, 1, 2, 3, 4].map(c => [0, 1].map(r => <circle key={`${c}${r}`} cx={42 + c * 15} cy={62 + r * 15} r="3" fill="currentColor" opacity=".22" />))}
      <g className="am-art-cam">
        <rect x="84" y="58" width="40" height="30" rx="9" fill="var(--am-accent)" />
        <path d="M124 68l14-7v26l-14-7z" fill="var(--am-accent)" />
        <circle cx="96" cy="73" r="4" fill="#fff" opacity=".9" />
      </g>
    </svg>
  );
}

function CountUp({ to }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm || !to) { setN(to); return undefined; }
    let raf, t0;
    const step = t => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / 700);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n}</>;
}

const OUTCOME_LABEL = { held: 'Held', rejected: 'Declined', cancelled: 'Cancelled', expired: 'No answer' };
const outcomeOf = m => (m.status === 'accepted' ? 'held' : m.status === 'pending' ? 'expired' : m.status);

// Past meetings: a donut of outcomes, filter chips, then a month-by-month timeline.
const OUTCOME_KEYS = ['held', 'rejected', 'cancelled', 'expired'];
const OUTCOME_VAR = { held: 'var(--am-held)', rejected: 'var(--am-declined)', cancelled: 'var(--am-cancelled)', expired: 'var(--am-pending)' };

function OutcomeDonut({ counts, total }) {
  const r = 44;
  const C = 2 * Math.PI * r;
  const parts = OUTCOME_KEYS.filter(k => counts[k]);
  let off = 0;
  return (
    <svg className="am-donut" width="120" height="120" style={{ width: 120, height: 120, flex: 'none' }} viewBox="0 0 120 120" role="img" aria-label={parts.map(k => `${counts[k]} ${OUTCOME_LABEL[k].toLowerCase()}`).join(', ')}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--am-soft)" strokeWidth="14" />
      {parts.map(k => {
        const len = C * counts[k] / total;
        const gap = parts.length > 1 ? 4 : 0;
        const el = <circle key={k} cx="60" cy="60" r={r} fill="none" stroke={OUTCOME_VAR[k]} strokeWidth="14" strokeDasharray={`${Math.max(len - gap, 0.1)} ${C - len + gap}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />;
        off += len;
        return el;
      })}
      <text x="60" y="68" textAnchor="middle" className="am-donut-n">{total}</text>
    </svg>
  );
}

export function HistoryView({ meetings, timezone, nameOf }) {
  const [f, setF] = useState('all');
  const [who, setWho] = useState('all');
  const list = [...meetings].sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  if (!list.length) {
    return (
      <div className="am-up-empty">
        <EmptyArt />
        <p>No past meetings yet</p>
        <span className="am-meta">Finished, declined and cancelled meetings will show up here.</span>
      </div>
    );
  }
  const people = [...new Set(list.map(nameOf))];
  const pool = who === 'all' ? list : list.filter(m => nameOf(m) === who);
  const counts = {};
  OUTCOME_KEYS.forEach(k => { counts[k] = pool.filter(m => outcomeOf(m) === k).length; });
  const total = pool.length;
  const chips = [['all', 'All', total], ...OUTCOME_KEYS.filter(k => counts[k]).map(k => [k, OUTCOME_LABEL[k], counts[k]])];
  const shown = f === 'all' ? pool : pool.filter(m => outcomeOf(m) === f);
  const groups = [];
  for (const m of shown) {
    const ymd = ymdIn(m.startsAt, timezone);
    const key = ymd.slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, items: [] }; groups.push(g); }
    g.items.push({ m, ymd });
  }
  return (
    <div className="am-hist">
      <section className="am-hsum">
        <OutcomeDonut counts={counts} total={total} />
        <div className="am-hsum-text">
          <b>{counts.held} {counts.held === 1 ? 'meeting' : 'meetings'} held</b>
          <p className="am-meta">out of {total} {total === 1 ? 'request' : 'requests'}</p>
          <div className="am-chipbar" role="group" aria-label="Filter by outcome">
            {chips.map(([k, label, num]) => (
              <button key={k} type="button" className={`am-fchip${f === k ? ' is-on' : ''}`} aria-pressed={f === k} onClick={() => setF(f === k ? 'all' : k)}>
                {k !== 'all' && <i style={{ background: OUTCOME_VAR[k] }} />}{label} · {num}
              </button>
            ))}
          </div>
        </div>
      </section>
      {people.length > 1 && (
        <div className="am-chipbar" role="group" aria-label="Filter by person">
          {['all', ...people].map(p => (
            <button key={p} type="button" className={`am-fchip${who === p ? ' is-on' : ''}`} aria-pressed={who === p} onClick={() => { setWho(p); setF('all'); }}>{p === 'all' ? 'Everyone' : p}</button>
          ))}
        </div>
      )}
      <div key={`${f}|${who}`} className="am-hist-body">
        {groups.map(g => {
          const [y, mo] = g.key.split('-').map(Number);
          return (
            <section key={g.key} className="am-hist-month">
              <h3>{MONTH_NAME[mo - 1]} {y}<span>{g.items.length}</span></h3>
              <ol className="am-tl2-list">
                {g.items.map(({ m, ymd }) => {
                  const o = outcomeOf(m);
                  const when = formatWhen(m.startsAt, m.endsAt, timezone);
                  const p = dayParts(ymd);
                  const name = nameOf(m);
                  return (
                    <li key={m._id} className={`am-tl2 k-${o}`}>
                      <i className="am-tl2-dot" />
                      <div className="am-tl2-card">
                        <span className="am-chat-av">{initialsOf(name)}</span>
                        <div className="am-tl2-main">
                          <b>{name}</b>
                          <span className="am-meta">{p.dow} {p.num} {p.mon} · {when.time}</span>
                          <p className="am-desc" title={m.description}>{m.description}</p>
                          {m.advisorNote && <p className="am-meta">Note: {m.advisorNote}</p>}
                        </div>
                        <span className={`am-hout k-${o}`}>{OUTCOME_LABEL[o]}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Agenda (Upcoming) ----------
const shiftYmd = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const longDay = ymd => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${ymd}T00:00:00Z`));

// Upcoming meetings grouped by day: the time, the person, the topic and the actions on one line.
export function AgendaList({ meetings, timezone, nameOf, renderActions }) {
  const today = ymdIn(Date.now(), timezone);
  const clock = d => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  const sorted = [...meetings].sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const groups = [];
  for (const m of sorted) {
    const key = ymdIn(m.startsAt, timezone);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, items: [] }; groups.push(g); }
    g.items.push(m);
  }
  let n = 0;
  return (
    <div className="am-agenda-wrap">
      {groups.map(g => {
        const rel = g.key === today ? 'Today' : g.key === shiftYmd(today, 1) ? 'Tomorrow' : null;
        return (
          <section key={g.key} className="am-agenda-group">
            <h3>{rel && <span className="am-up-rel">{rel}</span>}{longDay(g.key)}</h3>
            <ul className="am-agenda">
              {g.items.map(m => {
                const name = nameOf(m);
                const i = Math.min(n++, 10);
                return (
                  <li key={m._id} className="am-agenda-row" style={{ '--i': i }}>
                    <span className="am-agenda-time">{clock(m.startsAt)}</span>
                    <span className="am-chat-av">{initialsOf(name)}</span>
                    <div className="am-agenda-main">
                      <b>{name}{m.status === 'pending' && <StatusBadge meeting={m} />}</b>
                      <span className="am-meta" title={m.description}>{m.description}</span>
                    </div>
                    <div className="am-actions">{renderActions(m)}</div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// ---------- Wall calendar (Meetings): it hangs from a nail, Upcoming and Requests are tabs sticking out of its side ----------
const CAL_TABS = [['upcoming', 'Upcoming'], ['requests', 'Requests']];
const calMatch = (m, tab) => (tab === 'upcoming' ? m.status === 'accepted' : m.status === 'pending');
const sameSheet = (a, b) => a.tab === b.tab && a.month === b.month;

export function MeetingsCalendar({ meetings, timezone, nameOf, onOpen, onMove, activeId }) {
  const today = ymdIn(Date.now(), timezone);
  const clock = d => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  const firstMonth = tab => {
    const days = meetings.filter(m => calMatch(m, tab)).map(m => ymdIn(m.startsAt, timezone)).sort();
    return days[0] ? monthKey(days[0]) : null;
  };
  const [cur, setCur] = useState(() => {
    const tab = meetings.some(m => calMatch(m, 'upcoming')) ? 'upcoming' : 'requests';
    return { tab, month: firstMonth(tab) || monthKey(today) };
  });
  const [flip, setFlip] = useState(null); // { from, dir } while a page is turning
  const [drag, setDrag] = useState(null); // the meeting being dragged to another day
  const [over, setOver] = useState('');
  const hoverTimer = useRef(null);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  useEffect(() => {
    if (!flip) return undefined;
    const t = setTimeout(() => setFlip(null), 600);
    return () => clearTimeout(t);
  }, [flip]);

  const go = (next, dir) => { if (sameSheet(next, cur)) return; setFlip({ from: cur, dir }); setCur(next); };
  const goMonth = key => go({ tab: cur.tab, month: key }, key > cur.month ? 'next' : 'prev');
  const shift = step => {
    const [y, mo] = cur.month.split('-').map(Number);
    const d = new Date(Date.UTC(y, mo - 1 + step, 1));
    goMonth(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  };
  // Pressing a tab turns to that page (Requests is the page after Upcoming).
  // A meeting can move to any open day from today on (same time); off days, past days and its own day refuse it.
  const dragDay = drag ? ymdIn(drag.startsAt, timezone) : '';
  const canDrop = ymd => Boolean(drag) && ymd !== dragDay && ymd >= today && isOpenDay(ymd);
  const endDrag = () => { clearTimeout(hoverTimer.current); hoverTimer.current = null; setDrag(null); setOver(''); };
  // Holding a meeting over a month arrow turns the page, so it can be carried to another month.
  const arrowDrag = step => ({
    onDragOver: e => {
      if (!drag) return;
      e.preventDefault();
      if (!hoverTimer.current) hoverTimer.current = setTimeout(() => { hoverTimer.current = null; shift(step); }, 650);
    },
    onDragLeave: () => { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
  });
  const openTab = tab => { if (tab !== cur.tab) go({ tab, month: firstMonth(tab) || cur.month }, tab === 'requests' ? 'next' : 'prev'); };

  const sheetOf = p => {
    const [y, mo] = p.month.split('-').map(Number);
    const list = meetings.filter(m => calMatch(m, p.tab) && monthKey(ymdIn(m.startsAt, timezone)) === p.month)
      .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    const byDay = {};
    for (const m of list) (byDay[ymdIn(m.startsAt, timezone)] ||= []).push(m);
    const lead = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
    const count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${p.month}-${pad2(i + 1)}`)];
    const noun = p.tab === 'upcoming' ? 'meeting' : 'request';
    return (
      <>
        <div className="am-cal2-band">
          <h3>{MONTH_NAME[mo - 1]} <span>{y}</span></h3>
          <p>{list.length ? `${list.length} ${noun}${list.length === 1 ? '' : 's'} this month · drag one onto another day to move it` : `No ${noun}s this month`}</p>
        </div>
        <div className="am-cal2-grid" role="grid">
          {DOW.map(d => <span key={d} className="am-cal2-dow">{d}</span>)}
          {cells.map((ymd, i) => ymd === null ? <span key={`x${i}`} className="am-cal2-pad" /> : (
            <div key={ymd} role="gridcell"
              className={`am-cal2-day${ymd === today ? ' is-today' : ''}${drag ? (ymd === dragDay ? ' is-from' : canDrop(ymd) ? ' is-drop-ok' : ' is-drop-no') : ''}${over === ymd ? ' is-drop-over' : ''}`}
              onDragOver={e => {
                if (!drag) return;
                if (canDrop(ymd)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== ymd) setOver(ymd); } else e.dataTransfer.dropEffect = 'none';
              }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget) && over === ymd) setOver(''); }}
              onDrop={e => {
                if (!drag || !canDrop(ymd)) return;
                e.preventDefault();
                const m = drag;
                endDrag();
                onMove(m, ymd, clock(m.startsAt));
              }}>
              <span className="am-cal2-num">{Number(ymd.slice(8))}</span>
              {(byDay[ymd] || []).map(m => (
                <div key={m._id} role="button" tabIndex={0} draggable aria-pressed={activeId === m._id} title={`${nameOf(m)} · ${m.description}`}
                  className={`am-cal2-chip${m.status === 'pending' ? ' is-req' : ''}${activeId === m._id ? ' is-active' : ''}${drag?._id === m._id ? ' is-dragging' : ''}`}
                  onClick={() => onOpen(m)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(m); } }}
                  onDragStart={e => { e.dataTransfer.setData('text/plain', m._id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => setDrag(m), 0); }}
                  onDragEnd={endDrag}>
                  <b>{clock(m.startsAt)}</b><span> {nameOf(m)}</span>
                </div>
              ))}
              {over === ymd && drag && <span className="am-cal2-ghost"><b>{clock(drag.startsAt)}</b> {drag.status === 'pending' ? 'Move and accept' : 'Move here'}</span>}
            </div>
          ))}
        </div>
      </>
    );
  };

  // Next: the old page tears off upwards and the new one is already underneath. Back: the earlier page falls down on top.
  const pages = !flip ? [{ p: cur, cls: '' }]
    : flip.dir === 'next' ? [{ p: cur, cls: '' }, { p: flip.from, cls: ' is-turning out' }]
    : [{ p: flip.from, cls: '' }, { p: cur, cls: ' is-turning in' }];
  const countOf = tab => meetings.filter(m => calMatch(m, tab)).length;

  return (
    <div className="am-wall">
      <div className="am-hang">
        <svg className="am-hang-cord" width="120" height="46" viewBox="0 0 120 46" aria-hidden="true">
          <path d="M60 8 22 46M60 8l38 38" stroke="#8d7b68" strokeWidth="2" fill="none" strokeLinecap="round" />
          <circle cx="60" cy="8" r="6.5" fill="#b9bcc4" stroke="#868a95" />
          <circle cx="58" cy="6" r="2" fill="#fff" opacity=".85" />
        </svg>
        <div className="am-cal2">
          <div className="am-cal2-rings" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} />)}</div>
          <div className="am-cal2-nav">
            <button type="button" aria-label="Previous month" onClick={() => shift(-1)} {...arrowDrag(-1)}>‹</button>
            <button type="button" onClick={() => goMonth(monthKey(today))}>Today</button>
            <button type="button" aria-label="Next month" onClick={() => shift(1)} {...arrowDrag(1)}>›</button>
          </div>
          <div className="am-flip">
            {pages.map(({ p, cls }) => (
              <div key={`${p.tab}|${p.month}${cls}`} className={`am-flip-page${cls}`} aria-hidden={cls ? 'true' : undefined}>{sheetOf(p)}</div>
            ))}
          </div>
        </div>
        <div className="am-cal2-tabs" role="tablist" aria-label="Calendar pages">
          {CAL_TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={cur.tab === k} className={`am-cal2-tab t-${k}${cur.tab === k ? ' is-on' : ''}`} onClick={() => openTab(k)}>
              <span className="am-cal2-tabn">{countOf(k)}</span>
              <span className="am-cal2-tabl">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- Desk: a desktop with a time-of-day wallpaper, folders, widgets, a dock and a bin ----------
const DT_FILTERS = [['all', 'All'], ['upcoming', 'Upcoming'], ['requests', 'Requests']];
const dtMatch = (m, f) => (f === 'all' ? (m.status === 'accepted' || m.status === 'pending') : calMatch(m, f));
// The wallpaper follows the hour: dawn, morning, afternoon, evening, night.
const SKY = [
  { id: 'dawn', from: 5, to: 8, hi: 'Good morning', c: ['#4a3470', '#d9638a', '#f9b97a'], orb: '#ffd9a0', ox: '14%', oy: '70%', stars: 0 },
  { id: 'morning', from: 8, to: 12, hi: 'Good morning', c: ['#5b9be0', '#9ccdf0', '#fff0d2'], orb: '#fff6c8', ox: '24%', oy: '26%', stars: 0 },
  { id: 'day', from: 12, to: 17, hi: 'Good afternoon', c: ['#3f8ee0', '#82c4f2', '#e8f6ff'], orb: '#fffbe0', ox: '62%', oy: '14%', stars: 0 },
  { id: 'evening', from: 17, to: 21, hi: 'Good evening', c: ['#3d2c6b', '#d0587f', '#f6a257'], orb: '#ffc38a', ox: '86%', oy: '68%', stars: 0 },
  { id: 'night', from: 21, to: 29, hi: 'Good evening', c: ['#0c1430', '#1c2a58', '#3b3470'], orb: '#e8ecff', ox: '82%', oy: '20%', stars: 1 }
];
const skyAt = h => SKY.find(s => h >= s.from && h < s.to) || SKY.find(s => h + 24 >= s.from && h + 24 < s.to) || SKY[4];
const ICON = {
  today: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M9 15.5l2 2 4-4" /></svg>,
  month: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /><circle cx="8" cy="14.5" r=".9" fill="currentColor" /><circle cx="12" cy="14.5" r=".9" fill="currentColor" /><circle cx="16" cy="14.5" r=".9" fill="currentColor" /><circle cx="8" cy="18" r=".9" fill="currentColor" /><circle cx="12" cy="18" r=".9" fill="currentColor" /></svg>,
  chat: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /><path d="M8 10h8M8 13h5" /></svg>,
  archive: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="4.5" rx="1.5" /><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" /></svg>,
  bin: <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
};

function DeskClock({ timezone, sky }) {
  const now = useNow(1000);
  const d = new Date(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  return (
    <section className="am-wg am-wg-clock" aria-label="Clock">
      <small>{sky.hi}</small>
      <b>{time}</b>
      <span>{date}</span>
    </section>
  );
}

function DeskNext({ meeting, name, timezone, onOpen }) {
  const now = useNow();
  if (!meeting) return <section className="am-wg"><small className="am-wg-kicker">Next meeting</small><p className="am-meta">No upcoming meetings.</p></section>;
  const c = countdown(new Date(meeting.startsAt).getTime(), new Date(meeting.endsAt).getTime(), now);
  const when = formatWhen(meeting.startsAt, meeting.endsAt, timezone);
  return (
    <section className={`am-wg am-wg-next${c.live ? ' is-live' : ''}`} aria-label="Next meeting">
      <small className="am-wg-kicker">{c.live && <i />}Next meeting</small>
      <h3>{c.big}</h3>
      <p className="am-wg-who"><span className="am-chat-av">{initialsOf(name)}</span><span><b>{name}</b><span className="am-meta">{when.day.split(' ').slice(0, 2).join(' ')} · {when.time}</span></span></p>
      {meeting.description && <p className="am-next-desc" title={meeting.description}>{meeting.description}</p>}
      <div className="am-actions"><JoinButton meeting={meeting} /><button type="button" className="am-btn ghost" onClick={() => onOpen(meeting)}>Open</button></div>
    </section>
  );
}

function DeskCalendar({ marks, value, today, onPick, onClear }) {
  const [view, setView] = useState(() => monthKey(value || today));
  const [y, m] = view.split('-').map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shiftM = step => { const d = new Date(Date.UTC(y, m - 1 + step, 1)); setView(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`); };
  const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${view}-${pad2(i + 1)}`)];
  return (
    <div className="am-dcal" role="dialog" aria-label="Month calendar" onClick={e => e.stopPropagation()}>
      <div className="am-cal-head">
        <button type="button" className="am-cal-nav" aria-label="Previous month" onClick={() => shiftM(-1)}>‹</button>
        <b>{MONTH_NAME[m - 1]} {y}</b>
        <button type="button" className="am-cal-nav" aria-label="Next month" onClick={() => shiftM(1)}>›</button>
      </div>
      <div className="am-cal-grid">
        {DOW.map(d => <span key={d} className="am-cal-dow">{d.slice(0, 2)}</span>)}
        {cells.map((ymd, i) => ymd === null ? <span key={`x${i}`} /> : (
          <button key={ymd} type="button" aria-pressed={value === ymd} onClick={() => onPick(ymd)}
            className={`am-dcal-day${ymd === today ? ' is-today' : ''}${value === ymd ? ' is-chosen' : ''}`}>
            {Number(ymd.slice(8))}
            {marks[ymd] && <span className="am-dcal-dots">{marks[ymd].req && <i className="d-req" />}{marks[ymd].up && <i className="d-up" />}</span>}
          </button>
        ))}
      </div>
      <div className="am-dcal-foot"><span><i className="d-up" /> Meeting</span><span><i className="d-req" /> Request</span>{value && <button type="button" className="am-btn ghost" onClick={onClear}>All days</button>}</div>
    </div>
  );
}

const FW = 150, FH = 204; // a folder at 100% size
const WG = { clock: { w: 290, h: 150, minW: 190, minH: 110 }, next: { w: 290, h: 250, minW: 230, minH: 200 }, quick: { w: 290, h: 120, minW: 160, minH: 90 } };
const WG_ORDER = ['clock', 'next', 'quick'];
const LKEY = 'am-desk-layout-v2';
const BGKEY = 'am-desk-bg';
const AKEY = 'am-desk-archive';
const HKEY = 'am-desk-height';
const SIZES = [['auto', 'Fit to the page', 0], ['s', 'Small', 520], ['m', 'Medium', 700], ['l', 'Large', 900], ['xl', 'Extra large', 1100]];
const loadArchive = () => { try { return new Set(JSON.parse(localStorage.getItem(AKEY)) || []); } catch { return new Set(); } };
const loadHeight = () => { try { const v = Number(localStorage.getItem(HKEY)); return v >= 360 ? v : 0; } catch { return 0; } };
// Shrinks a photo from the device so it fits in browser storage.
function shrinkImage(file, max, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}
const loadLayout = () => { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch { return {}; } };
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Where things start before the advisor moves them: folders in a grid on the left, widgets in a column on the right.
function deskDefaults(W, n) {
  const wide = W >= 820;
  const leftW = wide ? W - 330 : W - 24;
  const cols = Math.max(1, Math.floor((leftW - 8) / (FW + 14)));
  const rows = Math.max(1, Math.ceil(n / cols));
  const folder = i => ({ x: 14 + (i % cols) * (FW + 14), y: 16 + Math.floor(i / cols) * (FH + 12), w: FW, h: FH });
  const widgets = {};
  const gap = wide ? 14 : 12;
  const colX = wide ? W - 310 : 12;
  const colW = wide ? 290 : W - 24;
  let y = wide ? 16 : 16 + rows * (FH + 12) + 8;
  for (const k of WG_ORDER) {
    widgets[k] = { x: colX, y, w: colW, h: WG[k].h };
    y += WG[k].h + gap;
  }
  return { folder, widgets, bottom: wide ? Math.max(y, 16 + rows * (FH + 12)) : y };
}

// Anything on the desk: drag it anywhere, pull the corner to resize. A press that barely moves stays a normal click.
function Floating({ rect, canvas, min, maxW = 9999, keepRatio, z = 2, cls = '', style: extra, onRect, onTouch, onDragStart, onDragMove, onRelease, onDragEnd, children, ...rest }) {
  const [live, setLive] = useState(null);
  const suppress = useRef(false);
  const latest = useRef({});
  latest.current = { rect, canvas, min, maxW, keepRatio, onRect, onDragStart, onDragMove, onRelease, onDragEnd };
  const r = live || rect;

  const onDown = e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('textarea')) return;
    const resizing = Boolean(e.target.closest('.am-resize'));
    const s = { mode: resizing ? 'size' : 'move', sx: e.clientX, sy: e.clientY, r: { ...latest.current.rect }, moved: false, next: null };
    if (onTouch) onTouch();
    const move = ev => {
      const P = latest.current;
      const dx = ev.clientX - s.sx, dy = ev.clientY - s.sy;
      if (!s.moved) {
        if (Math.hypot(dx, dy) < 5) return;
        s.moved = true;
        document.body.classList.add('am-dragging');
        if (s.mode === 'move' && P.onDragStart) P.onDragStart();
      }
      let n;
      if (s.mode === 'move') {
        n = { ...s.r, x: clampN(s.r.x + dx, 0, Math.max(0, P.canvas.w - s.r.w)), y: clampN(s.r.y + dy, 0, Math.max(0, P.canvas.h - s.r.h - 8)) };
      } else {
        const w = clampN(s.r.w + dx, P.min.w, Math.min(P.maxW, Math.max(P.min.w, P.canvas.w - s.r.x)));
        const h = P.keepRatio ? (w * s.r.h) / s.r.w : clampN(s.r.h + dy, P.min.h, Math.max(P.min.h, P.canvas.h - s.r.y));
        n = { ...s.r, w, h };
      }
      s.next = n;
      setLive(n);
      if (s.mode === 'move' && P.onDragMove) P.onDragMove(ev);
    };
    const up = ev => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.body.classList.remove('am-dragging');
      const P = latest.current;
      if (s.moved) {
        suppress.current = true;
        setTimeout(() => { suppress.current = false; }, 60);
        let cancel = false;
        if (s.mode === 'move' && P.onRelease) cancel = P.onRelease(ev, s.next);
        if (!cancel && s.next) P.onRect(s.next);
        if (s.mode === 'move' && P.onDragEnd) P.onDragEnd();
      }
      setLive(null);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    if (resizing) e.preventDefault();
  };

  return (
    <div {...rest} className={`am-fl${live ? ' is-live' : ''}${cls ? ` ${cls}` : ''}`} style={{ ...extra, left: r.x, top: r.y, width: r.w, height: r.h, zIndex: z }}
      onPointerDown={onDown} onClickCapture={e => { if (suppress.current) { e.stopPropagation(); e.preventDefault(); } }}>
      {typeof children === 'function' ? children(r) : children}
      <span className="am-resize" aria-hidden="true" />
    </div>
  );
}

// Sticky notes: when the advisor is open, a quick summary, and a reminder pad that is saved in this browser.
function QuickNote() {
  const [v, setV] = useState(() => { try { return localStorage.getItem('am-desk-note') || ''; } catch { return ''; } });
  const set = t => { setV(t); try { localStorage.setItem('am-desk-note', t); } catch { /* not saved */ } };
  return (
    <div className="am-note n-yellow">
      <b>Quick note</b>
      <textarea rows={3} maxLength={300} value={v} placeholder="Write a reminder…" aria-label="Quick note" onChange={e => set(e.target.value)} />
    </div>
  );
}

export function MeetingsDesktop({ meetings, trash = [], timezone, nameOf, unread = 0, onChats, onOpen, onAccept, onChange, onTrash, onCloseWindow, activeId, notify, children }) {
  const now = useNow();
  const today = ymdIn(now, timezone);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
  const sky = skyAt(hour);
  const clock = d => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));
  const [filter, setFilter] = useState(() => (meetings.some(m => m.status === 'pending') ? 'requests' : 'upcoming'));
  const [day, setDay] = useState('');
  const [calOpen, setCalOpen] = useState(false);
  const [win, setWin] = useState(null); // 'bin'
  const [menu, setMenu] = useState(null); // { x, y, m }
  const [confirm, setConfirm] = useState(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [dragM, setDragM] = useState(null);
  const [binOver, setBinOver] = useState(false);
  const [layout, setLayout] = useState(loadLayout);
  const [top, setTop] = useState('');
  const [bg, setBg] = useState(() => { try { return localStorage.getItem(BGKEY) || ''; } catch { return ''; } });
  const [bgOpen, setBgOpen] = useState(false);
  const [bgMsg, setBgMsg] = useState('');
  const fileRef = useRef(null);
  const bgRef = useRef(null);
  const [canvas, setCanvas] = useState({ w: 0, h: 0 });
  const screenRef = useRef(null);
  const calRef = useRef(null);
  const binRef = useRef(null);
  const archRef = useRef(null);
  const sizeRef = useRef(null);
  const [archived, setArchived] = useState(loadArchive);
  const [archOver, setArchOver] = useState(false);
  const [selMode, setSelMode] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [winFull, setWinFull] = useState(true);
  const [deskH, setDeskH] = useState(loadHeight);
  const [sizeOpen, setSizeOpen] = useState(false);

  const dayOf = m => ymdIn(m.startsAt, timezone);
  const countOf = f => meetings.filter(m => dtMatch(m, f) && !archived.has(m._id)).length;
  const items = meetings.filter(m => dtMatch(m, filter) && !archived.has(m._id) && (!day || dayOf(m) === day)).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const archivedList = meetings.filter(m => archived.has(m._id) && m.status === 'accepted').sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const upcomingList = meetings.filter(m => m.status === 'accepted').sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const next = upcomingList[0] || null;
  const marks = {};
  for (const m of meetings) { if (archived.has(m._id)) continue; const k = dayOf(m); marks[k] = { ...(marks[k] || {}), [m.status === 'pending' ? 'req' : 'up']: true }; }
  const relOf = ymd => (ymd === today ? 'Today' : ymd === shiftYmd(today, 1) ? 'Tomorrow' : '');

  // The desk is a free canvas: where everything sits (and how big) is remembered in this browser.
  useLayoutEffect(() => {
    const el = screenRef.current;
    if (!el) return undefined;
    const read = () => setCanvas(c => (c.w === el.clientWidth && c.h === el.clientHeight ? c : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const keep = new Set([...meetings, ...trash].map(m => m._id));
    const clean = Object.fromEntries(Object.entries(layout).filter(([k]) => k.startsWith('w:') || keep.has(k)));
    try { localStorage.setItem(LKEY, JSON.stringify(clean)); } catch { /* not saved */ }
  }, [layout, meetings, trash]);
  const defs = deskDefaults(canvas.w, items.length);
  const rectOf = (id, def) => { const r = layout[id] || def; return { ...r, x: clampN(r.x, 0, Math.max(0, canvas.w - r.w)), y: clampN(r.y, 0, Math.max(0, canvas.h - r.h - 8)) }; };
  const putRect = (id, r) => setLayout(l => ({ ...l, [id]: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) } }));
  const tidy = () => setLayout(l => Object.fromEntries(Object.entries(l).filter(([k]) => k.startsWith('w:'))));
  const resetLayout = () => setLayout({});
  const hitBin = e => {
    const el = binRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12;
  };

  const hitEl = (ref, e) => {
    const el = ref.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return e.clientX >= r.left - 12 && e.clientX <= r.right + 12 && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12;
  };
  // Archive is kept in this browser, like the layout. Only accepted meetings can go in.
  useEffect(() => {
    if (!meetings.length && !trash.length) return;
    const keep = new Set([...meetings, ...trash].map(m => m._id));
    try { localStorage.setItem(AKEY, JSON.stringify([...archived].filter(id => keep.has(id)))); } catch { /* not saved */ }
  }, [archived, meetings, trash]);
  const acceptedIn = ids => meetings.filter(m => ids.has(m._id) && m.status === 'accepted');
  const archiveIds = ids => {
    const list = acceptedIn(new Set(ids));
    if (!list.length) return;
    setArchived(a => { const n = new Set(a); list.forEach(m => n.add(m._id)); return n; });
    setSel(new Set()); setSelMode(false); setMenu(null);
    if (notify) notify(list.length === 1 ? 'Moved to the archive.' : `${list.length} meetings moved to the archive.`);
  };
  const restoreIds = ids => {
    setArchived(a => { const n = new Set(a); ids.forEach(id => n.delete(id)); return n; });
    if (notify) notify(ids.length === 1 ? 'Moved back to the desk.' : `${ids.length} meetings moved back to the desk.`);
  };
  const toggleSel = m => setSel(prev => { const n = new Set(prev); if (n.has(m._id)) n.delete(m._id); else n.add(m._id); return n; });
  const clearSel = () => { setSel(new Set()); setSelMode(false); };
  const selecting = selMode || sel.size > 0;
  const selAccepted = acceptedIn(sel).length;
  const selectAllVisible = () => setSel(new Set(items.filter(m => m.status === 'accepted').map(m => m._id)));
  const pickSize = h => { setDeskH(h); setSizeOpen(false); try { if (h) localStorage.setItem(HKEY, String(h)); else localStorage.removeItem(HKEY); } catch { /* not saved */ } };
  function startGrip(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = screenRef.current ? screenRef.current.clientHeight : 640;
    let last = startH;
    document.body.classList.add('am-dragging');
    const move = ev => { last = clampN(Math.round(startH + ev.clientY - startY), 360, 1600); setDeskH(last); };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.body.classList.remove('am-dragging');
      try { localStorage.setItem(HKEY, String(last)); } catch { /* not saved */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }
  const gripKey = e => {
    const step = e.key === 'ArrowDown' ? 40 : e.key === 'ArrowUp' ? -40 : 0;
    if (!step) return;
    e.preventDefault();
    const h = clampN((deskH || (screenRef.current ? screenRef.current.clientHeight : 640)) + step, 360, 1600);
    pickSize(h);
  };

  const closeAll = () => { setWin(null); setMenu(null); setCalOpen(false); onCloseWindow(); };
  const openFolder = m => { setWin(null); setMenu(null); setCalOpen(false); onOpen(m); };
  const pickFilter = k => { setFilter(k); setWin(null); setMenu(null); onCloseWindow(); };
  const pickDay = ymd => { setDay(d => (d === ymd ? '' : ymd)); setFilter('all'); setCalOpen(false); closeAll(); };
  const askTrash = m => { setMenu(null); setConfirmNote(''); setConfirm(m); };
  const endConfirm = () => { if (!confirmBusy) setConfirm(null); };

  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return;
      if (confirm) { if (!confirmBusy) setConfirm(null); return; }
      if (menu) { setMenu(null); return; }
      if (calOpen) { setCalOpen(false); return; }
      if (win || activeId) { setWin(null); onCloseWindow(); return; }
      if (sel.size || selMode) { setSel(new Set()); setSelMode(false); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirm, confirmBusy, menu, calOpen, win, activeId, onCloseWindow, sel, selMode]);

  useEffect(() => {
    if (!menu) return undefined;
    const off = () => setMenu(null);
    document.addEventListener('click', off);
    window.addEventListener('scroll', off, true);
    return () => { document.removeEventListener('click', off); window.removeEventListener('scroll', off, true); };
  }, [menu]);

  useEffect(() => {
    if (!calOpen) return undefined;
    const onDown = e => { if (!calRef.current?.contains(e.target) && !e.target.closest?.('[data-cal-toggle]')) setCalOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [calOpen]);

  function showMenu(e, m) {
    e.preventDefault();
    const r = screenRef.current.getBoundingClientRect();
    setMenu({ m, x: Math.max(8, Math.min(e.clientX - r.left, r.width - 230)), y: Math.max(8, Math.min(e.clientY - r.top, r.height - 220)) });
  }

  useEffect(() => {
    if (!sizeOpen) return undefined;
    const onDown = e => { if (!sizeRef.current?.contains(e.target)) setSizeOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [sizeOpen]);

  useEffect(() => {
    if (!bgOpen) return undefined;
    const onDown = e => { if (!bgRef.current?.contains(e.target)) setBgOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [bgOpen]);

  async function onPickFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setBgMsg('Please choose an image file.'); return; }
    try {
      let url = await shrinkImage(file, 1920, 0.82);
      let saved = false;
      try { localStorage.setItem(BGKEY, url); saved = true; } catch {
        url = await shrinkImage(file, 1280, 0.6);
        try { localStorage.setItem(BGKEY, url); saved = true; } catch { /* only for this visit */ }
      }
      setBg(url);
      setBgMsg(saved ? '' : 'Too big to remember, so it only lasts until you reload.');
      setBgOpen(!saved);
    } catch { setBgMsg('That image could not be opened.'); }
  }
  function clearBg() { setBg(''); setBgMsg(''); try { localStorage.removeItem(BGKEY); } catch { /* nothing to remove */ } setBgOpen(false); }

  async function submitTrash() {
    setConfirmBusy(true);
    try { await onTrash(confirm, confirmNote.trim()); } finally { setConfirmBusy(false); setConfirm(null); }
  }

  const style = { ...(bg ? { '--wp-img': `url("${bg}")` } : {}), '--wp-a': sky.c[0], '--wp-b': sky.c[1], '--wp-c': sky.c[2], '--orb': sky.orb, '--ox': sky.ox, '--oy': sky.oy, '--stars': sky.stars };
  const trashSorted = [...trash].sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  const confirmReq = confirm?.status === 'pending';
  const confirmWhen = confirm ? formatWhen(confirm.startsAt, confirm.endsAt, timezone) : null;

  const widget = (id, node) => {
    const key = `w:${id}`;
    return (
      <Floating key={key} cls="am-fl-widget" rect={rectOf(key, defs.widgets[id])} canvas={canvas} min={{ w: WG[id].minW, h: WG[id].minH }} z={top === key ? 7 : 4}
        onTouch={() => setTop(key)} onRect={r => putRect(key, r)}>
        {node}
      </Floating>
    );
  };

  return (
    <div className={`am-dt${bg ? ' has-bg' : ''}`} style={style} data-sky={sky.id}>
      <div className="am-dt-titlebar">
        <span className="am-dt-dots" aria-hidden="true"><i /><i /><i /></span>
        <b>Desk</b>
        <span className="am-dt-path">{DT_FILTERS.find(([k]) => k === filter)[1]} · {items.length} {items.length === 1 ? 'folder' : 'folders'}<span className="am-dt-hint"> · drag to move · pull a corner to resize</span></span>
      </div>
      <div className="am-dt-toolbar" role="tablist" aria-label="Show">
        {DT_FILTERS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className={`am-dt-btn b-${k}${filter === k ? ' is-on' : ''}`} onClick={() => pickFilter(k)}>
            {label}<span className="am-dt-n">{countOf(k)}</span>
          </button>
        ))}
        <div className="am-dt-tools">
          {day && <button type="button" className="am-dt-daychip" onClick={() => setDay('')} aria-label="Show all days">{longDay(day)} <span aria-hidden="true">✕</span></button>}
          <div className="am-dt-bgwrap" ref={bgRef}>
            <button type="button" className="am-dt-tool" aria-haspopup="menu" aria-expanded={bgOpen} onClick={() => setBgOpen(o => !o)}>Background</button>
            {bgOpen && (
              <div className="am-bgmenu" role="menu">
                <button type="button" role="menuitem" onClick={() => fileRef.current && fileRef.current.click()}>Choose an image from this device…</button>
                <button type="button" role="menuitem" disabled={!bg} onClick={clearBg}>Use the default wallpaper</button>
                <p>{bgMsg || 'The photo is shrunk to fit and kept in this browser only.'}</p>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickFile} />
          </div>
          <button type="button" className={`am-dt-tool${selecting ? ' is-on' : ''}`} aria-pressed={selecting} title="Pick several folders at once" onClick={() => { if (selecting) clearSel(); else setSelMode(true); }}>{selecting ? 'Done selecting' : 'Select'}</button>
          <div className="am-dt-bgwrap" ref={sizeRef}>
            <button type="button" className="am-dt-tool" aria-haspopup="menu" aria-expanded={sizeOpen} onClick={() => setSizeOpen(o => !o)}>Screen size</button>
            {sizeOpen && (
              <div className="am-bgmenu" role="menu">
                {SIZES.map(([k, label, h]) => (
                  <button key={k} type="button" role="menuitemradio" aria-checked={(deskH || 0) === h} className={(deskH || 0) === h ? 'is-chosen' : ''} onClick={() => pickSize(h)}>{label}{h ? ` · ${h}px` : ''}</button>
                ))}
                <p>You can also drag the bar at the bottom of the screen.</p>
              </div>
            )}
          </div>
          <button type="button" className="am-dt-tool" onClick={tidy} title="Put the folders back in a neat grid">Tidy folders</button>
          <button type="button" className="am-dt-tool" onClick={resetLayout} title="Put everything back where it started">Reset layout</button>
        </div>
      </div>

      <div className={`am-dt-screen${dragM ? ' is-dragging' : ''}`} ref={screenRef} style={deskH ? { height: deskH, minHeight: 360 } : { minHeight: `max(clamp(640px, 82vh, 900px), ${defs.bottom + 100}px)` }}
        onClick={e => { if (e.target === e.currentTarget && (activeId || win)) closeAll(); }}>
        {canvas.w > 0 && (
          <>
            {!items.length && <div className="am-dt-empty"><EmptyArt /><p>{day ? 'Nothing on this day' : filter === 'requests' ? 'No requests waiting' : filter === 'upcoming' ? 'No upcoming meetings' : 'Nothing here yet'}</p></div>}
            {items.map((m, i) => {
              const ymd = dayOf(m);
              const p = dayParts(ymd);
              const isReq = m.status === 'pending';
              const rel = relOf(ymd);
              return (
                <Floating key={m._id} cls="am-fl-folder" style={{ '--i': Math.min(i, 12) }} rect={rectOf(m._id, defs.folder(i))} canvas={canvas}
                  min={{ w: 90, h: (90 * FH) / FW }} maxW={300} keepRatio z={top === m._id ? 8 : 3}
                  onTouch={() => setTop(m._id)} onRect={r => putRect(m._id, r)}
                  onDragStart={() => setDragM(m)} onDragMove={e => { setBinOver(hitBin(e)); setArchOver(m.status === 'accepted' && hitEl(archRef, e)); }}
                  onRelease={e => {
                    if (hitBin(e)) { askTrash(m); return true; }
                    if (hitEl(archRef, e)) { if (m.status === 'accepted') archiveIds(sel.has(m._id) ? [...sel] : [m._id]); return true; }
                    return false;
                  }}
                  onDragEnd={() => { setDragM(null); setBinOver(false); setArchOver(false); }}
                  onContextMenu={e => showMenu(e, m)}>
                  {r => (
                    <div className="am-fl-scale" style={{ width: FW, height: FH, transform: `scale(${r.w / FW})` }}>
                      <button type="button" className={`am-fold ${isReq ? 'k-req' : 'k-up'}${activeId === m._id ? ' is-open' : ''}${sel.has(m._id) ? ' is-sel' : ''}`} aria-pressed={selecting ? sel.has(m._id) : activeId === m._id}
                        aria-label={`${isReq ? 'Request' : 'Meeting'} with ${nameOf(m)}, ${p.dow} ${p.num} ${p.mon}, ${clock(m.startsAt)}`} onClick={e => { if (selecting || e.shiftKey || e.metaKey || e.ctrlKey) { e.preventDefault(); toggleSel(m); } else openFolder(m); }}>
                        <span className="am-fold-art" aria-hidden="true">
                          <span className="am-fold-back" />
                          <span className="am-fold-paper"><small>{p.dow}</small><b>{p.num}</b></span>
                          <span className="am-fold-front"><span>{p.mon}</span><span>{clock(m.startsAt)}</span></span>
                          {isReq && <span className="am-fold-badge">New</span>}
                          {(selecting || sel.has(m._id)) && <span className={`am-fold-check${sel.has(m._id) ? ' on' : ''}`}>{sel.has(m._id) ? '✓' : ''}</span>}
                        </span>
                        <span className="am-fold-label">
                          <span className="am-fold-name">{nameOf(m)}</span>
                          <span className="am-fold-meta">{rel ? `${rel} · ` : ''}{isReq ? 'Request' : 'Accepted'}</span>
                        </span>
                      </button>
                    </div>
                  )}
                </Floating>
              );
            })}
            {widget('clock', <DeskClock timezone={timezone} sky={sky} />)}
            {widget('next', <DeskNext meeting={next} name={next ? nameOf(next) : ''} timezone={timezone} onOpen={openFolder} />)}
            {widget('quick', <QuickNote />)}
          </>
        )}

        {selecting && (
          <div className="am-selbar" role="toolbar" aria-label="Selected folders">
            <b>{sel.size} selected</b>
            <button type="button" className="am-btn ghost" onClick={selectAllVisible}>Select all accepted</button>
            <button type="button" className="am-btn primary" disabled={!selAccepted} onClick={() => archiveIds([...sel])}>Move to archive{selAccepted ? ` (${selAccepted})` : ''}</button>
            <button type="button" className="am-btn ghost" onClick={clearSel}>Clear</button>
            {sel.size > selAccepted && <span className="am-selbar-note">Requests stay on the desk until you answer them.</span>}
          </div>
        )}

        <nav className="am-dock" aria-label="Dock">
          <button type="button" className={`am-dock-btn${day === today && filter === 'all' ? ' is-on' : ''}`} onClick={() => { setFilter('all'); setDay(today); closeAll(); }}>
            {ICON.today}<span>Today</span>
          </button>
          <button type="button" data-cal-toggle className={`am-dock-btn${calOpen ? ' is-on' : ''}`} aria-expanded={calOpen} onClick={() => setCalOpen(o => !o)}>
            {ICON.month}<span>Calendar</span>
          </button>
          <button type="button" className="am-dock-btn" onClick={onChats}>
            {ICON.chat}<span>Chats</span>{unread > 0 && <b className="am-dock-badge">{unread}</b>}
          </button>
          <button type="button" ref={archRef} className={`am-dock-btn am-dock-arch${win === 'archive' ? ' is-on' : ''}${archOver ? ' is-over' : ''}`}
            aria-label={`Archive, ${archivedList.length} ${archivedList.length === 1 ? 'meeting' : 'meetings'}`}
            onClick={() => { onCloseWindow(); setMenu(null); setCalOpen(false); setWin(w => (w === 'archive' ? null : 'archive')); }}>
            {ICON.archive}<span>{dragM && dragM.status === 'accepted' ? 'Drop here' : 'Archive'}</span>{archivedList.length > 0 && <b className="am-dock-badge is-soft">{archivedList.length}</b>}
          </button>
          <i className="am-dock-sep" aria-hidden="true" />
          <button type="button" ref={binRef} className={`am-dock-btn am-dock-bin${win === 'bin' ? ' is-on' : ''}${binOver ? ' is-over' : ''}${trash.length ? ' has-items' : ''}`}
            aria-label={`Bin, ${trash.length} ${trash.length === 1 ? 'item' : 'items'}`}
            onClick={() => { onCloseWindow(); setMenu(null); setCalOpen(false); setWin(w => (w === 'bin' ? null : 'bin')); }}>
            {ICON.bin}<span>{dragM ? 'Drop here' : 'Bin'}</span>{trash.length > 0 && <b className="am-dock-badge">{trash.length}</b>}
          </button>
        </nav>

        <div className="am-dt-grip" role="separator" aria-orientation="horizontal" aria-label="Screen height. Drag, or press the up and down arrow keys" tabIndex={0}
          title="Drag to change the screen size. Double-click to fit the page." onPointerDown={startGrip} onKeyDown={gripKey} onDoubleClick={() => pickSize(0)}><i /></div>

        {calOpen && <div ref={calRef}><DeskCalendar marks={marks} value={day} today={today} onPick={pickDay} onClear={() => { setDay(''); setCalOpen(false); }} /></div>}

        {menu && (
          <div className="am-ctx" role="menu" style={{ left: menu.x, top: menu.y }} onClick={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
            <p className="am-ctx-head">{nameOf(menu.m)}</p>
            <button type="button" role="menuitem" onClick={() => openFolder(menu.m)}>Open</button>
            <button type="button" role="menuitem" onClick={() => { toggleSel(menu.m); setMenu(null); }}>{sel.has(menu.m._id) ? 'Deselect' : 'Select'}</button>
            {menu.m.status === 'accepted' && <button type="button" role="menuitem" onClick={() => archiveIds(sel.has(menu.m._id) ? [...sel] : [menu.m._id])}>{sel.has(menu.m._id) && sel.size > 1 ? `Move ${sel.size} to archive` : 'Move to archive'}</button>}
            {menu.m.status === 'pending' && <button type="button" role="menuitem" onClick={() => { const m = menu.m; setMenu(null); onAccept(m); }}>Accept</button>}
            {menu.m.status === 'accepted' && menu.m.meetLink && isUpcoming(menu.m) && <a role="menuitem" href={menu.m.meetLink} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(null)}>Join meeting</a>}
            <button type="button" role="menuitem" onClick={() => { const m = menu.m; setWin(null); setMenu(null); setCalOpen(false); onChange(m); }}>Change day or time</button>
            <button type="button" role="menuitem" className="is-danger" onClick={() => askTrash(menu.m)}>{menu.m.status === 'pending' ? 'Reject · move to bin' : 'Cancel · move to bin'}</button>
          </div>
        )}

        {win === 'archive' ? (
          <div className="am-dt-overlay" onClick={e => { if (e.target === e.currentTarget) setWin(null); }}>
            <div className="am-dt-window" role="dialog" aria-label="Archive">
              <div className="am-dt-wbar"><button type="button" className="am-dt-close" aria-label="Close archive" onClick={() => setWin(null)} /><b>Archive</b><span className="am-dt-path">Accepted meetings you tidied away</span></div>
              <div className="am-dt-wbody">
                {archivedList.length ? (
                  <>
                    <div className="am-arch-bar"><span className="am-meta">{archivedList.length} {archivedList.length === 1 ? 'meeting' : 'meetings'} · they still happen, they are just off the desk</span><button type="button" className="am-btn ghost" onClick={() => restoreIds(archivedList.map(m => m._id))}>Restore all</button></div>
                    <ul className="am-bin-list">
                      {archivedList.map(m => {
                        const p = dayParts(dayOf(m));
                        const when = formatWhen(m.startsAt, m.endsAt, timezone);
                        return (
                          <li key={m._id} className="am-bin-row">
                            <span className="am-chat-av">{initialsOf(nameOf(m))}</span>
                            <div className="am-tl2-main">
                              <b>{nameOf(m)}</b>
                              <span className="am-meta">{p.dow} {p.num} {p.mon} · {when.time}</span>
                              {m.description && <p className="am-desc" title={m.description}>{m.description}</p>}
                            </div>
                            <JoinButton meeting={m} />
                            <button type="button" className="am-btn ghost" onClick={() => restoreIds([m._id])}>Restore</button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : <div className="am-up-empty"><EmptyArt /><p>The archive is empty</p><span className="am-meta">Select accepted folders and move them here to tidy your desk.</span></div>}
              </div>
            </div>
          </div>
        ) : win === 'bin' ? (
          <div className="am-dt-overlay" onClick={e => { if (e.target === e.currentTarget) setWin(null); }}>
            <div className="am-dt-window" role="dialog" aria-label="Bin">
              <div className="am-dt-wbar"><button type="button" className="am-dt-close" aria-label="Close bin" onClick={() => setWin(null)} /><b>Bin</b><span className="am-dt-path">Cancelled and declined meetings</span></div>
              <div className="am-dt-wbody">
                {trashSorted.length ? (
                  <ul className="am-bin-list">
                    {trashSorted.map(m => {
                      const p = dayParts(dayOf(m));
                      const when = formatWhen(m.startsAt, m.endsAt, timezone);
                      return (
                        <li key={m._id} className="am-bin-row">
                          <span className="am-chat-av">{initialsOf(nameOf(m))}</span>
                          <div className="am-tl2-main">
                            <b>{nameOf(m)}</b>
                            <span className="am-meta">{p.dow} {p.num} {p.mon} · {when.time}</span>
                            {m.description && <p className="am-desc" title={m.description}>{m.description}</p>}
                            {m.advisorNote && <p className="am-meta">Note: {m.advisorNote}</p>}
                          </div>
                          <span className={`am-hout k-${m.status}`}>{m.status === 'rejected' ? 'Declined' : 'Cancelled'}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : <div className="am-up-empty"><EmptyArt /><p>The bin is empty</p><span className="am-meta">Cancelled and declined meetings land here.</span></div>}
              </div>
            </div>
          </div>
        ) : activeId && children && (
          <div className={`am-dt-overlay${winFull ? ' is-full' : ''}`} onClick={e => { if (e.target === e.currentTarget) closeAll(); }}>
            <div className={`am-dt-window${winFull ? ' is-full' : ''}`} role="dialog" aria-label="Open folder">
              <div className="am-dt-wbar">
                <span className="am-dt-lights"><button type="button" className="am-dt-close" aria-label="Close folder" onClick={closeAll} /><button type="button" className="am-dt-zoom" aria-pressed={winFull} aria-label={winFull ? 'Make the window smaller' : 'Make the window fill the screen'} title={winFull ? 'Smaller window' : 'Fill the screen'} onClick={() => setWinFull(v => !v)} /></span>
                <b>Folder</b>
              </div>
              <div className="am-dt-wbody">{children}</div>
            </div>
          </div>
        )}

        {confirm && (
          <div className="am-dt-overlay am-dt-overlay-top" onClick={e => { if (e.target === e.currentTarget) endConfirm(); }}>
            <div className="am-confirm" role="alertdialog" aria-modal="true" aria-label="Move to bin">
              <span className="am-confirm-ico">{ICON.bin}</span>
              <h3>Move to bin?</h3>
              <p><b>{nameOf(confirm)}</b>’s {confirmReq ? 'request' : 'meeting'} on {confirmWhen.day} at {confirmWhen.time} will be {confirmReq ? 'declined' : 'cancelled'} and the student will be notified.</p>
              <div className="am-field">
                <label htmlFor="am-confirm-note">Message to the student <em>(optional)</em></label>
                <textarea id="am-confirm-note" rows={2} maxLength={500} value={confirmNote} placeholder="Say why, or suggest another time." onChange={e => setConfirmNote(e.target.value)} />
              </div>
              <div className="am-panel2-confirm">
                <button type="button" className="am-btn ghost" disabled={confirmBusy} onClick={endConfirm}>Keep it</button>
                <button type="button" className="am-btn danger" disabled={confirmBusy} onClick={submitTrash}>{confirmBusy ? 'Working…' : 'Move to bin'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
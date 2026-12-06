import { Component, useCallback, useEffect, useRef, useState } from 'react';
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
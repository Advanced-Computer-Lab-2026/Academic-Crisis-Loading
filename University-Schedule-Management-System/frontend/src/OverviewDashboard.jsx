import { useEffect, useId, useRef, useState } from 'react';
import './list-skeleton.css';
import './overview-dashboard.css';

// One colour language for both roles: green = active / completed, red = deactivated / withdrawn,
// amber = needs attention / expired, violet = open.
const TONES = ['violet', 'blue', 'green', 'amber', 'red'];
const toneOf = (label, index, tone) => tone ? tone : /deactivated/i.test(label) ? 'red' : /active/i.test(label) ? 'green' : /without/i.test(label) ? 'amber' : TONES[index % TONES.length];
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const Arrow = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>;

// Counts up to the value. Screen readers get the final value at once.
export function CountUp({ value }) {
  const target = Number(value);
  const animated = value !== null && value !== undefined && Number.isFinite(target);
  const [shown, setShown] = useState(animated && !reducedMotion() ? 0 : target);
  useEffect(() => {
    if (!animated) return undefined;
    if (reducedMotion()) { setShown(target); return undefined; }
    let frame;
    const start = performance.now();
    const step = now => {
      const progress = Math.min(1, (now - start) / 1100);
      setShown(progress === 1 ? target : Math.round(target * (1 - (1 - progress) ** 4)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [animated, target]);
  if (!animated) return <>—</>;
  return <><span aria-hidden="true">{shown}</span><span className="ovd-sr">{target}</span></>;
}

// Soft light that follows the pointer over a card.
export function followPointer(event) {
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--x', `${event.clientX - box.left}px`);
  event.currentTarget.style.setProperty('--y', `${event.clientY - box.top}px`);
}

// The greeting and its icon follow the local time of day.
function greetingFor(hour) {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// Sun by day: the rays turn around the disc and stretch in and out.
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

function Sun() {
  return <svg className="ovd-sky ovd-sun" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
    <g className="ovd-rays" stroke="#ffd66b" strokeWidth="3" strokeLinecap="round">
      {RAYS.map((angle, i) => <g key={angle} transform={`rotate(${angle} 24 24)`}><path className={`ovd-ray${i % 2 ? ' is-late' : ''}`} d="M24 9V4"/></g>)}
    </g>
    <circle cx="24" cy="24" r="10" fill="#ffd66b"/>
  </svg>;
}

// Moon in the evening and at night: a soft glow, a light passing over it and twinkling stars.
const MOON_SHAPE = 'M24 6a18 18 0 1 0 17 24A15 15 0 0 1 24 6Z';

function Moon() {
  const clip = useId();
  const shine = useId();
  return <svg className="ovd-sky ovd-moon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id={clip}><path d={MOON_SHAPE}/></clipPath>
      <linearGradient id={shine}>
        <stop offset="0" stopColor="#fff" stopOpacity="0"/>
        <stop offset=".5" stopColor="#fff"/>
        <stop offset="1" stopColor="#fff" stopOpacity="0"/>
      </linearGradient>
    </defs>
    <path className="ovd-moon-body" d={MOON_SHAPE} fill="#e4dcff"/>
    <g clipPath={`url(#${clip})`}><g transform="rotate(20 24 24)"><rect className="ovd-moon-shine" x="-18" y="-8" width="16" height="64" fill={`url(#${shine})`}/></g></g>
    <g fill="#fff">
      <path className="ovd-twinkle" d="m36 7 1.4 4.6L42 13l-4.6 1.4L36 19l-1.4-4.6L30 13l4.6-1.4Z"/>
      <path className="ovd-twinkle is-late" d="m42 21 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2L39 24l2.2-.8Z"/>
    </g>
  </svg>;
}

// Faint pattern behind the greeting: small suns by day, small moons and stars in the evening.
const SPOTS = [[24, 30], [96, 18], [168, 38], [240, 20], [312, 36], [384, 22], [60, 94], [132, 86], [204, 104], [276, 84], [348, 100], [24, 160], [96, 148], [168, 166], [240, 150], [312, 164], [384, 146]];
const SUN = <><circle r="4.5"/><path d="M0-10v2.5M0 7.5V10M-10 0h2.5M7.5 0H10M-7-7l1.8 1.8M5.2 5.2 7 7M-7 7l1.8-1.8M5.2-5.2 7-7"/></>;
const MOON = <path d="M2-8a8.5 8.5 0 1 0 6 12A7 7 0 0 1 2-8Z"/>;
const STAR = <path d="M0-6 1.5-1.5 6 0 1.5 1.5 0 6-1.5 1.5-6 0-1.5-1.5Z"/>;

function Pattern({ time }) {
  return <svg className={`ovd-pattern is-${time}`} viewBox="0 0 408 190" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
    {SPOTS.map(([x, y], i) => <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <g className="ovd-mark" style={{ '--i': i }}>{time !== 'evening' ? SUN : i % 2 ? STAR : MOON}</g>
    </g>)}
  </svg>;
}

function Hero({ name, accountType }) {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = setInterval(() => setHour(new Date().getHours()), 60000);
    return () => clearInterval(timer);
  }, []);
  const greeting = greetingFor(hour);
  const time = greeting.split(' ')[1]; // morning | afternoon | evening
  return <header className="ovd-hero" onPointerMove={followPointer}>
    <span className="ovd-blob is-one" aria-hidden="true"/><span className="ovd-blob is-two" aria-hidden="true"/><span className="ovd-blob is-three" aria-hidden="true"/>
    <Pattern time={time}/>
    <span className="ovd-avatar" aria-hidden="true">{time === 'evening' ? <Moon/> : <Sun/>}</span>
    <div className="ovd-identity">
      <h1 id="overview-title">{greeting}, {name}</h1>
      <span className="ovd-role">{accountType}</span>
    </div>
  </header>;
}

function AdminStatistics({ stats, Icon, className = '' }) {
  const [hovered, setHovered] = useState(-1);
  if (!stats.length) return <div className="ovd-stats" role="status"><span className="ovd-sr">Loading…</span><i className="ovd-skeleton"/><i className="ovd-skeleton"/><i className="ovd-skeleton"/></div>;
  const rows = stats.map((stat, index) => ({ ...stat, index })).filter(stat => stat.chart && Number.isFinite(Number(stat.value)) && stat.value !== null);
  const max = Math.max(1, ...rows.map(row => Number(row.value)));
  return <div className="ovd-stats-layout">
    <div className={`ovd-stats ${className}`}>{stats.map((stat, index) => <article key={stat.label} className={`ovd-stat is-${toneOf(stat.label, index, stat.tone)}${hovered === index ? ' is-hot' : ''}`} style={{ '--i': index }} onPointerMove={followPointer} onPointerEnter={() => setHovered(index)} onPointerLeave={() => setHovered(-1)}>
      <span className="ovd-stat-icon"><Icon title={stat.icon || stat.label}/></span>
      <strong><CountUp value={stat.value}/></strong>
      <span className="ovd-stat-label">{stat.label}</span>
      {stat.note && <small className="ovd-stat-note">{stat.note}</small>}
    </article>)}</div>
    {rows.length > 1 && <div className="ovd-card ovd-columns" role="img" aria-label={`Bar chart of the statistics above. ${rows.map(row => `${row.label}: ${row.value}`).join(', ')}`}>
      {rows.map(row => <div key={row.label} className={`ovd-column is-${toneOf(row.label, row.index, row.tone)}${hovered === row.index ? ' is-hot' : hovered >= 0 ? ' is-dim' : ''}`} style={{ '--i': row.index }} onPointerEnter={() => setHovered(row.index)} onPointerLeave={() => setHovered(-1)}>
        <span>{row.label}</span>
        <div><i style={{ '--size': `${Number(row.value) / max * 100}%` }}/></div>
        <b>{row.value}</b>
      </div>)}
    </div>}
  </div>;
}

// Swap requests of the normal student by status, in the cards and bars of the other overviews.
function SwapStatistics({ requests, outcomes, Icon }) {
  if (requests === false) return <div className="ovd-card"><h3>Swap requests</h3><p className="ovd-muted">Swap requests are unavailable.</p></div>;
  const stats = requests === null ? [] : outcomes.map(({ key, ...look }) => ({ ...look, label: key, note: 'Swap requests', chart: true, value: requests.filter(request => request.status === key).length }));
  return <AdminStatistics className="is-row" stats={stats} Icon={Icon}/>;
}

// Overview of every role.
// Notifications panel: 'open' | 'closing' (sliding out) | 'closed'.
function useSidePanel() {
  const [phase, setPhase] = useState('open');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const toggle = () => {
    clearTimeout(timer.current);
    if (phase === 'open') {
      if (reducedMotion()) return setPhase('closed');
      setPhase('closing');
      timer.current = setTimeout(() => setPhase('closed'), 450);
    } else setPhase('open');
  };
  return [phase, toggle];
}

export default function OverviewDashboard({ name, accountType, role, stats, swapRequests, swapOutcomes, shortcuts, notes, notesRef, notificationsFeature, onOpenNote, onNavigate, formatTime, Icon, children }) {
  const [panel, togglePanel] = useSidePanel();
  const panelOpen = panel !== 'closed';
  return <section className="overview-page ovd" aria-labelledby="overview-title">
    <Hero name={name} accountType={accountType}/>
    <div className={`ovd-grid${panel === 'closed' ? ' is-notes-hidden' : ''}`}>
      <div className="ovd-main">
        <section aria-labelledby="ovd-shortcuts-title" className="ovd-section" style={{ '--d': 1 }}>
          <h2 id="ovd-shortcuts-title">Shortcuts</h2>
          <div className="ovd-shortcuts">{shortcuts.map((feature, index) => <button type="button" key={String(feature.id)} className="ovd-shortcut" style={{ '--i': index }} onPointerMove={followPointer} onClick={() => onNavigate(String(feature.id))}>
            <span className="ovd-shortcut-icon"><Icon title={feature.title}/></span><b>{feature.title}</b><span className="ovd-shortcut-go"><Arrow/></span>
          </button>)}</div>
        </section>
        <section aria-labelledby="ovd-stats-title" className="ovd-section ovd-stats-section" style={{ '--d': 2 }}>
          <h2 id="ovd-stats-title">Statistics</h2>
          {role === 'normal-student' ? <SwapStatistics requests={swapRequests} outcomes={swapOutcomes} Icon={Icon}/> : <AdminStatistics stats={stats} Icon={Icon}/>}
        </section>
      </div>

      {panelOpen && <section aria-labelledby="ovd-notes-title" className={`ovd-section ovd-notes-section${panel === 'closing' ? ' is-leaving' : ''}`} style={{ '--d': 3 }}>
        <h2 id="ovd-notes-title"><button type="button" className="ovd-bell" onClick={togglePanel} aria-expanded="true" aria-label="Hide recent notifications"><Icon title="notification"/></button>Recent notifications</h2>
        <div className="ovd-card ovd-notes">
          {notes === null ? <div role="status"><span className="ovd-sr">Loading…</span><i className="ovd-skeleton"/><i className="ovd-skeleton"/><i className="ovd-skeleton"/></div>
            : notes.length === 0 ? <div className="ovd-empty"><span className="ovd-float"><Icon title="notification"/></span><p>No notifications yet.</p></div>
            : <ul ref={notesRef}>{notes.map((note, index) => <li key={note.id} style={{ '--i': index }}>
              <button type="button" className={`ovd-note${note.isRead ? ' is-read' : ' is-unread'}`} aria-haspopup="dialog" aria-label={`View notification: ${note.title || 'Notification'}`} onClick={() => onOpenNote(note)}>
                <span className="ovd-note-dot" aria-hidden="true"/>
                <span className="ovd-note-copy">
                  {note.isRead && <span className="ovd-note-head"><span>{(note.type || 'general').replace(/[_-]+/g, ' ')}</span><time dateTime={note.createdAt}>{formatTime(note.createdAt)}</time></span>}
                  <b>{note.title}</b><span className="ovd-note-message">{note.message}</span>
                  <small>{note.isRead ? 'Read · View notification' : formatTime(note.createdAt)}</small>
                </span>
              </button>
            </li>)}</ul>}
          {notificationsFeature && <button type="button" className="ovd-all" onClick={() => onNavigate(String(notificationsFeature.id))}>View all notifications<Arrow/></button>}
        </div>
      </section>}
    </div>
    {!panelOpen && <button type="button" className="ovd-notes-tab" onClick={togglePanel} aria-expanded="false" aria-label="Show recent notifications"><Icon title="notification"/></button>}
    {children}
  </section>;
}
import { useEffect, useRef, useState } from 'react';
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

function Hero({ name, initials, accountType, onProfile }) {
  return <header className="ovd-hero" onPointerMove={followPointer}>
    <span className="ovd-blob is-one" aria-hidden="true"/><span className="ovd-blob is-two" aria-hidden="true"/><span className="ovd-blob is-three" aria-hidden="true"/>
    <span className="ovd-avatar" aria-hidden="true">{initials}</span>
    <div className="ovd-identity">
      <span className="ovd-kicker">MY ACCOUNT</span>
      <h1 id="overview-title">Welcome, {name}</h1>
      <span className="ovd-role">{accountType}</span>
    </div>
    <button type="button" className="ovd-profile" onClick={onProfile}>Go to profile<Arrow/></button>
  </header>;
}

function AdminStatistics({ stats, Icon, className = '' }) {
  const [hovered, setHovered] = useState(-1);
  if (!stats.length) return <div className="ovd-stats" role="status"><span className="ovd-sr">Loading…</span><i className="ovd-skeleton"/><i className="ovd-skeleton"/><i className="ovd-skeleton"/></div>;
  const rows = stats.map((stat, index) => ({ ...stat, index })).filter(stat => stat.chart && Number.isFinite(Number(stat.value)) && stat.value !== null);
  const max = Math.max(1, ...rows.map(row => Number(row.value)));
  return <>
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
  </>;
}

// Swap requests of the normal student by status, in the cards and bars of the other overviews.
function SwapStatistics({ requests, outcomes, Icon }) {
  if (requests === false) return <div className="ovd-card"><h3>Swap requests</h3><p className="ovd-muted">Swap requests are unavailable.</p></div>;
  const stats = requests === null ? [] : outcomes.map(({ key, ...look }) => ({ ...look, label: key, note: 'Swap requests', chart: true, value: requests.filter(request => request.status === key).length }));
  return <AdminStatistics className="is-row" stats={stats} Icon={Icon}/>;
}

// Overview of every role.
export default function OverviewDashboard({ name, initials, accountType, role, stats, swapRequests, swapOutcomes, shortcuts, notes, notesRef, notificationsFeature, onOpenNote, onNavigate, formatTime, Icon, children }) {
  return <section className="overview-page ovd" aria-labelledby="overview-title">
    <Hero name={name} initials={initials} accountType={accountType} onProfile={() => onNavigate('profile')}/>
    <div className="ovd-grid">
      <div className="ovd-main">
        <section aria-labelledby="ovd-stats-title" className="ovd-section" style={{ '--d': 1 }}>
          <h2 id="ovd-stats-title">Statistics</h2>
          {role === 'normal-student' ? <SwapStatistics requests={swapRequests} outcomes={swapOutcomes} Icon={Icon}/> : <AdminStatistics stats={stats} Icon={Icon}/>}
        </section>
        <section aria-labelledby="ovd-shortcuts-title" className="ovd-section" style={{ '--d': 2 }}>
          <h2 id="ovd-shortcuts-title">Shortcuts</h2>
          <div className="ovd-shortcuts">{shortcuts.map((feature, index) => <button type="button" key={String(feature.id)} className="ovd-shortcut" style={{ '--i': index }} onPointerMove={followPointer} onClick={() => onNavigate(String(feature.id))}>
            <span className="ovd-shortcut-icon"><Icon title={feature.title}/></span><b>{feature.title}</b><span className="ovd-shortcut-go"><Arrow/></span>
          </button>)}</div>
        </section>
      </div>

      <section aria-labelledby="ovd-notes-title" className="ovd-section ovd-notes-section" style={{ '--d': 3 }}>
        <h2 id="ovd-notes-title"><span className="ovd-bell" aria-hidden="true"><Icon title="notification"/></span>Recent notifications</h2>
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
      </section>
    </div>
    {children}
  </section>;
}

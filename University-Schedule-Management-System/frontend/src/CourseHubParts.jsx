// Presentational pieces shared by the Academic Terms, Course Catalogues and Course Offerings tabs.
import { useState } from 'react';
import ListSkeleton from './ListSkeleton.jsx';
import './administrator-student-directory.css';
import './financial-record-details.css';
import './courses-terms.css';

const PATHS = {
  edit: <path d="m16 3 5 5-12 12-6 1 1-6L16 3Z M14 5l5 5" />,
  trash: <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  upload: <path d="M12 16V4m-5 5 5-5 5 5M4 20h16" />,
  file: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6" /></>,
  publish: <><path d="M4 12a15 15 0 0 1 16 0" /><path d="M12 21V11m-4 4 4-4 4 4" /></>,
  layers: <path d="m12 3 9 5-9 5-9-5ZM3 13l9 5 9-5" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  flask: <path d="M9.5 3h5M10.500 3v6L5 18.500A1.700 1.700 0 0 0 6.500 21h11a1.700 1.700 0 0 0 1.500-2.500L13.500 9V3M7.500 15h9" />,
  sync: <><path d="M20 11a8 8 0 0 0-14-4.500L4 8.500M4 4v4.500h4.500" /><path d="M4 13a8 8 0 0 0 14 4.500l2-2M20 20v-4.500h-4.500" /></>,
  chart: <path d="M4 20h16M7 20v-6M12 20V6M17 20v-9" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 19h16" />,
  wallet: <><rect x="3" y="5.5" width="18" height="14.5" rx="3" /><path d="M3 9.5h18M16.5 13.500h4.500v3.500h-4.500a1.750 1.750 0 0 1 0-3.500Z" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18M7 15h4" /></>,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6" />,
  coins: <><circle cx="9" cy="9" r="6" /><path d="M15.5 9.800A6 6 0 1 1 9.800 15.500M9 6.500v5M7.200 8.200h3.600" /></>,
  incoming: <path d="M17 7 7 17M7 9v8h8" />,
  outgoing: <path d="M7 17 17 7M9 7h8v8" />,
  swap: <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />,
  dayYes: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M8 3v4M16 3v4M3.5 10.5h17M9 15l2.2 2.2 4-4" /></>,
  dayNo: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M8 3v4M16 3v4M3.5 10.5h17M10 13.5l4 4M14 13.5l-4 4" /></>,
  clockNo: <><circle cx="12" cy="12" r="8.5" /><path d="m6 6 12 12" /></>,
  rest: <path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v3M12 3.5v3" />,
  note: <path d="M5 4h14v11l-5 5H5ZM14 20v-5h5M8.5 8.5h7M8.5 12h4" />,
  undo: <path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12H9" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  book: <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15" />,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M8 3v4M16 3v4M3.5 10.5h17" /></>,
  tag: <><path d="M3.5 12.5V5a1.5 1.5 0 0 1 1.5-1.5h7.5l8 8-9 9Z" /><path d="M8 8h.01" /></>,
  pin: <><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  users: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></>,
  cap: <path d="m2 9 10-5 10 5-10 5ZM6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5" />,
  alert: <><path d="M12 4 3 20h18L12 4Z" /><path d="M12 10v4M12 17h.01" /></>,
  Winter: <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M12 6.5 9.8 4.6M12 6.5l2.2-1.9M12 17.5l-2.2 1.9M12 17.5l2.2 1.9" />,
  Spring: <><path d="M12 21v-9" /><path d="M12 12c0-4-3-6-7-6 0 4 3 6 7 6ZM12 15c0-3.4 2.6-5.2 6.5-5.2 0 3.4-2.6 5.2-6.5 5.2Z" /></>,
  Summer: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /></>,
  Fall: <><path d="M5 19c0-9 5-14 14-14 0 9-5 14-14 14Z" /><path d="m5 19 8-8" /></>
};

export const Icon = ({ name, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name] || PATHS.book}</svg>;

export const seasonTone = season => ({ Winter: 'blue', Spring: 'green', Summer: 'amber', Fall: 'orange' })[season] || 'violet';
export const SeasonTile = ({ season }) => <span className={`ct-season-tile is-${seasonTone(season)}`} aria-hidden="true"><Icon name={PATHS[season] ? season : 'calendar'} size={22} /></span>;

export function Section({ title, icon, aside, children, className = '' }) {
  return <section className={`frd-section ct-section ${className}`}><header>{icon && <span className="ct-section-icon"><Icon name={icon} size={18} /></span>}<h3>{title}</h3>{aside && <span>{aside}</span>}</header>{children}</section>;
}

export const Facts = ({ items }) => <dl className="ct-facts">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

export const Tiles = ({ items }) => <dl className="frd-tiles">{items.map(([icon, label, value]) => <div key={label}><span className="frd-tile-icon"><Icon name={icon} size={20} /></span><div><dt>{label}</dt><dd>{value}</dd></div></div>)}</dl>;

export function Chips({ items, empty, tone }) {
  if (!items.length) return <span className="ct-none">{empty}</span>;
  return <span className="ct-chips">{items.map(item => <span key={item} className={`ct-chip is-${typeof tone === 'function' ? tone(item) : tone || 'violet'}`}>{item}</span>)}</span>;
}

// A term's own dates drawn to scale: the whole term, the teaching period, and the two deadlines.
export function TermTimeline({ term }) {
  const at = key => new Date(term[key]).getTime();
  const start = at('termStart');
  const length = at('termEnd') - start;
  if (!(length > 0)) return null;
  const position = key => Math.min(100, Math.max(0, (at(key) - start) / length * 100));
  const from = position('teachingStart');
  const to = position('teachingEnd');
  return <div className="ct-timeline" aria-hidden="true">
    <span className="ct-timeline-track" />
    {to > from && <span className="ct-timeline-teaching" style={{ left: `${from}%`, width: `${to - from}%` }} />}
    {['advisingDeadline', 'swapDeadline'].map(key => Number.isFinite(position(key)) && <span key={key} className={`ct-timeline-pin is-${key}`} style={{ left: `${position(key)}%` }} />)}
  </div>;
}

// Warning that can be closed. It comes back the next time the details are opened.
export function Callout({ title, items, closeLabel }) {
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return <div className={`ct-callout-wrap${closing ? ' is-closing' : ''}`} onTransitionEnd={event => { if (closing && event.target === event.currentTarget) setClosed(true); }}><div className="ct-callout-clip"><div className="ct-callout is-amber" role="status">
    <span className="ct-callout-icon"><Icon name="alert" size={20} /></span>
    <div>{title && <b>{title}</b>}<ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
    <button type="button" className="ct-callout-close" aria-label={closeLabel} title="Close" onClick={() => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setClosed(true); else setClosing(true); }}><Icon name="close" size={17} /></button>
  </div></div></div>;
}

// Right-hand side of the split view.
export function DetailPanel({ tile, title, subtitle, badges, actions, onClose, closeLabel, busy, id, children }) {
  return <>
    <header className="frd-hero ct-hero">
      <div className="frd-hero-top">
        <span className="ct-hero-code">{tile}</span>
        <div className="frd-identity"><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="frd-close" aria-label={closeLabel} onClick={onClose}><Icon name="close" size={20} /></button>
      </div>
      <div className="ct-hero-main"><div className="ct-hero-badges">{badges}</div><div className="ct-hero-actions">{actions}</div></div>
    </header>
    <div className="frd-body" key={id} aria-busy={busy}>{children}</div>
  </>;
}

export const Skeleton = ({ rows = 5, label, inset = true }) => <ListSkeleton inset={inset} rows={rows} label={label} />;

export const State = ({ icon = 'book', children, alert }) => <div className="ct-state" role={alert ? 'alert' : undefined}><span><Icon name={icon} size={26} /></span>{children}</div>;

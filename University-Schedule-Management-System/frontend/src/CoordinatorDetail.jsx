// Shared building blocks for the coordinator's request details (removal, exit exam, extra hours,
// graduation plan). Details always open inline in the page: nothing here is a pop-up.
// Styles live in coordinator-detail.css.
import { isValidElement } from 'react';
import './coordinator-detail.css';

const STATUS_TONE = { pending: 'amber', submitted: 'blue', approved: 'green', accepted: 'green', rejected: 'red', withdrawn: 'red', deferred: 'orange' };
export const statusTone = (status) => STATUS_TONE[String(status || '').toLowerCase()] || 'violet';

const ICONS = {
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  team: <><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5" /><path d="M16.5 4.8a3.5 3.5 0 0 1 0 6.4M19 14.8c1.9.8 3 2.4 3 5.2" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" /><path d="M4 21V5" /></>,
  file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 13h6M9 17h6" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  coin: <><circle cx="12" cy="12" r="9" /><path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.5.7-2.5 1.8 0 2.6 5 1.2 5 3.9 0 1.1-1 1.8-2.5 1.8-1.1 0-2-.4-2.5-1.2M12 6.5V8m0 8v1.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  wallet: <><path d="M3 7h16a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2z" /><path d="M3 7l12-3v3M16 14h2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>
};

function Icon({ name }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{ICONS[name] || ICONS.file}</svg>;
}

// Status at a glance: coloured by the request status, with the key facts as chips.
export function Hero({ tone = 'violet', pills, chips = [] }) {
  const shown = chips.filter((chip) => chip.value !== null && chip.value !== undefined && chip.value !== '');
  return (
    <header className={`cd-hero cd-tone-${tone}`}>
      <div className="cd-hero-pills">{pills}</div>
      {shown.length > 0 && (
        <ul className="cd-chips">
          {shown.map((chip) => <li className="cd-chip" key={chip.label}><span>{chip.label}</span><b>{chip.value}</b></li>)}
        </ul>
      )}
    </header>
  );
}

// One coloured card per topic. `wide` makes it span the full width of the details.
export function Section({ tone = 'violet', icon = 'file', title, aside, wide = false, children }) {
  return (
    <section className={`cd-sec cd-tone-${tone}${wide ? ' cd-wide' : ''}`}>
      <h4 className="cd-sec-head">
        <span className="cd-ico"><Icon name={icon} /></span>
        <span className="cd-sec-title">{title}</span>
        {aside && <span className="cd-aside">{aside}</span>}
      </h4>
      <div className="cd-sec-body">{children}</div>
    </section>
  );
}

export const Facts = ({ children }) => <dl className="cd-facts">{children}</dl>;

function textLength(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return 0;
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim().length;
  if (Array.isArray(value)) return value.reduce((length, child) => length + textLength(child), 0);
  return isValidElement(value) ? textLength(value.props.children) : 0;
}

export function Fact({ label, wide = false, children }) {
  const fillRow = wide || textLength(children) > 72;
  return (
    <div className={`cd-fact${fillRow ? ' cd-fact-wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

export const TableWrap = ({ children }) => <div className="cd-table-wrap">{children}</div>;

// The coordinator's own decision form, set apart from the facts above it.
export const Action = ({ children }) => <div className="cd-action">{children}</div>;

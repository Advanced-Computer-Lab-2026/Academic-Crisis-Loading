// Shared building blocks for the coordinator's request details (removal, exit exam, extra hours,
// graduation plan). Details always open inline in the page: nothing here is a pop-up.
// Same simple look as the advisor's request windows (slot-change details): one summary card with the
// status and key facts, then plain titled sections of label / value pairs, then the decision form.
// Base styles: slot-change-details.css (summary) and coordinator-detail.css (cdx-*).
import { isValidElement } from 'react';
import './slot-change-details.css';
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
const Icon = ({ name }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name] || ICONS.file}</svg>;

// Status and key facts, as in the advisor's request summary, with a thin accent in the status colour.
export function Hero({ tone = 'violet', pills, chips = [] }) {
  const shown = chips.filter((chip) => chip.value !== null && chip.value !== undefined && chip.value !== '');
  return (
    <section className={`scr-summary cdx-summary is-${tone}`} aria-label="Request summary">
      <div className="scr-summary-top">{pills}</div>
      {shown.length > 0 && (
        <dl className="scr-facts">
          {shown.map((chip) => <div key={chip.label}><dt>{chip.label}</dt><dd title={typeof chip.value === 'string' ? chip.value : undefined}>{chip.value}</dd></div>)}
        </dl>
      )}
    </section>
  );
}

// A titled card of facts with a small icon. Only a red tone (a failed check) changes its colours, as the advisor's alert style.
export function Section({ tone, icon = 'file', title, aside, children }) {
  return (
    <section className={`cdx-sec${tone === 'red' ? ' is-alert' : ''}`}>
      <h4 className="cdx-head"><span className="cdx-icon"><Icon name={icon}/></span><span className="cdx-title">{title}</span>{aside && <span className="cdx-aside">{aside}</span>}</h4>
      {children}
    </section>
  );
}

export const Facts = ({ children }) => <dl className="cdx-facts">{children}</dl>;

function textLength(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return 0;
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim().length;
  if (Array.isArray(value)) return value.reduce((length, child) => length + textLength(child), 0);
  return isValidElement(value) ? textLength(value.props.children) : 0;
}

export function Fact({ label, wide = false, children }) {
  const fillRow = wide || textLength(children) > 40;
  return (
    <div className={fillRow ? 'cdx-wide' : undefined}>
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

export const TableWrap = ({ children }) => <div className="cdx-table">{children}</div>;

// The coordinator's decision form, below the facts.
export const Action = ({ children }) => <div className="cdx-action">{children}</div>;

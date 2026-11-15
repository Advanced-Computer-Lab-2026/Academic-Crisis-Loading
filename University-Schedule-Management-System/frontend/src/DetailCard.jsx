import React from 'react';
import { StatusChip } from './Theme.jsx';

/* =====================================================================
   Shared "details" building blocks – one look for student details,
   request details, result details, notifications, profiles …
   Matches the prototype: header band · step tracker · info tiles · sections.
   ===================================================================== */

const P = {
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>,
  school: <><path d="m3 9 9-5 9 5-9 5-9-5Z" /><path d="M7 11.5V16c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
};
export const DetailIcon = ({ name, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name] || P.info}</svg>
);

export const initialsOf = (name = '') =>
  String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '•';

/* ---- header: avatar/icon, kicker, title, subtitle, status chips, close ---- */
export function DetailHeader({ kicker, title, subtitle, avatar, icon, chips = [], onClose, closeRef, closeLabel = 'Close', titleId, children }) {
  return (
    <header className="dc-head">
      <span className="dc-avatar" aria-hidden="true">{avatar ?? <DetailIcon name={icon || 'info'} size={22} />}</span>
      <div className="dc-head-text">
        {kicker && <span className="dc-kicker">{kicker}</span>}
        <h2 id={titleId}>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
        {!!chips.length && <div className="dc-chips">{chips.map((c, i) => c && <StatusChip key={i} status={c.status} category={c.category}>{c.label}</StatusChip>)}</div>}
        {children}
      </div>
      {onClose && (
        <button type="button" ref={closeRef} className="dc-close" aria-label={closeLabel} onClick={onClose}>
          <DetailIcon name="close" size={18} />
        </button>
      )}
    </header>
  );
}

/* ---- tiles: small label above a bold value ---- */
export function InfoGrid({ items, columns }) {
  return (
    <dl className="dc-info" style={columns ? { '--dc-cols': columns } : undefined}>
      {items.filter(Boolean).map(({ label, value, chip, category, wide, href }) => {
        const empty = value === null || value === undefined || value === '';
        return (
          <div className={`dc-tile${wide ? ' wide' : ''}`} key={label}>
            <dt>{label}</dt>
            <dd>
              {empty ? <span className="dc-empty">—</span>
                : chip ? <StatusChip status={String(value)} category={category} />
                : href ? <a href={href}>{String(value)}</a>
                : String(value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function DetailSection({ title, icon, count, children }) {
  return (
    <section className="dc-section">
      <h3><span className="dc-section-icon"><DetailIcon name={icon || 'info'} size={16} /></span>{title}{count != null && <em>{count}</em>}</h3>
      {children}
    </section>
  );
}

/* ---- step tracker (Draft → Ready → Pending → Processed) ---- */
export function StepTracker({ steps, current }) {
  return (
    <ol className="dc-steps" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'cur' : ''} aria-current={i === current ? 'step' : undefined}>
          {i < current ? '✓ ' : ''}{s}
        </li>
      ))}
    </ol>
  );
}

/* ---- breadcrumbs + back button for full-page detail views ---- */
export function Breadcrumbs({ items }) {
  return (
    <nav className="dc-crumbs" aria-label="Breadcrumb">
      {items.map((it, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span aria-hidden="true">›</span>}
          {it.onClick ? <a role="button" tabIndex={0} onClick={it.onClick} onKeyDown={(e) => e.key === 'Enter' && it.onClick()}>{it.label}</a> : <b>{it.label}</b>}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function DetailCard({ children, className = '' }) {
  return <article className={`dc-card ${className}`}>{children}</article>;
}

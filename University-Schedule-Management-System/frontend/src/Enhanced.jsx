import { createContext, useContext } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './administrator-student-directory.css';
import './enhanced.css';
import './enhanced-pages.css';

// Pages opened from a sidebar group (EnhancedHub.jsx) or on their own use the enhanced layout; the same component opened
// from a sidebar subsection keeps its previous one. null = previous layout, {embedded} = inside a tab, {onBack} = own page.
export const EnhancedContext = createContext(null);
export const useEnhanced = () => useContext(EnhancedContext);

export const initialsOf = name => String(name || '?').trim().split(/\s+/).filter(word => !/^(dr|eng|prof)\.?$/i.test(word)).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
// Short mark of something that is not a person: a course (CSEN) or a term (W26).
export const markOf = text => { const value = String(text || ''); const term = /^(\w)\w+\s+\d{2}(\d{2})/.exec(value); return term ? `${term[1]}${term[2]}` : (/^[A-Za-z]+/.exec(value)?.[0] || '—').slice(0, 4).toUpperCase(); };
const CloseIcon = () => <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>;

// Page title with the back arrow. Inside a tab the title is the tab itself, so only the introduction and actions are shown.
export function PageHead({ title, intro, actions }) {
  const enhanced = useEnhanced();
  // Without a title (a page shown inside a section, whose own header already has the back arrow and ⓘ),
  // no title row is drawn: only the intro and actions below.
  if (enhanced?.onBack && title) return <>
    <div className="feature-view-head"><PageTitleBack onBack={enhanced.onBack}><h1>{title}</h1></PageTitleBack>{actions}</div>
    {intro && <p className="eh-intro">{intro}</p>}
  </>;
  return actions || intro ? <div className="eh-toolbar">{intro ? <p>{intro}</p> : <span/>}{actions}</div> : null;
}

// Loading placeholder: the shimmer of every enhanced list, or the page's previous loading text.
export function Loading({ rows = 5, label, children }) {
  return useEnhanced() ? <ListSkeleton rows={rows} label={label}/> : children;
}

// Red message under a field, as on the login page. It shakes every time it appears.
export const FieldError = ({ id, children }) => children ? <small className="field-error" id={id} role="alert">{children}</small> : null;

/* List with details, laid out as the Student directory of the administrator.
   rows: [{id, name, sub, cells: [], badge: [text, tone], extra, label}] */
export function Directory({ label, head, note, actions, columns = [], template, rows, selectedId, onSelect, onDeselect, onRowClick, onBackToList, loading, loadingLabel, error, onRetry, empty, detail, detailLabel, className = '' }) {
  const enhanced = useEnhanced();
  const expandSelectedStudent = Boolean(enhanced?.studentSelected && detail);
  const grid = template || ['minmax(220px, 1.6fr)', ...columns.slice(1).map(() => 'minmax(110px, 1fr)')].join(' ');
  const activateRow = row => {
    if (selectedId != null && selectedId === row.id) {
      if (onDeselect) onDeselect(row);
      else if (onBackToList) onBackToList();
      else onSelect(row);
      return;
    }
    onSelect(row);
  };
  return <div className={`admin-directory-layout eh-directory ${className}${detail ? ' has-detail' : ''}${expandSelectedStudent ? ' eh-student-expanded-detail' : ''}`} style={{ '--eh-columns': grid }}>
    <section className="admin-directory-list" aria-label={label} aria-busy={Boolean(loading)}>
      <div className="admin-directory-list-head"><div><h2>{loading && !rows.length ? loadingLabel || 'Loading…' : head}</h2>{note && <small role="status">{note}</small>}</div>{actions && <div className="eh-list-actions">{actions}</div>}</div>
      {error ? <div className="eh-state" role="alert"><p>{error}</p>{onRetry && <button type="button" className="secondary-button" onClick={onRetry}>Try again</button>}</div>
        : loading && !rows.length ? <ListSkeleton inset rows={6} label={loadingLabel}/>
        : !rows.length ? <p>{empty}</p>
        : <div className="admin-directory-table">
          <div className="admin-directory-columns" aria-hidden="true">{columns.map(column => <span key={column}>{column}</span>)}</div>
          <div className="admin-directory-rows">{rows.map(row => {
            const content = <>
              <span className="admin-directory-person"><span className={`admin-directory-avatar${row.mark ? ' is-mark' : ''}`} aria-hidden="true">{row.mark || initialsOf(row.name)}</span><span className="admin-directory-person-copy"><b>{row.name}</b>{row.sub && <small>{row.sub}</small>}</span></span>
              {(row.cells || []).map((cell, index) => <span className="admin-directory-cell" key={index}>{cell}</span>)}
              {row.badge && <span className={`admin-directory-badge ${row.badge[1] || 'neutral'}`}>{row.badge[0]}</span>}
              {row.extra}
            </>;
            const classes = `admin-directory-row${selectedId === row.id ? ' is-selected' : ''}`;
            return onSelect && row.action ? <div key={row.id} className={`${classes} is-static eh-row-selectable`} role="button" tabIndex={0} aria-pressed={selectedId === row.id} aria-label={row.label || `Select ${row.name}`}
                onClick={event => { if (!event.target.closest('button, select, input, a')) activateRow(row); }}
                onKeyDown={event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateRow(row); } }}>
                {content}<div className="eh-row-actions" onClick={event => event.stopPropagation()}>{row.action}</div>
              </div>
              : onSelect ? <button type="button" key={row.id} className={classes} aria-pressed={selectedId === row.id} aria-label={row.label} disabled={row.disabled} onClick={() => activateRow(row)}>{content}</button>
              : onRowClick ? <div key={row.id} className={`${classes} is-static is-row-clickable`} role="button" tabIndex={0} aria-label={row.label || `Open ${row.name}`}
                  onClick={event => { if (!event.target.closest('select, .ss, button, input, a')) onRowClick(row); }}
                  onKeyDown={event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onRowClick(row); } }}>
                  {content}
                </div>
              : <div key={row.id} className={`${classes} is-static`}>{content}</div>;
          })}</div>
        </div>}
    </section>
    <section className="admin-directory-detail eh-detail" aria-label={detailLabel} aria-hidden={!detail}>
      {expandSelectedStudent && onBackToList && <button type="button" className="eh-directory-back" onClick={onBackToList} aria-label="Back to requests">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m0 0 7 7m-7-7 7-7"/></svg>
        <span>Back to requests</span>
      </button>}
      {detail}
    </section>
  </div>;
}

export function DetailHead({ name, mark, kicker, sub, actions, onClose, closeLabel = 'Close details' }) {
  return <div className="admin-directory-detail-head">
    <span className="admin-directory-avatar large" aria-hidden="true">{mark || initialsOf(name)}</span>
    <div><span className="admin-directory-kicker">{kicker}</span><h2>{name}</h2>{sub && <p>{sub}</p>}</div>
    <div className="admin-directory-actions">{actions}<button type="button" className="admin-directory-close" aria-label={closeLabel} onClick={onClose}><CloseIcon/></button></div>
  </div>;
}

// A titled group of facts, centred in three columns as in the administrator's details.
export function DetailSection({ title, aside, fields, children }) {
  return <section className="admin-directory-info-section"><h3>{title}{aside && <span className="eh-section-aside">{aside}</span>}</h3>
    {fields && <dl className="admin-directory-info-fields">{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === undefined || value === null || value === '' ? '—' : value}</dd></div>)}</dl>}
    {children}
  </section>;
}

// Switch between two views of one tab.
export function Segments({ label, options, value, onChange, className = '' }) {
  return <div className={`eh-segments ${className}`.trim()} role="group" aria-label={label}>{options.map(([key, text]) => <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}</div>;
}

import { useState } from 'react';

// One page that holds several related pages as tabs, with a search bar to jump to the one you want.
// tabs: [{ key, label, keywords?, render }]
export default function WorkspaceHubPage({ title, tabs }) {
  const [current, setCurrent] = useState(tabs[0]?.key);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? tabs.filter(t => `${t.label} ${t.keywords || ''}`.toLowerCase().includes(q)) : tabs;
  const active = tabs.find(t => t.key === current) || tabs[0];

  function open(tab) { setCurrent(tab.key); setQuery(''); }

  return (
    <section className="hub-page">
      <style>{`.hub-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 16px}
.hub-search{flex:1 1 260px;max-width:420px;padding:10px 14px;border-radius:12px;border:1px solid var(--md-outline-v);background:var(--md-surface-c);color:var(--md-on-surface);font:inherit}
.hub-search:focus{outline:2px solid var(--md-primary);outline-offset:1px}
.hub-tabs{display:flex;flex-wrap:wrap;gap:6px}
.hub-tabs button{all:unset;cursor:pointer;padding:8px 14px;border-radius:999px;font-size:.88rem;color:var(--md-on-surface-v);background:var(--md-surface-ch);transition:background .15s}
.hub-tabs button:hover,.hub-tabs button:focus-visible{background:var(--md-primary-c)}
.hub-tabs button[aria-selected="true"]{background:var(--md-primary-c);color:var(--md-on-primary-c);font-weight:600}
.hub-empty{color:var(--md-on-surface-v)}`}</style>
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {title}</div>
          <h1>{title}</h1>
        </div>
      </div>
      <div className="hub-bar">
        <input className="hub-search" type="search" value={query} placeholder={`Search ${title.toLowerCase()}…`} aria-label={`Search ${title}`}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && shown[0]) open(shown[0]); }} />
        <div className="hub-tabs" role="tablist">
          {shown.length === 0 && <span className="hub-empty">Nothing matches “{query}”.</span>}
          {shown.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={active?.key === t.key} onClick={() => open(t)}>{t.label}</button>
          ))}
        </div>
      </div>
      <div role="tabpanel" key={active?.key}>{active?.render()}</div>
    </section>
  );
}

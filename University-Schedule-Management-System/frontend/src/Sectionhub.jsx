import {useEffect, useState} from 'react';

// One page that groups related existing pages as tabs (same look as Schedule swap).
// Each tab renders an existing page component unchanged; only the page title lives here.
// tabs: [{id, label, render: () => JSX}]
export default function SectionHub({title, intro, tabs, initialTab}) {
  const first = tabs[0]?.id;
  const [tab, setTab] = useState(tabs.some((t) => t.id === initialTab) ? initialTab : first);
  useEffect(() => {
    if (tabs.some((t) => t.id === initialTab)) setTab(initialTab);
  }, [initialTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = tabs.find((t) => t.id === tab) || tabs[0];

  return (
    <section className="hub-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> {title}</div>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
      </div>
      <div className="swap-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={current.id === t.id}
            className={`swap-tab ${current.id === t.id ? 'is-active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="hub-body" key={current.id}>{current.render()}</div>
    </section>
  );
}
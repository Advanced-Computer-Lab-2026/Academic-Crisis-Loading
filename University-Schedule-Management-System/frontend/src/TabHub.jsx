import { useState } from 'react';
import './advisingschedulebuilder.css';

// Shared layout for pages that merge several services into one page, one tab each.
// tabs: [[key, label, render()], ...]
export default function TabHub({ title, tabs, initialTab }) {
  const [tab, setTab] = useState(tabs.some(t => t[0] === initialTab) ? initialTab : tabs[0][0]);
  const current = tabs.find(t => t[0] === tab) || tabs[0];
  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {title}</div>
          <h1>{title}</h1>
        </div>
      </div>
      <div className="asb-tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={current[0] === key} className={current[0] === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">{current[2]()}</div>
    </section>
  );
}

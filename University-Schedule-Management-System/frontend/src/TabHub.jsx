import { useEffect, useId, useRef, useState } from 'react';
import './advisingschedulebuilder.css';
import './tab-hub.css';
import PageTitleBack from './PageTitleBack.jsx';
import { useSectionHelp } from './sectionHelp.jsx';

// Shared layout for pages that merge several services into one page, one tab each.
// tabs: [[key, label, render()], ...]. Pass activeTab and onTabChange to control the open tab from outside.
export default function TabHub({ title, tabs, initialTab, help, hideBreadcrumb = false, onBackToDashboard, activeTab, onTabChange, beforeTabs, tabsActions, helpInHead = false, className = '' }) {
  const [ownTab, setOwnTab] = useState(tabs.some(t => t[0] === initialTab) ? initialTab : tabs[0][0]);
  const tab = activeTab ?? ownTab;
  const [helpOpen, setHelpOpen] = useState(false);
  // The section's own help line (same on every tab) wins over a page's help.
  const sectionHelp = useSectionHelp();
  const helpContent = sectionHelp ? <span className="tab-hub-help-text">{sectionHelp}</span> : help;
  const helpId = useId();
  const current = tabs.find(t => t[0] === tab) || tabs[0];
  const listRef = useRef(null);
  // Where the tabs scroll sideways (phones), the open one stays in view.
  useEffect(() => {
    const list = listRef.current;
    const button = list?.querySelector('.is-active');
    if (button && list.scrollWidth > list.clientWidth) list.scrollTo({ left: button.offsetLeft - list.offsetLeft - (list.clientWidth - button.offsetWidth) / 2 });
  }, [current[0]]);
  const helpButton = helpContent && <div className="tab-hub-help" onKeyDown={event => { if (event.key === 'Escape') { setHelpOpen(false); event.currentTarget.querySelector('button')?.focus(); } }}>
    <button type="button" className="tab-hub-help-button" aria-label="How to use this page" aria-expanded={helpOpen} aria-controls={helpId} onClick={() => setHelpOpen(open => !open)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
    </button>
    {helpOpen && <div id={helpId} className="tab-hub-help-panel" role="region" aria-label="How to use this page"><h2>How to use this page</h2>{helpContent}</div>}
  </div>;
  const tabList = <div className="asb-tabs" role="tablist" ref={listRef}>
    {tabs.map(([key, label]) => (
      <button key={key} type="button" role="tab" aria-selected={current[0] === key} className={current[0] === key ? 'is-active' : ''} onClick={() => onTabChange ? onTabChange(key) : setOwnTab(key)}>{label}</button>
    ))}
  </div>;
  return (
    <section className={`schedule-page${className ? ` ${className}` : ''}`}>
      <div className="feature-view-head">
        <div>
          {!hideBreadcrumb && <div className="breadcrumb">University services › {title}</div>}
          {onBackToDashboard ? <PageTitleBack onBack={onBackToDashboard} noHelp><h1>{title}</h1></PageTitleBack> : <h1>{title}</h1>}
        </div>
        {(!tabsActions || helpInHead) && helpButton}
      </div>
      {beforeTabs}
      {tabsActions
        ? <div className="tab-hub-tabs-row">{tabList}{!helpInHead && helpButton}{tabsActions}</div>
        : tabList}
      <div role="tabpanel">{current[2]()}</div>
    </section>
  );
}

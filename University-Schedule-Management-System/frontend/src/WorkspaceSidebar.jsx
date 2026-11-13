import { useState } from 'react';
import './workspace-feedback.css';

export default function WorkspaceSidebar({ features, active, onNavigate }) {
  const [collapsed, setCollapsed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const expanded = !collapsed || hovered || keyboardFocus;

  function toggleSidebar() {
    setCollapsed(value => !value);
    setHovered(false);
    setKeyboardFocus(false);
  }

  return (
    <aside
      className={`sidebar workspace-sidebar${expanded ? '' : ' is-collapsed'}`}
      onPointerEnter={event => {
        if (event.pointerType !== 'touch') setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => setHovered(false)}
      onFocusCapture={event => {
        if (event.target.matches(':focus-visible')) setKeyboardFocus(true);
      }}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardFocus(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          setCollapsed(true);
          setHovered(false);
          setKeyboardFocus(false);
        }
      }}
    >
      <div className="sidebar-heading">
        <div className="sidebar-title">Workspace</div>
      </div>

      <nav id="workspace-navigation" aria-label="Workspace">
        <button
          type="button"
          className={`side-link ${active === 'home' ? 'chosen' : ''}`}
          onClick={() => onNavigate('home')}
          aria-label="Overview"
          aria-current={active === 'home' ? 'page' : undefined}
          title="Overview"
        >
          <span className="nav-icon" aria-hidden="true">⌂</span>
          <span className="sidebar-label">Overview</span>
        </button>

        {features.map((item, index) => {
          if (String(item.id) === '5') return null;
          const chosen = active === String(item.id) || (active === 'profile' && item.id === 4);
          return (
            <button
              type="button"
              key={`${item.id}-${index}`}
              className={`side-link ${chosen ? 'chosen' : ''}`}
              onClick={() => onNavigate(String(item.id))}
              aria-label={item.title}
              aria-current={chosen ? 'page' : undefined}
              title={item.title}
            >
              <span className="nav-icon" aria-hidden="true">
                {['◷', '▤', '◎', '◇', '□'][index % 5]}
              </span>
              <span className="sidebar-label">{item.title}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="sidebar-toggle"
          onClick={toggleSidebar}
          aria-label={collapsed ? 'Keep sidebar expanded' : 'Collapse sidebar'}
          title={collapsed ? 'Keep sidebar expanded' : 'Collapse sidebar'}
          aria-expanded={expanded}
          aria-controls="workspace-navigation"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d={collapsed ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6'} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="sidebar-label">{collapsed ? 'Keep expanded' : 'Collapse sidebar'}</span>
        </button>
      </div>
    </aside>
  );
}

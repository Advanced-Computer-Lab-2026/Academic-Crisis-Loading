import { Fragment, useId, useState } from 'react';
import './workspace-feedback.css';

export default function WorkspaceSidebar({ features, active, onNavigate, role }) {
  const [collapsed, setCollapsed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [schedulingOpen, setSchedulingOpen] = useState(true);
  const schedulingMenuId = useId();
  const expanded = !collapsed || hovered || keyboardFocus;
  const isAdvisor = role === 'advisor';
  const isNormalStudent = role === 'normal-student';
  const isAdvisingStudent = role === 'advising-student';
  const schedulingChildIds = isNormalStudent ? ['31', '34'] : isAdvisingStudent ? ['31', '119'] : [];
  const schedulingItems = schedulingChildIds
    .map(id => features.find(item => String(item.id) === id))
    .filter(Boolean);

  function featureLink(item, index, title = item.title, extraClass = '') {
    const chosen = active === String(item.id) || (active === 'profile' && item.id === 4);
    return (
      <button
        type="button"
        key={`${item.id}-${index}`}
        className={`side-link ${extraClass} ${chosen ? 'chosen' : ''}`}
        onClick={() => onNavigate(String(item.id))}
        aria-label={title}
        aria-current={chosen ? 'page' : undefined}
        title={title}
      >
        <span className="sidebar-label">{title}</span>
      </button>
    );
  }

  function toggleSidebar() {
    setCollapsed(value => !value);
    setHovered(false);
    setKeyboardFocus(false);
  }

  let lastGroup = null;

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
          <span className="sidebar-label">Overview</span>
        </button>

        {features.map((item, index) => {
          const itemId = String(item.id);
          if (itemId === '5' || itemId === '49') return null;
          if (isAdvisor && ['51', '52', '53'].includes(itemId)) return null;
          if (isNormalStudent && itemId === '34') return null;
          if (isAdvisingStudent && itemId === '119') return null;

          const showGroup = item.group && item.group !== lastGroup;
          if (item.group) lastGroup = item.group;
          const groupHeader = showGroup && <div className="side-group" role="presentation">{item.group}</div>;

          if ((isNormalStudent || isAdvisingStudent) && itemId === '31') {
            const schedulingActive = schedulingChildIds.includes(String(active));
            return (
              <Fragment key="scheduling-group">
                {groupHeader}
                <div className="scheduling-nav-group">
                  <button
                    type="button"
                    className={`side-link scheduling-toggle ${schedulingActive ? 'chosen' : ''}`}
                    onClick={() => setSchedulingOpen(value => !value)}
                    aria-label="Scheduling"
                    aria-expanded={schedulingOpen}
                    aria-controls={schedulingMenuId}
                    title="Scheduling"
                  >
                    <span className="sidebar-label">Scheduling</span>
                    <svg className="scheduling-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <div id={schedulingMenuId} className="scheduling-submenu" hidden={!schedulingOpen}>
                    {schedulingItems.map((child, childIndex) =>
                      featureLink(
                        child,
                        childIndex,
                        String(child.id) === '31'
                          ? (isAdvisingStudent ? 'My schedule' : 'My Schedule')
                          : (isNormalStudent ? 'Schedule swap' : 'Slot-Change request'),
                        'scheduling-sub-link'
                      )
                    )}
                  </div>
                </div>
              </Fragment>
            );
          }
          return (
            <Fragment key={`${item.id}-${index}`}>
              {groupHeader}
              {featureLink(item, index)}
            </Fragment>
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
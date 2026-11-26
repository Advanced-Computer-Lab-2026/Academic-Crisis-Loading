import {useEffect, useId, useRef, useState} from 'react';
import {normalizeRole, roleNames} from './features.js';
import './workspace-feedback.css';

export default function WorkspaceAccountControls({user, role, active, unreadCount, onNavigate, onSignOut, busy}) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const initialItem = useRef(0); // -1 = opened by hover, so focus stays where it is
  const hoverTimer = useRef(0);
  const menuId = useId();
  const name = user.name || user.fullName || 'Your account';
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const accountType = roleNames[normalizeRole(role || user.role)] || 'University account';
  const notificationLabel = unreadCount === null ? 'Notifications' : `Notifications, ${unreadCount} unread`;
  const profileLabel = `View profile for ${name}`;
  const accountMenuLabel = `Account options for ${name}, ${accountType}`;

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  // Mouse only: on touch screens a tap keeps working as a normal click.
  function hoverOpen(event) {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(hoverTimer.current);
    if (!open) { initialItem.current = -1; setOpen(true); }
  }

  // Short delay so the menu doesn't vanish if the pointer slips off for a moment.
  function hoverClose(event) {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      if (!menu.current?.querySelector(':focus-visible')) setOpen(false);
    }, 180);
  }

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll('[role="menuitem"]:not(:disabled)');
    if (initialItem.current >= 0) items?.[Math.min(initialItem.current, items.length - 1)]?.focus();
    const closeOnEscape = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', closeOnEscape);
    const closeOutside = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  function closeMenu() {
    setOpen(false);
    trigger.current?.focus();
  }

  function menuKeyDown(event) {
    if (event.key === 'Tab') {
      requestAnimationFrame(() => setOpen(false));
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    const items = [...menu.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    const index = items.indexOf(document.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      items[next]?.focus();
    }
  }

  return (
    <div className="account-area workspace-account-controls">
      <button type="button" className={`header-notifications${active === '5' ? ' is-current' : ''}`}
        onClick={() => onNavigate('5')} aria-label={notificationLabel} title={notificationLabel}
        aria-current={active === '5' ? 'page' : undefined}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
        </svg>
        <span className="header-notification-count" aria-live="polite" aria-atomic="true">
          {unreadCount > 0 && <span aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          <span className="header-sr-only">{unreadCount === null ? '' : `${unreadCount} unread notifications`}</span>
        </span>
      </button>

      <div className="header-account" ref={root} onPointerEnter={hoverOpen} onPointerLeave={hoverClose}>
        <div className="header-account-main">
          <div className="header-account-identity">
            <strong>{name}</strong>
            <small>{accountType}</small>
          </div>
          <button type="button" className="header-account-avatar" aria-label={profileLabel} title="View profile" onClick={() => { setOpen(false); onNavigate('profile'); }}>
            {initials}
          </button>
          <button type="button" className={`header-account-trigger${open ? ' is-open' : ''}`} ref={trigger}
          aria-label={accountMenuLabel} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
          onClick={event => {
            // A mouse click right after hovering must not close the menu again.
            if (event.nativeEvent.pointerType === 'mouse') { setOpen(true); return; }
            initialItem.current = 0;
            setOpen(value => !value);
          }}
          onKeyDown={event => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              initialItem.current = event.key === 'ArrowUp' ? 1 : 0;
              setOpen(true);
              if (open) menu.current?.querySelectorAll('[role="menuitem"]:not(:disabled)')[initialItem.current]?.focus();
            }
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
        </div>
        {open && (
          <div className="header-account-menu" id={menuId} role="menu" aria-label="Account" ref={menu} onKeyDown={menuKeyDown}>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => { closeMenu(); onNavigate('profile'); }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>
              View profile
            </button>
            <button type="button" role="menuitem" tabIndex={-1} className="header-account-signout" disabled={busy} onClick={() => { closeMenu(); onSignOut(); }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4M8 12h13"/></svg>
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
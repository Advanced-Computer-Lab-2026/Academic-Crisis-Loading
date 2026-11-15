import {useEffect, useId, useRef} from 'react';
import './workspace-feedback.css';

export default function NotificationDetailsDialog({notification, formattedTime, busy, error, returnFocusRef, onMarkRead, onClose, toast}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
      else returnFocusRef.current?.querySelector('[aria-pressed="true"]')?.focus();
    };
  }, []);

  useEffect(() => {
    if (!dialogRef.current?.contains(document.activeElement)) closeRef.current?.focus();
  }, [notification.isRead]);

  function keepFocusInDialog(event) {
    if (event.key !== 'Tab') return;
    const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog ref={dialogRef} className="notification-details-dialog" aria-labelledby={titleId} aria-describedby={messageId}
      onKeyDown={keepFocusInDialog} onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}>
      <header className="notification-details-heading">
        <button ref={closeRef} type="button" className="notification-details-close" aria-label="Close notification" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
        <span className="notification-type">{(notification.type || 'general').replace(/[_-]+/g, ' ')}</span>
        <h2 id={titleId}>{notification.title || 'Notification'}</h2>
        <div className="notification-details-meta">
          {formattedTime && <time className="notification-time" dateTime={notification.createdAt}>{formattedTime}</time>}
          <span className={`notification-read-status${notification.isRead ? ' is-read' : ''}`} role="status">{notification.isRead ? 'Read' : 'Unread'}</span>
        </div>
      </header>
      <div className="notification-details-body">
        <p id={messageId}>{notification.message}</p>
        {error && <div className="notice error-notice" role="alert">{error}</div>}
      </div>
      {!notification.isRead && <div className="notification-details-actions">
        <button type="button" className="mark-read-button" disabled={busy} aria-busy={busy} onClick={onMarkRead}>{busy ? 'Marking...' : 'Mark as read'}</button>
      </div>}
      {toast}
    </dialog>
  );
}

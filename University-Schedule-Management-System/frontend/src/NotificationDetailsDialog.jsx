import {useEffect, useId, useRef} from 'react';
import { DetailHeader, InfoGrid } from './DetailCard.jsx';
import './workspace-feedback.css';

export default function NotificationDetailsDialog({notification, formattedTime, busy, error, returnFocusRef, onMarkRead, onClose}) {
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
    <dialog ref={dialogRef} className="notification-details-dialog dc-dialog" aria-labelledby={titleId} aria-describedby={messageId}
      onKeyDown={keepFocusInDialog} onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}>
      <DetailHeader kicker="NOTIFICATION" icon="bell" title={notification.title || 'Notification'} titleId={titleId}
        onClose={onClose} closeRef={closeRef} closeLabel="Close notification"
        chips={[{status: notification.isRead ? 'Read' : 'Unread', label: notification.isRead ? 'Read' : 'Unread'}]} />
      <div className="dc-body notification-details-body">
        <InfoGrid columns={2} items={[
          {label: 'Type', value: String((notification.type || 'general').replace(/[_-]+/g, ' ')).replace(/\b\w/g, c => c.toUpperCase())},
          {label: 'Received', value: formattedTime}
        ]} />
        <p id={messageId} className="dc-message">{notification.message}</p>
        {error && <div className="notice error-notice" role="alert">{error}</div>}
      </div>
      {!notification.isRead && <div className="notification-details-actions">
        <button type="button" className="mark-read-button" disabled={busy} aria-busy={busy} onClick={onMarkRead}>{busy ? 'Marking...' : 'Mark as read'}</button>
      </div>}
    </dialog>
  );
}
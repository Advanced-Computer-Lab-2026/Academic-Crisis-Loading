import ListSkeleton from './ListSkeleton.jsx';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import NotificationDetailsDialog from './NotificationDetailsDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './notifications-page.css';

function userRef(user) {
  return user?.id || user?._id || user?.studentId || user?.email || '';
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
}

async function request(base, path, token, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(options.body ? {'Content-Type': 'application/json'} : {}),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || data.error || 'Request failed');
  return data;
}

export default function NotificationsPage({base, token, user, onUnreadCountChange, onBackToDashboard, backLabel = 'Back'}) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const filtersRef = useRef(null);
  const listRef = useRef(null);
  const id = useMemo(() => userRef(user), [user]);
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({userId: id});
      const data = await request(base, `/api/notifications?${query}`, token);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
      onUnreadCountChange?.(data.unreadCount || 0);
    } catch (err) {
      setError(err.message || 'We could not load your notifications.');
    } finally {
      setLoading(false);
    }
  }, [base, id, token, onUnreadCountChange]);

  useEffect(() => {
    load();
  }, [load]);

  async function markOneRead(notification) {
    if (notification.isRead) return notification;
    const data = await request(base, `/api/notifications/${notification.id}/read`, token, {
      method: 'PATCH',
      body: JSON.stringify({})
    });
    const updated = data.notification || {...notification, isRead: true, readAt: new Date().toISOString()};
    setNotifications((items) => items.map((item) => item.id === notification.id ? updated : item));
    setUnreadCount((count) => Math.max(0, count - 1));
    onUnreadCountChange?.(Math.max(0, unreadCount - 1), true);
    return updated;
  }

  async function markNotificationRead(notification) {
    if (busyId || notification.isRead) return;
    setBusyId(notification.id);
    setError('');
    setSuccess('');
    try {
      await markOneRead(notification);
      setSuccess('Notification marked as read.');
      if (filter === 'unread' && !selectedId) {
        requestAnimationFrame(() => {
          const next = listRef.current?.querySelector('.notification-open') || filtersRef.current?.querySelector('[aria-pressed="true"]');
          next?.focus();
        });
      }
    } catch (err) {
      setError(err.message || 'We could not mark that notification as read.');
    } finally {
      setBusyId('');
    }
  }

  async function markAllRead() {
    if (busyId) return;
    setBusyId('all');
    setError('');
    setSuccess('');
    try {
      await request(base, '/api/notifications/read-all', token, {
        method: 'PATCH',
        body: JSON.stringify({userId: id})
      });
      setNotifications((items) => items.map((item) => ({
        ...item,
        isRead: true,
        readAt: item.readAt || new Date().toISOString()
      })));
      setUnreadCount(0);
      onUnreadCountChange?.(0, true);
      setSuccess('All notifications marked as read.');
    } catch (err) {
      setError(err.message || 'We could not mark notifications as read.');
    } finally {
      setBusyId('');
    }
  }

  function requestMarkNotificationRead(notification) {
    if (busyId || notification.isRead) return;
    setError('');
    setSuccess('');
    setConfirmation({kind: 'one', notification});
  }

  function requestMarkAllRead() {
    if (busyId || !unreadCount) return;
    setError('');
    setSuccess('');
    setConfirmation({kind: 'all'});
  }

  function confirmMarkRead() {
    const target = confirmation;
    setConfirmation(null);
    if (target?.kind === 'all') markAllRead();
    else if (target?.kind === 'one') markNotificationRead(target.notification);
  }

  const visibleNotifications = notifications.filter(notification => filter === 'all' || (filter === 'read' ? notification.isRead : !notification.isRead));
  const selectedNotification = notifications.find(notification => notification.id === selectedId);
  const successToast = success && (
    <LoginSuccessToast
      key={success}
      topLayer
      message={success}
      onDismiss={dismissSuccess}
      dismissLabel="Dismiss notification confirmation"
    />
  );

  return (
    <section className="notifications-page" data-enhanced>
      {!selectedNotification && successToast}
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>&rsaquo;</span> Notifications</div>
          <div className="notifications-title-row">
            <button
              type="button"
              className="notifications-back"
              onClick={onBackToDashboard}
              aria-label={backLabel}
              title={backLabel}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M19 12H5M12 19l-7-7 7-7" />
              </svg>
            </button>
            <h1>Notifications</h1>
          </div>
        </div>
      </div>

      <div className="notification-controls" ref={filtersRef} role="group" aria-label="Filter notifications and manage read status">
        <button
          type="button"
          className={`unread-filter-button ${filter === 'all' ? 'active' : ''}`}
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All
        </button>
        <button
          type="button"
          className={`unread-filter-button ${filter === 'unread' ? 'active' : ''}`}
          aria-pressed={filter === 'unread'}
          onClick={() => setFilter('unread')}
        >
          Unread
        </button>
        <button
          type="button"
          className={`unread-filter-button ${filter === 'read' ? 'active' : ''}`}
          aria-pressed={filter === 'read'}
          onClick={() => setFilter('read')}
        >
          Read
        </button>
        <button
          type="button"
          className="mark-read-button"
          disabled={!unreadCount || !!busyId || loading}
          aria-busy={busyId === 'all'}
          onClick={requestMarkAllRead}
        >
          {busyId === 'all' ? 'Marking...' : 'Mark all as read'}
        </button>
      </div>

      {error && !selectedNotification && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {loading ? (
        <ListSkeleton label="Loading notifications..." />
      ) : visibleNotifications.length ? (
        <div className="notification-list" ref={listRef}>
          {visibleNotifications.map((notification) => {
            return (
              <article
                key={notification.id}
                className={`notification-item ${notification.isRead ? '' : 'unread'}`}
                onClick={event => {
                  if (event.target.closest('button')) return;
                  setError('');
                  setSuccess('');
                  setSelectedId(notification.id);
                }}
              >
                <button type="button" className="notification-content notification-open" onClick={() => { setError(''); setSuccess(''); setSelectedId(notification.id); }}
                  aria-label={`View notification: ${notification.title || 'Notification'}`} aria-haspopup="dialog">
                  <div className="notification-header">
                    <span className="notification-type">{(notification.type || 'general').replace(/[_-]+/g, ' ')}</span>
                    <time className="notification-time" dateTime={notification.createdAt}>{formatTime(notification.createdAt)}</time>
                  </div>
                  <h3>{notification.title}</h3>
                  <p>{notification.message}</p>
                  <small>{notification.isRead ? 'Read' : 'Unread'} · View notification</small>
                </button>
                {!notification.isRead && (
                  <button type="button" className="mark-read-button notification-mark-read" disabled={!!busyId}
                    aria-label={`Mark as read: ${notification.title || 'Notification'}`} aria-busy={busyId === notification.id || busyId === 'all'}
                    onClick={() => requestMarkNotificationRead(notification)}>
                    {busyId === notification.id || busyId === 'all' ? 'Marking...' : 'Mark as read'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-feature">
          <div className="empty-icon">!</div>
          <div>
            <b>{filter === 'all' ? 'No notifications' : filter === 'unread' ? 'No unread notifications' : 'No read notifications'}</b>
            <p>{filter === 'all' ? 'You do not have any notifications to review right now.' : filter === 'unread' ? 'You’re all caught up.' : 'Notifications you mark as read will appear here.'}</p>
          </div>
        </div>
      )}
      {selectedNotification && (
        <NotificationDetailsDialog notification={selectedNotification} formattedTime={formatTime(selectedNotification.createdAt)}
          returnFocusRef={filtersRef}
          busy={!!busyId} error={error} onClose={() => { setSelectedId(null); setError(''); }}
          onMarkRead={() => requestMarkNotificationRead(selectedNotification)}
          toast={successToast} />
      )}
      {confirmation && (
        <AccountStatusConfirmation
          message="Are you sure you want to mark as read?"
          dismissLabel="Close mark-as-read confirmation"
          onCancel={() => setConfirmation(null)}
          onConfirm={confirmMarkRead}
        />
      )}
    </section>
  );
}

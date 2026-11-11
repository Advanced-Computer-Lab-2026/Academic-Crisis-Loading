import {useCallback, useEffect, useMemo, useState} from 'react';

function userRef(user) {
  return user?.id || user?._id || user?.studentId || user?.email || '';
}

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
}

// Coordinator notifications are plain messages: clicking one only marks it as read.
// (Listed here so words like "refund" in their text don't send the coordinator to the student wallet page.)
const COORDINATOR_TYPES = new Set([
  'graduation-plan-submitted',
  'exit-exam-request',
  'mandatory-removal-request',
  'extra-hours-request',
  'financial-reversal-request'
]);

function targetFor(notification) {
  if (COORDINATOR_TYPES.has(notification.type)) return null;
  if (notification.type === 'advising-membership') return 'profile';
  const text = `${notification.type || ''} ${notification.title || ''} ${notification.message || ''}`.toLowerCase();
  if (/wallet|payment|refund|balance/.test(text)) return '89';
  if (/transcript/.test(text)) return '55';
  if (/academic history|history/.test(text)) return '54';
  if (/advisor/.test(text)) return '15';
  if (/schedule draft|preference/.test(text)) return '62';
  if (/schedule|registered course|registration/.test(text)) return '49';
  if (/profile|account/.test(text)) return 'profile';
  return null;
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

export default function NotificationsPage({base, token, user, onOpen}) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const id = useMemo(() => userRef(user), [user]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({userId: id});
      if (unreadOnly) query.set('unread', 'true');
      const data = await request(base, `/api/notifications?${query}`, token);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      setError(err.message || 'We could not load your notifications.');
    } finally {
      setLoading(false);
    }
  }, [base, id, token, unreadOnly]);

  useEffect(() => {
    load();
  }, [load]);

  async function markOneRead(notification) {
    if (notification.isRead) return notification;
    const data = await request(base, `/api/notifications/${notification.id}/read`, token, {
      method: 'PATCH',
      body: JSON.stringify({userId: id})
    });
    const updated = data.notification || {...notification, isRead: true, readAt: new Date().toISOString()};
    setNotifications((items) => items.map((item) => item.id === notification.id ? updated : item));
    setUnreadCount((count) => Math.max(0, count - 1));
    return updated;
  }

  async function openNotification(notification) {
    setBusyId(notification.id);
    setError('');
    try {
      await markOneRead(notification);
      const target = targetFor(notification);
      if (target && onOpen) onOpen(target);
    } catch (err) {
      setError(err.message || 'We could not open that notification.');
    } finally {
      setBusyId('');
    }
  }

  async function markAllRead() {
    setBusyId('all');
    setError('');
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
    } catch (err) {
      setError(err.message || 'We could not mark notifications as read.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="notifications-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>&rsaquo;</span> Notifications</div>
          <h1>Notifications</h1>
          <p>Review updates from your university workspace.</p>
        </div>
        <span className="status-chip">{unreadCount} unread</span>
      </div>

      <div className="notification-controls">
        <button
          type="button"
          className={`unread-filter-button ${!unreadOnly ? 'active' : ''}`}
          onClick={() => setUnreadOnly(false)}
        >
          All
        </button>
        <button
          type="button"
          className={`unread-filter-button ${unreadOnly ? 'active' : ''}`}
          onClick={() => setUnreadOnly(true)}
        >
          Unread
        </button>
        <button
          type="button"
          className="mark-read-button"
          disabled={!unreadCount || busyId === 'all'}
          aria-busy={busyId === 'all'}
          onClick={markAllRead}
        >
          {busyId === 'all' ? 'Marking...' : 'Mark all as read'}
        </button>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {loading ? (
        <div className="empty-feature">Loading notifications...</div>
      ) : notifications.length ? (
        <div className="notification-list">
          {notifications.map((notification) => {
            const target = targetFor(notification);
            return (
              <button
                key={notification.id}
                type="button"
                className={`notification-item ${notification.isRead ? '' : 'unread'}`}
                style={{width: '100%', textAlign: 'left', cursor: busyId === notification.id ? 'wait' : 'pointer'}}
                disabled={busyId === notification.id}
                onClick={() => openNotification(notification)}
                title={target ? 'Open related service' : 'Mark as read'}
              >
                <div className="notification-content">
                  <div className="notification-header">
                    <span className="notification-type">{(notification.type || 'general').replace(/-/g, ' ')}</span>
                    <span className="notification-time">{formatTime(notification.createdAt)}</span>
                  </div>
                  <h3>{notification.title}</h3>
                  <p>{notification.message}</p>
                  <small>{notification.isRead ? 'Read' : target ? 'Click to open' : 'Click to mark as read'}</small>
                </div>
                {!notification.isRead && (
                  <span className="mark-read-button" aria-hidden="true">
                    New
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="empty-feature">
          <div className="empty-icon">!</div>
          <div>
            <b>No notifications</b>
            <p>You do not have any notifications to review right now.</p>
          </div>
        </div>
      )}
    </section>
  );
}
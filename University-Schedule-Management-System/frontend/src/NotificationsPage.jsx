import { useEffect, useState } from 'react';

async function request(base, path, token, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) throw Error(data?.message || data?.error || 'We could not complete that request.');
  return data;
}

function timeAgo(date) {
  const d = new Date(date);
  const secs = Math.floor((Date.now() - d) / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default function Notifications({ base, token }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const userId = token ? undefined : ''; // Use defaultUserId logic if needed

  async function loadNotifications() {
    setLoading(true);
    setError('');
    try {
      const data = await request(base, '/api/notifications?unread=' + (unreadOnly ? 'true' : 'false'), token);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadNotifications();
  }, [base, token, unreadOnly]);

  async function markAsRead(id) {
    try {
      await request(base, `/api/notifications/${id}/read`, token, {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (e) {
      setError(e.message);
    }
  }

  async function markAllAsRead() {
    try {
      await request(base, '/api/notifications/read-all', token, {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <section className="notifications-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Notifications</div>
          <h1>Notifications</h1>
          <p>Your recent system notifications and updates.</p>
        </div>
        <span className="status-chip">{unreadCount > 0 ? `${unreadCount} unread` : 'All read'}</span>
      </div>

      <div className="notification-controls">
        <button
          type="button"
          className={`unread-filter-button ${unreadOnly ? 'active' : ''}`}
          onClick={() => setUnreadOnly(false)}
        >
          All notifications
        </button>
        <button
          type="button"
          className={`unread-filter-button ${unreadOnly ? 'active' : ''}`}
          onClick={() => setUnreadOnly(true)}
        >
          Unread only ({unreadCount})
        </button>
        <button
          type="button"
          className="quiet-button"
          onClick={markAllAsRead}
          disabled={unreadCount === 0 || loading}
        >
          Mark all as read
        </button>
      </div>

      {loading ? (
        <div className="workflow-state">Loading notifications…</div>
      ) : error ? (
        <div className="notice error-notice">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      ) : notifications.length === 0 ? (
        <div className="workflow-state">
          {unreadOnly ? 'No unread notifications.' : 'No notifications yet.'}
        </div>
      ) : (
        <div className="notification-list">
          {notifications.map((n) => (
            <article
              key={n.id}
              className={`notification-item ${n.isRead ? '' : 'unread'}`}
            >
              <div className="notification-content">
                <div className="notification-header">
                  <span className="notification-type">{n.type}</span>
                  <span className="notification-time">{timeAgo(n.createdAt)}</span>
                </div>
                <h3>{n.title}</h3>
                <p>{n.message}</p>
                {n.readAt && <small>Read {new Date(n.readAt).toLocaleString()}</small>}
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  className="mark-read-button"
                  onClick={() => markAsRead(n.id)}
                  disabled={loading}
                  title="Mark as read"
                >
                  Mark as read
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

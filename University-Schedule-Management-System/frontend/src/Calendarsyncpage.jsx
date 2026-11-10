import { useEffect, useState } from 'react';


const MESSAGES = {
  denied: ['error', 'Permission was not given, so nothing was added to your calendar.'],
  'not-ready': ['error', 'Your schedule has not been processed yet, so it cannot be synchronized.'],
  'no-term': ['error', 'No teaching period is defined yet, so the schedule cannot be synchronized.'],
  error: ['error', 'We couldn’t sync your schedule. Please try again.']
};

export default function CalendarSyncPage({ base, token }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const result = p.get('calendar');
    if (!result) return;
    setNotice(result === 'synced'
      ? ['ok', `Done! ${p.get('count')} weekly events were added to your Google Calendar.`]
      : MESSAGES[result] || MESSAGES.error);
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  async function connect() {
    setBusy(true);
    setNotice(null);
    try {
      const r = await fetch(`${base.replace(/\/$/, '')}/api/calendar/connect`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.message || 'Something went wrong.');
      window.location.assign(data.url); // Google's permission screen
    } catch (err) {
      setNotice(['error', err.message]);
      setBusy(false);
    }
  }

  return (
    <section className="calendar-sync-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Calendar sync</div>
          <h1>Sync schedule to my calendar</h1>
          <p>Add your processed schedule to Google Calendar as weekly events.</p>
        </div>
        <span className="status-chip">Google</span>
      </div>

      {notice && (
        <div className={`notice ${notice[0] === 'error' ? 'error-notice' : ''}`} role={notice[0] === 'error' ? 'alert' : 'status'}>
          <span className="notice-icon">{notice[0] === 'error' ? '!' : '✓'}</span>
          <div>{notice[1]}</div>
        </div>
      )}

      <section className="data-card">
        <h3>Google Calendar</h3>
        <p className="muted">
          You will see Google’s permission screen. Your Google password is never shared with this app.
          Syncing again replaces the events added before, so nothing is duplicated.
        </p>
        <button type="button" className="action-submit" onClick={connect} disabled={busy}>
          {busy ? 'Opening Google…' : 'Connect Google Calendar'}
        </button>
      </section>
    </section>
  );
}
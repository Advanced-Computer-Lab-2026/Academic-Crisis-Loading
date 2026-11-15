import { useCallback, useEffect, useState } from 'react';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import './CalendarSyncPanel.css';
import googleCalendarLogo from './assets/calendar/google-calendar.png';
import outlookCalendarLogo from './assets/calendar/outlook-calendar.png';

const PROVIDERS = [
  { key: 'google', label: 'Google Calendar', logo: googleCalendarLogo },
  { key: 'outlook', label: 'Outlook Calendar', logo: outlookCalendarLogo }
];

const RESULT_MESSAGES = {
  denied: 'Permission was not given, so nothing was changed.',
  'not-ready': 'Your schedule has not been processed yet, so it cannot be synchronized.',
  'no-term': 'No teaching period is defined yet, so the schedule cannot be synchronized.',
  expired: 'The calendar sign-in took too long. Please try again.',
  error: 'We couldn’t update your calendar. Please try again.'
};

export default function CalendarSyncPanel({ base, token }) {
  const [connections, setConnections] = useState({ google: false, outlook: false });
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState(false);
  const [busyProvider, setBusyProvider] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [toast, setToast] = useState(null);
  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    let active = true;
    async function loadStatus() {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/calendar/status`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.message || 'Could not load calendar connection status.');
        if (
          !data.connections ||
          typeof data.connections.google !== 'boolean' ||
          typeof data.connections.outlook !== 'boolean'
        ) {
          throw Error('The calendar connection status response was invalid.');
        }
        if (active) {
          setConnections(data.connections);
          setStatusError(false);
        }
      } catch (error) {
        if (active) {
          setStatusError(true);
          setToast({ kind: 'error', message: error.message });
        }
      } finally {
        if (active) setStatusLoading(false);
      }
    }

    loadStatus();

    const params = new URLSearchParams(window.location.search);
    const result = params.get('calendar');
    if (result) {
      const provider = params.get('provider') === 'outlook' ? 'Outlook' : 'Google';
      if (result === 'synced') {
        setToast({
          kind: 'success',
          message: `Done! ${params.get('count') || 0} weekly events were added to your ${provider} Calendar.`
        });
      } else if (result === 'removed') {
        setToast({ kind: 'success', message: `Your schedule events were removed from your ${provider} Calendar.` });
      } else {
        setToast({
          kind: 'error',
          message: `${RESULT_MESSAGES[result] || RESULT_MESSAGES.error} (${provider} Calendar)`
        });
      }
      window.history.replaceState({}, '', window.location.pathname);
    }

    return () => { active = false; };
  }, [base, token]);

  function requestCalendarAction(provider, action) {
    if (statusLoading || statusError || busyProvider) return;
    setToast(null);
    setConfirmation({ provider, action });
  }

  async function startCalendarAction(provider, action) {
    setBusyProvider(provider);
    try {
      const prefix = provider === 'outlook' ? '/outlook' : '';
      const query = action === 'remove' ? '?action=remove' : '';
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/calendar${prefix}/connect${query}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || 'Something went wrong.');
      window.location.assign(data.url);
    } catch (error) {
      setToast({ kind: 'error', message: error.message });
      setBusyProvider(null);
    }
  }

  return (
    <>
      {toast?.kind === 'success' && (
        <LoginSuccessToast
          key={toast.message}
          topLayer
          message={toast.message}
          onDismiss={dismissToast}
          dismissLabel="Dismiss calendar notification"
        />
      )}
      {toast?.kind === 'error' && (
        <ErrorToast
          key={toast.message}
          message={toast.message}
          onDismiss={dismissToast}
          dismissLabel="Dismiss calendar error"
        />
      )}
      {confirmation && (
        <AccountStatusConfirmation
          message={`Are you sure you want to ${confirmation.action === 'remove' ? 'remove' : 'add'} your schedule to ${PROVIDERS.find((provider) => provider.key === confirmation.provider).label}?`}
          dismissLabel="Close calendar sync confirmation"
          onCancel={() => setConfirmation(null)}
          onConfirm={() => {
            const target = confirmation;
            setConfirmation(null);
            startCalendarAction(target.provider, target.action);
          }}
        />
      )}

      <section className="calendar-sync-card">
        <div className="calendar-sync-header">
          <div>
            <h3>Calendar sync</h3>
            <p>Keep your weekly timetable aligned with your personal calendar.</p>
          </div>
        </div>

        <div className="calendar-sync-grid">
          {PROVIDERS.map((provider) => {
            const isConnected = Boolean(connections[provider.key]);
            const isBusy = busyProvider === provider.key;
            const unavailable = statusLoading || statusError || Boolean(busyProvider);
            return (
              <div className="calendar-provider-card" key={provider.key}>
                <div className="calendar-provider-header">
                  <div className="calendar-provider-meta">
                    <span className="calendar-provider-icon">
                      <img src={provider.logo} alt="" />
                    </span>
                    <div>
                      <strong>{provider.label}</strong>
                      <small>{isConnected ? 'Connected and ready' : 'Not connected'}</small>
                    </div>
                  </div>
                  <span className={`calendar-provider-badge ${isConnected ? 'connected' : 'idle'}`}>
                    {isConnected ? 'Connected' : 'Available'}
                  </span>
                </div>
                <div className="calendar-provider-actions">
                  <button
                    type="button"
                    className="sync-button sync-button-primary"
                    onClick={() => requestCalendarAction(provider.key, 'sync')}
                    disabled={unavailable || isConnected}
                  >
                    {isConnected
                      ? 'Connected'
                      : isBusy
                        ? `Opening ${provider.key === 'google' ? 'Google' : 'Outlook'}…`
                        : `Connect ${provider.label}`}
                  </button>
                  <button
                    type="button"
                    className="sync-button sync-button-danger"
                    onClick={() => requestCalendarAction(provider.key, 'remove')}
                    disabled={unavailable || !isConnected}
                    title={isConnected ? `Remove this schedule from ${provider.label}` : 'Connect first to enable removal'}
                  >
                    {isBusy && isConnected ? 'Opening…' : 'Remove'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

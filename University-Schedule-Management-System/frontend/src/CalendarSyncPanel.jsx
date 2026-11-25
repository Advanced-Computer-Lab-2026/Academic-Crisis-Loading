import { useCallback, useEffect, useId, useRef, useState } from 'react';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import { createPortal } from 'react-dom';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';
import './CalendarSyncPanel.css';
import './course-editor.css';
import './calendar-sync.css';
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

// Connections of the student's calendars and the actions on them, shared by the card and the window below.
function useCalendarSync({ base, token }) {
  const [connections, setConnections] = useState({ google: false, outlook: false });
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState(false);
  const [busyProvider, setBusyProvider] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [toast, setToast] = useState(null);
  const dismissToast = useCallback(() => setToast(null), []);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadStatus() {
      setStatusLoading(true);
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
          setToast({ kind: 'error', status: true, message: error.message });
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
  }, [base, token, reload]);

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

  return { connections, statusLoading, statusError, busyProvider, confirmation, setConfirmation, toast, dismissToast, requestCalendarAction, startCalendarAction, retry: () => { setToast(null); setReload(count => count + 1); } };
}

function Confirmation({ confirmation, setConfirmation, startCalendarAction }) {
  return <AccountStatusConfirmation
    message={`Are you sure you want to ${confirmation.action === 'remove' ? 'remove' : 'add'} your schedule ${confirmation.action === 'remove' ? 'from' : 'to'} ${PROVIDERS.find((provider) => provider.key === confirmation.provider).label}?`}
    dismissLabel="Close calendar sync confirmation"
    onCancel={() => setConfirmation(null)}
    onConfirm={() => {
      const target = confirmation;
      setConfirmation(null);
      startCalendarAction(target.provider, target.action);
    }}
  />;
}

// Button beside the actions of the schedule; the calendars are managed in its window, over the schedule.
export function CalendarSyncButton({ base, token, className = 'quiet-button' }) {
  const sync = useCalendarSync({ base, token });
  const { connections, statusLoading, statusError, busyProvider, toast } = sync;
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const titleId = useId();
  const connected = PROVIDERS.filter(provider => connections[provider.key]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [open]);

  return <>
    <button type="button" className={className} title="Calendar sync" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="sync" size={18} /><span className="schedule-action-label">Calendar sync</span>{connected.length > 0 && <i className="cs-dot" title={`Connected: ${connected.map(provider => provider.label).join(', ')}`} />}
    </button>
    {createPortal(<>
      {open && <dialog ref={ref} className="ed-dialog cs-dialog" aria-labelledby={titleId} onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); setOpen(false); }}>
        <header className="ed-head">
          <span className="ed-head-icon"><Icon name="sync" size={24} /></span>
          <div><span>My schedule</span><h2 id={titleId}>Calendar sync</h2></div>
          <button type="button" className="frd-close" aria-label="Close calendar sync" onClick={() => setOpen(false)}><Icon name="close" size={20} /></button>
        </header>
        <div className="cs-body">
          {statusError && <div className="cs-error" role="alert"><Icon name="alert" size={20} /><p>{toast?.status ? toast.message : 'Could not load calendar connection status.'}</p><button type="button" onClick={sync.retry}>Try again</button></div>}
          <div className="cs-grid">{PROVIDERS.map(provider => {
            const isConnected = Boolean(connections[provider.key]);
            const isBusy = busyProvider === provider.key;
            const unavailable = statusLoading || statusError || Boolean(busyProvider);
            return <article className={`cs-card is-${provider.key}${isConnected ? ' is-connected' : ''}`} key={provider.key}>
              <span className="cs-logo"><img src={provider.logo} alt="" /></span>
              <h3>{provider.label}</h3>
              <span className="cs-status"><i aria-hidden="true" />{statusLoading ? 'Loading…' : isConnected ? 'Connected and ready' : 'Not connected'}</span>
              {isConnected
                ? <button type="button" className="cs-remove" disabled={unavailable} title={`Remove this schedule from ${provider.label}`} onClick={() => sync.requestCalendarAction(provider.key, 'remove')}><Icon name="trash" size={17} />{isBusy ? 'Opening…' : 'Remove'}</button>
                : <button type="button" className="cs-connect" disabled={unavailable} onClick={() => sync.requestCalendarAction(provider.key, 'sync')}>{isBusy ? `Opening ${provider.key === 'google' ? 'Google' : 'Outlook'}…` : <>Connect {provider.label}<Icon name="arrow" size={17} /></>}</button>}
            </article>;
          })}</div>
        </div>
      </dialog>}
      {toast?.kind === 'success' && <LoginSuccessToast key={toast.message} topLayer message={toast.message} onDismiss={sync.dismissToast} dismissLabel="Dismiss calendar notification" />}
      {toast?.kind === 'error' && !toast.status && <ErrorDialog key={toast.message} message={toast.message} onClose={sync.dismissToast} />}
      {sync.confirmation && <Confirmation {...sync} />}
    </>, document.body)}
  </>;
}

export default function CalendarSyncPanel({ base, token }) {
  const sync = useCalendarSync({ base, token });
  const { connections, statusLoading, statusError, busyProvider, confirmation, toast, dismissToast, requestCalendarAction } = sync;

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
      {confirmation && <Confirmation {...sync} />}

      <section className="calendar-sync-card">
        <div className="calendar-sync-header">
          <div>
            <h3>Calendar sync</h3>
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
                  {isConnected && <span className="calendar-provider-badge connected">Connected</span>}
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

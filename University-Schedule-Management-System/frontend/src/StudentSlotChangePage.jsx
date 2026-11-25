import { Directory, Loading, PageHead, initialsOf, markOf, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import { Icon } from './CourseHubParts.jsx';
import { SlotCard, submitSlotChange } from './SlotChangeWindow.jsx';
import './student-slot-change.css';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium' }).format(date);
}

function formatSlot(slot = {}) {
  const time = slot.startTime && slot.endTime
    ? `${slot.startTime}–${slot.endTime}`
    : 'Time unavailable';
  return [
    slot.day,
    time,
    slot.room
  ].filter(Boolean).join(' · ');
}

function displayRole(role) {
  return String(role || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, character => character.toUpperCase());
}

// Details of one request on the enhanced page.
function SlotChangeDetails({ request, busy, onWithdraw, onClose }) {
  const response = request.response || {};
  const tone = scheduleStatusTone(request.status);
  const replacement = request.status === 'Approved' && request.replacementSlot;
  return <div className="sc-details">
    <header className="sc-hero">
      <span className="sc-mark" aria-hidden="true">{markOf(request.courseCode)}</span>
      <div><span>SLOT-CHANGE REQUEST</span><h2>{request.courseCode}{request.courseName ? ` · ${request.courseName}` : ''}</h2><p>Term: {[request.season, request.academicYear].filter(Boolean).join(' ') || '—'}</p></div>
      <button type="button" className="frd-close" aria-label="Close details" onClick={onClose}><Icon name="close" size={20}/></button>
    </header>
    <div className="sc-details-body">
      <dl className="sc-facts">
        <div className={`is-status is-${tone}`}><dt>Status</dt><dd><i aria-hidden="true"/>{request.status || '—'}</dd></div>
        <div><dt>Submitted</dt><dd>{formatDate(request.createdAt)}</dd></div>
      </dl>
      <div className={`sc-move${replacement ? ' has-replacement' : ''}`}>
        <SlotCard title="Current slot" type={request.componentType} group={request.currentSlot?.groupNumber} slot={request.currentSlot || {}}/>
        {replacement && <><span className="sc-move-arrow" aria-hidden="true"><Icon name="arrow" size={20}/></span><SlotCard approved title="Approved replacement slot" type={request.componentType} group={replacement.groupNumber} slot={replacement}/></>}
      </div>
      {request.preferenceNote && <section className="sc-block"><h3>Your preference</h3><blockquote>{request.preferenceNote}</blockquote></section>}
      <section className="sc-block"><h3>Advisor or Coordinator response</h3>
        <div className={`sc-response is-${tone}`}>
          {response.responderName && <header><span aria-hidden="true">{initialsOf(response.responderName)}</span><div><b>{response.responderName}</b>{response.responderRole && <small>{displayRole(response.responderRole)}</small>}</div></header>}
          <p>{response.message || 'No response has been added yet.'}</p>
        </div>
      </section>
    </div>
    {request.status === 'Pending' && <div className="sc-details-foot">
      <button type="button" className="sc-withdraw" disabled={Boolean(busy)} onClick={onWithdraw}><Icon name="undo" size={18}/>{busy === request.id ? 'Withdrawing…' : 'Withdraw request'}</button>
    </div>}
  </div>;
}

export default function StudentSlotChangePage({ base, token, user, onOpenSchedule }) {
  const enhanced = useEnhanced();
  const [schedule, setSchedule] = useState(null);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState('');
  const [requestInfo, setRequestInfo] = useState(null);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState('');
  const [reload, setReload] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [selectedSession, setSelectedSession] = useState(null);
  const [preferenceNote, setPreferenceNote] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [busyAction, setBusyAction] = useState('');
  const [success, setSuccess] = useState('');
  const [errorToast, setErrorToast] = useState('');
  const [formError, setFormError] = useState('');

  const studentRef = user?.studentId || user?.email || user?.id || user?._id || '';
  const viewerId = user?.id || user?._id || studentRef;
  const authHeaders = useMemo(
    () => token ? { Authorization: `Bearer ${token}` } : {},
    [token]
  );
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const dismissError = useCallback(() => setErrorToast(''), []);

  useEffect(() => {
    let cancelled = false;

    async function loadSchedule() {
      setScheduleLoading(true);
      setScheduleError('');
      setSchedule(null);
      if (!studentRef) {
        setScheduleError('Your student account could not be identified.');
        setScheduleLoading(false);
        return;
      }

      try {
        const url =
          `${base.replace(/\/$/, '')}/api/schedules/${encodeURIComponent(studentRef)}` +
          `?viewerId=${encodeURIComponent(viewerId)}`;
        const response = await fetch(url, { headers: authHeaders });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load your schedule.');
        if (!cancelled) setSchedule(body);
      } catch (error) {
        if (!cancelled) setScheduleError(error.message);
      } finally {
        if (!cancelled) setScheduleLoading(false);
      }
    }

    loadSchedule();
    return () => { cancelled = true; };
  }, [base, authHeaders, studentRef, viewerId, reload]);

  useEffect(() => {
    let cancelled = false;

    async function loadRequests() {
      setRequestsLoading(true);
      setRequestsError('');
      setRequestInfo(null);
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/schedule-changes/me`, {
          headers: authHeaders
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load your slot-change requests.');
        if (!cancelled) setRequestInfo(body);
      } catch (error) {
        if (!cancelled) setRequestsError(error.message);
      } finally {
        if (!cancelled) setRequestsLoading(false);
      }
    }

    loadRequests();
    return () => { cancelled = true; };
  }, [base, authHeaders, reload]);

  const requests = requestInfo?.requests || [];
  const hasSessions = (schedule?.week || []).some(day => day.sessions?.length);
  const canRequest = Boolean(
    requestInfo?.eligible &&
    schedule?.available !== false &&
    hasSessions
  );

  function chooseSession(session) {
    setSelectedSession(session);
    setPreferenceNote('');
    setFormError('');
  }

  function requestSubmit(event) {
    event.preventDefault();
    if (!selectedSession || !canRequest) {
      setFormError('Choose an assigned class slot while requests are available.');
      return;
    }
    setFormError('');
    setConfirmation({ kind: 'submit' });
  }

  async function submitRequest() {
    if (!selectedSession) return;
    setBusyAction('submit');
    setFormError('');
    try {
      const body = await submitSlotChange({ base, headers: authHeaders, session: selectedSession, preferenceNote });
      setSuccess(body.message || 'Your slot-change request was submitted successfully.');
      setSelectedSession(null);
      setScheduleOpen(false);
      setPreferenceNote('');
      setReload(value => value + 1);
    } catch (error) {
      setErrorToast(error.message);
    } finally {
      setBusyAction('');
    }
  }

  async function withdrawRequest(request) {
    setBusyAction(request.id);
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/schedule-changes/${encodeURIComponent(request.id)}/withdraw`,
        { method: 'POST', headers: authHeaders }
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not withdraw this request.');
      setSuccess(body.message || 'Your slot-change request was withdrawn.');
      setReload(value => value + 1);
    } catch (error) {
      setErrorToast(error.message);
    } finally {
      setBusyAction('');
    }
  }

  function confirmAction() {
    if (!confirmation) return;
    const action = confirmation;
    setConfirmation(null);
    if (action.kind === 'submit') submitRequest();
    if (action.kind === 'withdraw') withdrawRequest(action.request);
  }

  return (
    <section className="student-slot-change-page">
      {enhanced ? <PageHead intro={<>Review your requests or ask for a change to an assigned lecture, tutorial, or lab slot in <button type="button" className="sc-link" onClick={onOpenSchedule}>My schedule</button>.</>}/> : <header className="feature-view-head slot-change-page-header">
        <div>
          <div className="breadcrumb">University services › Scheduling › Slot-Change request</div>
          <h1>Slot-Change request</h1>
          <p>Review your requests or ask for a change to an assigned lecture, tutorial, or lab slot.</p>
        </div>
        <button
          type="button"
          className="action-submit slot-change-open-button"
          onClick={() => setScheduleOpen(true)}
          disabled={!canRequest || scheduleLoading || requestsLoading || Boolean(busyAction)}
          title={!canRequest ? requestInfo?.message || 'Requests are not currently available.' : undefined}
        >
          + Request for a slot change
        </button>
      </header>}

      {(scheduleLoading || requestsLoading) && (
        enhanced ? null : <div className="wallet-loading">
          <span className="transcript-spinner" />
          Loading your schedule and requests…
        </div>
      )}
      {scheduleError && <div className="notice error-notice schedule-notice" role="alert">{scheduleError}</div>}
      {!scheduleLoading && schedule?.available === false && (
        <div className="notice error-notice schedule-notice" role="status">
          Your schedule is not available yet. Slot-change requests can be submitted only while it is ready for student review.
        </div>
      )}
      {!scheduleLoading && schedule?.available !== false && schedule && !hasSessions && (
        <div className="schedule-change-info" role="status">No assigned sessions are available to request a slot change.</div>
      )}
      {!requestsLoading && !requestsError && requestInfo && !requestInfo.eligible && requestInfo.message && (
        <div className="schedule-change-info" role="status">{requestInfo.message}</div>
      )}
      {enhanced ? <Directory label="Your requests" head="Your requests" note={requestsLoading ? 'Loading…' : `${requests.length} ${requests.length === 1 ? 'request' : 'requests'} · See each request’s current status and any Advisor or Coordinator response.`} loading={requestsLoading} loadingLabel="Loading your requests…" error={requestsError && `Requests could not be loaded. ${requestsError}`} onRetry={() => setReload(value => value + 1)}
        empty="No slot-change requests yet. Requests you submit will appear here with their status and any Advisor or Coordinator response."
        columns={['Course', 'Term', 'Component', 'Submitted', 'Status']} template="minmax(240px, 1.6fr) minmax(140px, .9fr) minmax(140px, .9fr) minmax(120px, .7fr) minmax(110px, .6fr)"
        rows={requests.map(request => ({ id: request.id, name: `${request.courseCode}${request.courseName ? ` · ${request.courseName}` : ''}`, mark: markOf(request.courseCode), sub: [request.season, request.academicYear].filter(Boolean).join(' ') || '—', cells: [[request.season, request.academicYear].filter(Boolean).join(' ') || '—', `${displayRole(request.componentType) || '—'} · Group ${request.currentSlot?.groupNumber || '—'}`, formatDate(request.createdAt)], badge: [request.status, scheduleStatusTone(request.status)] }))}
        selectedId={openId} onSelect={row => setOpenId(openId === row.id ? null : row.id)} detailLabel="Slot-change request"
        detail={(() => { const request = requests.find(item => item.id === openId); return request && <SlotChangeDetails key={request.id} request={request} busy={busyAction} onWithdraw={() => setConfirmation({ kind: 'withdraw', request })} onClose={() => setOpenId(null)}/>; })()}/> : <section className="slot-change-request-section" aria-labelledby="slot-change-request-list-title">
        <div className="slot-change-list-heading">
          <div>
            <h2 id="slot-change-request-list-title">Your requests</h2>
            <p>See each request’s current status and any Advisor or Coordinator response.</p>
          </div>
          {!requestsLoading && <span className="slot-change-request-count">{requests.length} {requests.length === 1 ? 'request' : 'requests'}</span>}
        </div>

        {requestsLoading ? (
          <Loading label="Loading your requests…"><div className="schedule-request-empty"><span>Loading your requests…</span></div></Loading>
        ) : requestsError ? (
          <div className="schedule-request-empty" role="status">
            <b>Requests could not be loaded</b>
            <span>{requestsError}</span>
          </div>
        ) : requests.length === 0 ? (
          <div className="schedule-request-empty">
            <b>No slot-change requests yet</b>
            <span>Requests you submit will appear here with their status and any Advisor or Coordinator response.</span>
          </div>
        ) : (
          <div className="schedule-request-list">
            {requests.map(request => (
              <details className="schedule-request-detail" key={request.id}>
                <summary className="schedule-request-summary">
                  <b className="schedule-request-title">{request.courseCode}{request.courseName ? ` · ${request.courseName}` : ''}</b>
                  <span className={`schedule-request-status status-${String(request.status || '').toLowerCase()}`}>{request.status}</span>
                  <span className="schedule-request-chevron" aria-hidden="true" />
                </summary>
                <div className="schedule-request-expanded">
                <small className="schedule-request-term">Term: {[request.season, request.academicYear].filter(Boolean).join(' ') || '—'}</small>
                <div className="schedule-request-detail-grid">
                  <div><small>Component:</small><b>{request.componentType || '—'} · Group {request.currentSlot?.groupNumber || '—'}</b></div>
                  <div className="schedule-request-full-width"><small>Current slot:</small><b>{formatSlot(request.currentSlot)}</b></div>
                  <div><small>Submitted:</small><b>{formatDate(request.createdAt)}</b></div>
                  {request.preferenceNote && (
                    <div className="schedule-request-full-width"><small>Your preference:</small><b>{request.preferenceNote}</b></div>
                  )}
                </div>
                <div className="schedule-request-response">
                  <small>Advisor or Coordinator response:</small>
                  {request.response?.responderName && (
                    <b>
                      {request.response.responderName}
                      {request.response.responderRole ? ` · ${displayRole(request.response.responderRole)}` : ''}
                    </b>
                  )}
                  <p>{request.response?.message || 'No response has been added yet.'}</p>
                  {request.status === 'Approved' && request.replacementSlot && (
                    <div className="schedule-request-replacement">
                      <b>Approved replacement slot:</b>
                      <span>Group {request.replacementSlot.groupNumber} · {formatSlot(request.replacementSlot)}</span>
                    </div>
                  )}
                </div>
                {request.status === 'Pending' && (
                  <button
                    type="button"
                    className="schedule-withdraw-button"
                    disabled={Boolean(busyAction)}
                    onClick={() => setConfirmation({ kind: 'withdraw', request })}
                  >
                    {busyAction === request.id ? 'Withdrawing…' : 'Withdraw request'}
                  </button>
                )}
                </div>
              </details>
            ))}
          </div>
        )}
      </section>}

      {scheduleOpen && (
        <div className="schedule-change-backdrop" onClick={() => !busyAction && setScheduleOpen(false)}>
          <section
            className="schedule-change-modal slot-change-timetable-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="slot-change-schedule-title"
            onClick={event => event.stopPropagation()}
          >
            <button type="button" className="modal-close" aria-label="Close schedule" onClick={() => setScheduleOpen(false)}>×</button>
            <div className="schedule-change-kicker">YOUR SCHEDULE</div>
            <h2 id="slot-change-schedule-title">Choose a slot</h2>
            <p className="schedule-change-description">Select one of your assigned sessions to start a request. This will not change your schedule.</p>
            {schedule?.week?.length ? (
              <WeeklyTimetable
                week={schedule.week}
                label="Your schedule for a slot-change request"
                onSessionClick={chooseSession}
              />
            ) : (
              <div className="schedule-request-empty"><span>No assigned sessions are available to request.</span></div>
            )}
          </section>
        </div>
      )}

      {selectedSession && (
        <div className="schedule-change-backdrop slot-change-request-backdrop" onClick={() => !busyAction && setSelectedSession(null)}>
          <section
            className="schedule-change-modal slot-change-request-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="slot-change-form-title"
            onClick={event => event.stopPropagation()}
          >
            <button type="button" className="modal-close" aria-label="Close request form" disabled={Boolean(busyAction)} onClick={() => setSelectedSession(null)}>×</button>
            <div className="schedule-change-kicker">SCHEDULE REVIEW</div>
            <h2 id="slot-change-form-title">Request a slot change</h2>
            <div className="schedule-change-current">
              <b>{selectedSession.courseCode} · {String(selectedSession.type || '').replace(/^./, character => character.toUpperCase())} group {selectedSession.groupNumber}</b>
              <span>{formatSlot(selectedSession)}</span>
            </div>
            <form onSubmit={requestSubmit}>
              <label className="form-field schedule-change-note">
                <span>Preference note <small>Optional</small></span>
                <textarea
                  rows={4}
                  maxLength={500}
                  value={preferenceNote}
                  onChange={event => setPreferenceNote(event.target.value)}
                  placeholder="For example: I prefer another group or a different day."
                />
                <small>{preferenceNote.length}/500 characters</small>
              </label>
              {formError && <div className="notice error-notice schedule-change-notice" role="alert">{formError}</div>}
              <div className="schedule-change-actions">
                <button type="button" className="quiet-button" disabled={Boolean(busyAction)} onClick={() => setSelectedSession(null)}>Cancel</button>
                <button type="submit" className="action-submit" disabled={Boolean(busyAction) || !canRequest}>
                  {busyAction === 'submit' ? 'Submitting…' : 'Submit request'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {confirmation && (
        <AccountStatusConfirmation
          message={confirmation.kind === 'submit'
            ? 'Are you sure you want to submit this slot-change request?'
            : `Are you sure you want to withdraw the pending slot-change request for ${confirmation.request.courseCode}?`}
          dismissLabel="Close slot-change confirmation"
          onCancel={() => setConfirmation(null)}
          onConfirm={confirmAction}
        />
      )}
      {success && (
        <LoginSuccessToast
          key={success}
          topLayer
          message={success}
          onDismiss={dismissSuccess}
          dismissLabel="Dismiss slot-change notification"
        />
      )}
      {errorToast && (
        <ErrorToast
          message={errorToast}
          onDismiss={dismissError}
          dismissLabel="Dismiss slot-change error"
        />
      )}
    </section>
  );
}

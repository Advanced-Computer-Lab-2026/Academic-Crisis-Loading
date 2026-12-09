import { useCallback, useEffect, useState } from 'react';
import ClubScheduleEditor, { initialScheduleState, schedulePayload, cleanEvents, localDateInputValue } from './ClubScheduleEditor.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import { eventsPdfPath, STATUS_TEXT } from './clubsApi.js';
import SearchBar from './SearchBar.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './clubs.css';

const APPLICATION_TEXT = { pending: 'Waiting for your decision', approved: 'Approved', rejected: 'Rejected' };

function Applications({ club, termId, request, onError, onViewApplication }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [appliedOn, setAppliedOn] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    request(`/api/clubs/${club.id}/applications?term=${encodeURIComponent(termId)}`)
      .then((d) => setItems(d.applications || []))
      .catch((e) => onError(e.message))
      .finally(() => setLoading(false));
  }, [request, club.id, termId, onError]);

  useEffect(() => { load(); }, [load, club.memberCount, club.pendingApplications]);

  const normalizedQuery = query.trim().toLowerCase();
  const shown = items.filter((application) => {
    const matchesStatus = filter === 'all' || application.status === filter;
    const searchableText = `${application.fullName || ''} ${application.trackName || ''}`.toLowerCase();
    const submittedAt = application.createdAt ? new Date(application.createdAt) : null;
    const submittedOn = submittedAt && !Number.isNaN(submittedAt.getTime())
      ? `${submittedAt.getFullYear()}-${String(submittedAt.getMonth() + 1).padStart(2, '0')}-${String(submittedAt.getDate()).padStart(2, '0')}`
      : '';
    return matchesStatus && (!normalizedQuery || searchableText.includes(normalizedQuery)) && (!appliedOn || submittedOn === appliedOn);
  });

  return (
    <div className="clubs-applications" id={`club-applications-${club.id}`}>
      <SearchBar
        className="clubs-president-application-search"
        value={query}
        onChange={setQuery}
        ariaLabel="Search club applications"
        placeholder="Search applicants or tracks"
        activeCount={Number(filter !== 'all') + Number(Boolean(appliedOn))}
        onClearFilters={() => { setFilter('all'); setAppliedOn(''); }}
        filterTitle="Application filters"
      >
        <div className="field-grid">
          <label className="form-field"><span>Status</span>
            <select data-native-select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">All</option>
              <option value="pending">{APPLICATION_TEXT.pending}</option>
              <option value="approved">{APPLICATION_TEXT.approved}</option>
              <option value="rejected">{APPLICATION_TEXT.rejected}</option>
            </select>
          </label>
          <label className="form-field"><span>Applied on</span>
            <input type="date" value={appliedOn} onChange={(event) => setAppliedOn(event.target.value)} />
          </label>
        </div>
      </SearchBar>
      {loading
        ? <ListSkeleton rows={5} label="Loading club applications…" />
        : !shown.length && <p className="clubs-empty">{items.length ? 'No applications match your search or status filter.' : 'No applications here.'}</p>}
      {!loading && <ul className="clubs-requests big">
        {shown.map((a) => (
          <li key={a.id}>
            <div className="app-head">
              <div>
                <strong>{a.fullName}</strong>
                <span className="club-tag">{a.trackName || 'General'}</span>
                {a.isTrackHead && (
                  <span className="clubs-track-head-badge">
                    {a.status === 'approved' ? 'Track head' : a.status === 'rejected' ? 'Head request rejected' : 'Head requested'}
                  </span>
                )}
              </div>
              <div className="clubs-admin-application-actions">
                <span className={`club-status ${a.status === 'approved' ? 'on' : a.status === 'rejected' ? 'off' : 'wait'}`}>{APPLICATION_TEXT[a.status]}</span>
                <button type="button" className="secondary-button clubs-admin-view-application" onClick={() => onViewApplication(a, club)}>
                  View application
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>}
    </div>
  );
}

function ManagedClub({ club, termId, request, scheduleBlocks, onChanged, onMessage, onError, onOpenApplications }) {
  const { status, reviewNote } = club.schedule;
  const editable = status === 'none' || status === 'draft';
  const [state, setState] = useState(() => initialScheduleState(club));
  const [busy, setBusy] = useState(false);
  const [withdrawConfirmation, setWithdrawConfirmation] = useState(false);
  const savedEvents = club.schedule.events.map(({ name, date, startTime, endTime }) => ({
    name, date, startTime: startTime || '', endTime: endTime || ''
  }));
  const eventsNeedSaving = JSON.stringify(state.events) !== JSON.stringify(savedEvents);
  const hasIncompleteEvent = state.events.some((event) =>
    !event.name.trim() || !event.date || event.date < localDateInputValue() ||
    Boolean(event.startTime) !== Boolean(event.endTime) ||
    (event.startTime && event.startTime >= event.endTime)
  );
  const scheduleTracks = club.tracks.length ? club.tracks : [{ id: 'none', name: 'Club sessions' }];
  const incompleteTracks = scheduleTracks.filter((track) => {
    const sessions = state.sessionsByTrack[track.id] || [];
    return !sessions.length || sessions.some((session) =>
      !session.day || !session.startTime || !session.endTime || session.startTime >= session.endTime
    );
  });

  useEffect(() => { setState(initialScheduleState(club)); }, [club]);

  async function run(path, options, success) {
    setBusy(true);
    onError('');
    try {
      const data = await request(path, options);
      onMessage(success || data.message);
      onChanged();
      return true;
    } catch (e) { onError(e.message); return false; } finally { setBusy(false); }
  }

  const save = () => {
    if (hasIncompleteEvent) return;
    return run(`/api/clubs/${club.id}/schedule`, { method: 'PUT', body: JSON.stringify(schedulePayload(state, termId)) }, 'Draft saved.');
  };
  const saveEvents = () => {
    if (!eventsNeedSaving || hasIncompleteEvent) return;
    return run(`/api/clubs/${club.id}/events`, { method: 'PUT', body: JSON.stringify({ term: termId, events: cleanEvents(state.events) }) }, 'Events saved.');
  };
  async function submit() {
    // Saves what is on screen first, so the administrator sees exactly that.
    if (await save()) await run(`/api/clubs/${club.id}/schedule/submit`, { method: 'POST', body: JSON.stringify({ term: termId }) });
  }

  return (
    <li className="club-card wide">
      <div className="club-card-head">
        <div>
          <h2>{club.name}</h2>
          <span className="club-tag">{club.category || 'Club'}</span>
        </div>
        <div className="club-card-head-actions">
          <span className={`club-status ${status === 'published' ? 'on' : status === 'submitted' ? 'wait' : ''}`}>{STATUS_TEXT[status]}</span>
          <button type="button" className="clubs-btn clubs-applications-toggle" onClick={() => onOpenApplications(club.id)}>
            Applications{club.pendingApplications ? ` (${club.pendingApplications} waiting)` : ''}
          </button>
        </div>
      </div>
      {status === 'draft' && reviewNote && <p className="clubs-warning">The administrator sent it back: {reviewNote}</p>}
      {status === 'submitted' && <p className="clubs-hint">Submitted. The administrator will review and publish it. You can still add events.</p>}
      {status === 'published' && <p className="clubs-hint">Published. Students can apply now. Ask the administrator if the sessions must change. You can still add events.</p>}

      <ClubScheduleEditor club={club} state={state} onChange={setState} scheduleBlocks={scheduleBlocks}
        sessionsDisabled={!editable || busy} sessionsReadOnly={!editable} eventsDisabled={busy} />

      {editable && incompleteTracks.length > 0 && (
        <p className="clubs-schedule-validation" role="status">
          <span className="clubs-schedule-validation-icon" aria-hidden="true">!</span>
          <span>
            <strong>Complete the sessions before submitting</strong>
            <small>Add at least one valid session to each track. Missing: {incompleteTracks.map((track) => track.name).join(', ')}.</small>
          </span>
        </p>
      )}
      <p className="club-meta clubs-member-count">
        <strong>{club.memberCount}</strong>
        <span>member{club.memberCount === 1 ? '' : 's'} this term</span>
      </p>
      <div className="clubs-actions left wrap">
        {eventsNeedSaving && (
          <p className={`clubs-event-save-status${hasIncompleteEvent ? ' is-invalid' : ''}`} role="status">
            {hasIncompleteEvent
              ? 'Add an event name and a date today or later. Times are optional, but enter both if you use them.'
              : 'Unsaved event changes. Save to update the club calendar.'}
          </p>
        )}
        <button type="button" className={`clubs-btn${eventsNeedSaving && !hasIncompleteEvent ? '' : ' secondary'}`}
          onClick={saveEvents} disabled={busy || !eventsNeedSaving || hasIncompleteEvent}>
          {hasIncompleteEvent ? 'Complete event details' : eventsNeedSaving ? 'Save events' : 'Events saved'}
        </button>
        {editable ? (
          <>
            <button type="button" className="clubs-btn secondary" onClick={save} disabled={busy || hasIncompleteEvent}>Save draft</button>
            <button type="button" className="clubs-btn" onClick={submit} disabled={busy || incompleteTracks.length > 0 || hasIncompleteEvent}>Submit to administrator</button>
          </>
        ) : null}
        {status === 'submitted' && (
          <button type="button" className="clubs-btn secondary" disabled={busy}
            onClick={() => setWithdrawConfirmation(true)}>
            Withdraw to edit sessions
          </button>
        )}
        <button type="button" className="clubs-btn secondary"
          onClick={() => request.download(eventsPdfPath(club.id, termId), 'events.pdf').catch((e) => onError(e.message))}>
          Download events PDF
        </button>
      </div>
      {withdrawConfirmation && (
        <AccountStatusConfirmation
          message="Withdraw this schedule from administrator review? It will return to draft so you can edit it, and you’ll need to submit it again."
          dismissLabel="Close schedule withdrawal confirmation"
          onCancel={() => setWithdrawConfirmation(false)}
          onConfirm={() => {
            setWithdrawConfirmation(false);
            run(`/api/clubs/${club.id}/schedule/withdraw`, { method: 'POST', body: JSON.stringify({ term: termId }) });
          }}
        />
      )}
    </li>
  );
}

// The "I am a club president" tab: the clubs the student runs.
export default function ClubPresidentPanel({ request, termId, clubs, scheduleBlocks = [], applicationsClubId, onOpenApplications, onReload, onMessage, onError, onViewApplication }) {
  const applicationsClub = clubs.find((club) => String(club.id) === String(applicationsClubId));

  if (applicationsClub) {
    return (
      <div className="clubs-president">
        <section className="clubs-page clubs-president-applications-page">
          <button type="button" className="clubs-btn secondary clubs-application-back" onClick={() => onOpenApplications(null)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5m7 7-7-7 7-7" />
            </svg>
            <span>Back to club schedule</span>
          </button>
          <header className="clubs-heading">
            <div>
              <span className="clubs-application-kicker">CLUB APPLICATIONS</span>
              <h1>{applicationsClub.name}</h1>
              <p>Review applications for this club and term.</p>
            </div>
            <span className={`club-status ${applicationsClub.schedule.status === 'published' ? 'on' : applicationsClub.schedule.status === 'submitted' ? 'wait' : ''}`}>
              {STATUS_TEXT[applicationsClub.schedule.status]}
            </span>
          </header>
          <Applications club={applicationsClub} termId={termId} request={request} onError={onError} onViewApplication={onViewApplication} />
        </section>
      </div>
    );
  }

  return (
    <div className="clubs-president">
      <ul className="clubs-list single">
        {clubs.map((club) => (
          <ManagedClub key={club.id} club={club} termId={termId} request={request}
            scheduleBlocks={scheduleBlocks}
            onChanged={onReload} onMessage={onMessage} onError={onError} onOpenApplications={onOpenApplications} />
        ))}
      </ul>
    </div>
  );
}

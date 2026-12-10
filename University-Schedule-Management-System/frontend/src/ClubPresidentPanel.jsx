import { useCallback, useEffect, useState } from 'react';
import ClubScheduleEditor, { initialScheduleState, schedulePayload, cleanEvents, localDateInputValue } from './ClubScheduleEditor.jsx';
import { eventsPdfPath, STATUS_TEXT, formatDate } from './clubsApi.js';
import AppConfirmDialog from './AppConfirmDialog.jsx';
import SearchBar from './SearchBar.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './clubs.css';

const APPLICATION_TEXT = { pending: 'Waiting for your decision', approved: 'Approved', rejected: 'Rejected' };
const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
const Icon = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d.map((path) => <path key={path} d={path} />)}</svg>;
const ICONS = {
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  layers: ['m12 2 10 5-10 5L2 7l10-5Z', 'm2 17 10 5 10-5', 'm2 12 10 5 10-5'],
  calendar: ['M8 2v4M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z'],
  inbox: ['M22 12h-6l-2 3h-4l-2-3H2', 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z'],
  arrow: ['M5 12h14', 'm12 5 7 7-7 7'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3']
};
const STATUS_NOTE = {
  none: ['info', 'Add the weekly sessions for each track, then submit them to the administrator.'],
  draft: ['info', 'Draft. Finish the sessions, then submit them to the administrator.'],
  submitted: ['wait', 'Submitted. The administrator will review and publish it. You can still add events.'],
  published: ['good', 'Published. Students can apply now. Ask the administrator if the sessions must change. You can still add events.']
};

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
      <div className="cp-app-summary" role="group" aria-label="Filter applications by status">
        {[['all', 'All applications', items.length], ['pending', 'Waiting for you', items.filter((a) => a.status === 'pending').length],
          ['approved', 'Approved', items.filter((a) => a.status === 'approved').length], ['rejected', 'Rejected', items.filter((a) => a.status === 'rejected').length]]
          .map(([key, label, count]) => (
            <button type="button" key={key} className={`cp-app-summary-item is-${key}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              <b>{loading ? '–' : count}</b><span>{label}</span>
            </button>
          ))}
      </div>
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
      {!loading && <ul className="cp-app-list">
        {shown.map((a) => (
          <li key={a.id} className={`cp-app-row is-${a.status}`}>
            <span className="cp-app-avatar" aria-hidden="true">{initialsOf(a.fullName)}</span>
            <div className="cp-app-main">
              <strong>{a.fullName}</strong>
              <div className="cp-app-sub">
                <span className="club-tag">{a.trackName || 'General'}</span>
                {a.isTrackHead && (
                  <span className="clubs-track-head-badge">
                    {a.status === 'approved' ? 'Track head' : a.status === 'rejected' ? 'Head request rejected' : 'Head requested'}
                  </span>
                )}
                {a.createdAt && <span className="cp-app-date">Applied {formatDate(a.createdAt)}</span>}
              </div>
            </div>
            <span className={`club-status ${a.status === 'approved' ? 'on' : a.status === 'rejected' ? 'off' : 'wait'}`}>{APPLICATION_TEXT[a.status]}</span>
            <button type="button" className="cp-app-view" onClick={() => onViewApplication(a, club)}>
              <span>View application</span><Icon d={ICONS.arrow} size={16} />
            </button>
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
    <li className={`club-card wide cp-club is-${status}`}>
      <header className="cp-hero">
        <span className="cp-hero-avatar" aria-hidden="true">{club.name.trim().charAt(0).toUpperCase()}</span>
        <div className="cp-hero-copy">
          <span className="cp-kicker">YOU LEAD THIS CLUB</span>
          <h2>{club.name}</h2>
          <div className="cp-hero-tags">
            <span className="club-tag">{club.category || 'Club'}</span>
            <span className={`cp-status is-${status}`}><i aria-hidden="true" />{STATUS_TEXT[status]}</span>
          </div>
        </div>
        <button type="button" className="cp-apps-btn clubs-applications-toggle" onClick={() => onOpenApplications(club.id)}>
          <span className="cp-apps-icon"><Icon d={ICONS.inbox} /></span>
          <span className="cp-apps-copy"><b>Applications</b><small>{club.pendingApplications ? `${club.pendingApplications} waiting for you` : 'Review applicants'}</small></span>
          {club.pendingApplications > 0 && <span className="cp-apps-badge">{club.pendingApplications}</span>}
          <Icon d={ICONS.arrow} size={16} />
        </button>
      </header>
      <dl className="cp-stats">
        <div className="is-violet"><span className="cp-stat-icon"><Icon d={ICONS.users} /></span><dt>Members this term</dt><dd>{club.memberCount}{club.maxMembers ? <small> / {club.maxMembers}</small> : null}</dd></div>
        <div className="is-blue"><span className="cp-stat-icon"><Icon d={ICONS.layers} /></span><dt>Tracks</dt><dd>{club.tracks.length}</dd></div>
        <div className="is-teal"><span className="cp-stat-icon"><Icon d={ICONS.calendar} /></span><dt>Events</dt><dd>{club.schedule.events.length}</dd></div>
        <div className="is-amber"><span className="cp-stat-icon"><Icon d={ICONS.inbox} /></span><dt>Waiting applications</dt><dd>{club.pendingApplications || 0}</dd></div>
      </dl>
      {status === 'draft' && reviewNote
        ? <p className="clubs-warning">The administrator sent it back: {reviewNote}</p>
        : STATUS_NOTE[status] && <p className={`clubs-callout is-${STATUS_NOTE[status][0]}`}>{STATUS_NOTE[status][1]}</p>}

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
      <div className="clubs-actions left wrap cp-actions">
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
        <button type="button" className="clubs-btn secondary cp-download"
          onClick={() => request.download(eventsPdfPath(club.id, termId), 'events.pdf').then(() => onMessage('Events PDF downloaded.')).catch((e) => onError(e.message))}>
          <Icon d={ICONS.download} size={16} />Download events PDF
        </button>
      </div>
      {withdrawConfirmation && (
        <AppConfirmDialog
          title="Are you sure you want to withdraw the schedule from review?"
          points={[{ text: 'It goes back to Draft so you can edit the sessions.' }, { text: 'You need to submit it again afterwards.', tone: 'warn' }]}
          confirmLabel="Yes, withdraw"
          onClose={() => setWithdrawConfirmation(false)}
          onConfirm={() => {
            setWithdrawConfirmation(false);
            return run(`/api/clubs/${club.id}/schedule/withdraw`, { method: 'POST', body: JSON.stringify({ term: termId }) });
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
            <span className="clubs-back-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5m7 7-7-7 7-7" />
            </svg></span>
            <span>Back to club schedule</span>
          </button>
          <header className="clubs-heading cp-apps-hero">
            <span className="cp-hero-avatar" aria-hidden="true">{applicationsClub.name.trim().charAt(0).toUpperCase()}</span>
            <div className="cp-hero-copy">
              <span className="cp-kicker">CLUB APPLICATIONS</span>
              <h1>{applicationsClub.name}</h1>
              <p>Review who applied this term, open an application to approve or reject it.</p>
            </div>
            <span className={`cp-status is-${applicationsClub.schedule.status}`}><i aria-hidden="true" />{STATUS_TEXT[applicationsClub.schedule.status]}</span>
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

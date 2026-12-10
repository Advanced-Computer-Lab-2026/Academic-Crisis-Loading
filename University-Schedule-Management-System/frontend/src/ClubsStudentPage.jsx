import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import ClubApplicationPage from './ClubApplicationPage.jsx';
import ClubPresidentPanel from './ClubPresidentPanel.jsx';
import SchedulePreview from './SchedulePreview.jsx';
import { availableClubTerms, createClubsRequest, defaultClubTerm, eventsPdfPath, isPastTerm, termLabel, formatDate } from './clubsApi.js';
import { HelpButton } from './sectionHelp.jsx';
import SearchBar from './SearchBar.jsx';
import useExitValue from './useExitValue.js';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import ClearButton from './ClearButton.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './clubs.css';

const CLUBS_HELP_TEXT = 'See the published clubs, check how each track fits your weekly schedule, then apply. A clash never stops you from applying, it only warns you.';
const FIT_TEXT = {
  'day-off': 'Your day off',
  'free-slot': 'Free slot between classes',
  'after-hours': 'After your classes',
  'before-classes': 'Before your classes',
  conflict: 'Clashes with your schedule',
  unknown: 'Schedule not checked'
};
const APPLICATION_TEXT = { pending: 'Waiting for the president', approved: 'Approved', rejected: 'Rejected' };
const statusClass = (s) => (s === 'approved' ? 'on' : s === 'rejected' ? 'off' : 'wait');

function TrackRow({ club, track, onApply, onToggleSchedule, scheduleView }) {
  const previousApplication = club.myApplication;
  const canApply = !club.isPresident &&
    (!previousApplication || (
      previousApplication.status === 'rejected' &&
      String(previousApplication.trackId || '') !== String(track.id || '')
    )) &&
    !club.isFull &&
    !club.isApplicationClosed;
  const selected = scheduleView?.key === `${club.id}:${track.id || ''}`;

  return (
    <div className={`club-track-row ct-track match-${track.match}`}>
      <div className="club-track-head">
        <div>
          <strong>{track.name}</strong>
          {track.committee && <span className="club-tag">{track.committee}</span>}
        </div>
        {track.match === 'conflict' && <span className="club-status off">Clash</span>}
      </div>
      {track.description && <p className="club-desc">{track.description}</p>}
      {track.sessions.length ? <ul className="ct-sessions" aria-label={`Weekly sessions of ${track.name}`}>
        {track.sessions.map((s) => (
          <li key={s.id} className={`ct-session fit-${s.fit}`}>
            <span className="ct-session-day">{String(s.day).slice(0, 3)}</span>
            <span className="ct-session-copy">
              <b>{s.startTime}–{s.endTime}</b>
              <small>{s.location || 'Location to be announced'}</small>
            </span>
            <em className="ct-fit">{FIT_TEXT[s.fit] || ''}{s.fit === 'conflict' && s.conflictWith?.length ? `: ${s.conflictWith.join(', ')}` : ''}</em>
          </li>
        ))}
      </ul> : <p className="ct-no-sessions">The president has not added sessions for this track yet.</p>}
      {track.match === 'conflict' && canApply && (
        <p className="clubs-warning">This track clashes with your schedule. You can still apply, check your week first.</p>
      )}
      <div className="clubs-actions left wrap">
        <button type="button" className="clubs-schedule-action" onClick={() => onToggleSchedule(club, track)} aria-expanded={selected}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/>
          </svg>
          <span>{selected ? 'Hide my week' : 'See it in my week'}</span>
        </button>
        {canApply && <button type="button" className="clubs-btn" onClick={() => onApply(club, track)}>Apply</button>}
      </div>
    </div>
  );
}

function ClubCard({ club, scheduleView, onWithdraw, onPdf, onViewTracks, onToggleSchedule, onPreviewTrack, onApply, onClose }) {
  const [tracksOpen, setTracksOpen] = useState(false);
  const app = club.myApplication;
  const applicationTrackId = app?.trackId || app?.track?.id || app?.track?._id;
  const applicationTrackName = app?.trackName || app?.track?.name;
  const acceptedTrack = app?.status === 'approved'
    ? club.tracks.find((track) => applicationTrackId && String(track.id) === String(applicationTrackId)) ||
      club.tracks.find((track) => applicationTrackName && track.name?.trim().toLowerCase() === applicationTrackName.trim().toLowerCase())
    : null;
  const visibleTracks = app?.status === 'approved'
    ? acceptedTrack ? [acceptedTrack] : []
    : club.tracks;
  return (
    <li className={`club-card match-${club.match}${onClose ? ' is-selected-detail' : ''}`}>
      <div className="club-card-head">
        <div className={onClose ? 'club-card-detail-identity' : ''}>
          {onClose && <span className="club-card-detail-avatar" aria-hidden="true">{String(club.name || '?').trim().charAt(0).toUpperCase()}</span>}
          <div>
            {onClose && <span className="club-card-eyebrow">CLUB DETAILS</span>}
            <h2>{club.name}</h2>
            <span className="club-tag">{club.category}</span>
          </div>
        </div>
        {(app || club.isPresident || club.isFull || onClose) && (
          <div className="club-card-head-actions">
            {app
              ? <span className={`club-status ${statusClass(app.status)}`}>{APPLICATION_TEXT[app.status]}</span>
              : club.isPresident ? <span className="club-status on">You are the president</span>
                : club.isFull ? <span className="club-status off">Full</span> : null}
            {app?.isTrackHead && ['pending', 'approved'].includes(app.status) && (
              <span className="clubs-track-head-badge">{app.status === 'approved' ? 'Track head' : 'Head requested'}</span>
            )}
            {onClose && app?.status === 'approved' && acceptedTrack && onToggleSchedule && (
              <button
                type="button"
                className="clubs-schedule-action club-my-schedule-action"
                onClick={() => onToggleSchedule(club, acceptedTrack)}
                aria-label={`View my schedule with ${club.name}`}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/>
                </svg>
                <span>View my schedule</span>
              </button>
            )}
            {onClose && (
              <button type="button" className="clubs-detail-close" aria-label="Close club details" onClick={onClose}>×</button>
            )}
          </div>
        )}
      </div>
      {club.about && (
        <section className="club-card-about" aria-label="About this club">
          <span className="club-card-eyebrow">ABOUT THE CLUB</span>
          <p className="club-desc">{club.about}</p>
        </section>
      )}
      <section className={`club-card-information${onClose ? ' is-selected-detail-section' : ''}`}>
        {onClose && <h3>Club information</h3>}
        <dl className="club-card-meta">
          {club.president && <div><dt>President</dt><dd>{club.president.name}</dd></div>}
          {club.president && <div className="club-president-email"><dt>President email</dt><dd>{club.president.email
            ? <a href={`mailto:${club.president.email}`}>{club.president.email}</a>
            : 'Not provided'}</dd></div>}
          <div><dt>Members this term</dt><dd>{club.memberCount}{club.maxMembers ? ` of ${club.maxMembers}` : ''}</dd></div>
        </dl>
      </section>
      {club.applicationDeadline && (
        <div className={`club-deadline-note${club.isApplicationClosed ? ' is-closed' : ''}`} role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4M17 3v4M3 11h18" />
          </svg>
          <span>
            <strong>{club.isApplicationClosed ? 'Applications closed' : 'Application deadline'}</strong>
            {club.isApplicationClosed
              ? `Closed ${formatDate(club.applicationDeadline)}.`
              : `Apply by ${formatDate(club.applicationDeadline)} (through the end of the day).`}
          </span>
        </div>
      )}
      {club.isPresident && <p className="club-role-note">You are this club's president and cannot apply to it. You can still apply to other clubs.</p>}
      {app?.status === 'rejected' && (
        <p className="clubs-warning">
          Your application to {app.trackName || 'this track'} was rejected.
          {app.note && ` Note from the president: ${app.note}`}
          {' '}You can apply to a different track below.
        </p>
      )}

      {club.events.length > 0 && (
        <div className="club-events">
          <div className="club-events-heading">
            <div>
              <span className="club-card-eyebrow">CLUB CALENDAR</span>
              <h3>Important events</h3>
            </div>
            <button type="button" className="clubs-btn clubs-events-download" onClick={() => onPdf(club)}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4" />
              </svg>
              Download events as PDF
            </button>
          </div>
          <ul className="club-sessions">
            {club.events.map((e) => (
              <li key={e.id}>
                <span>{e.name}</span>
                <em>{formatDate(e.date)}{e.startTime && e.endTime ? ` · ${e.startTime}–${e.endTime}` : ''}</em>
              </li>
            ))}
          </ul>
        </div>
      )}

      {app?.status === 'approved' && !acceptedTrack && (
        <p className="clubs-hint">Accepted track: {applicationTrackName || 'Track details are unavailable'}.</p>
      )}
      {!!visibleTracks.length && (
        <div className={`ct-dropdown${tracksOpen ? ' is-open' : ''}`}>
          <button type="button" className="club-tracks-trigger ct-trigger" aria-expanded={tracksOpen} aria-controls={`ct-panel-${club.id}`}
            onClick={() => (onPreviewTrack ? setTracksOpen((open) => !open) : onViewTracks?.(club, visibleTracks))}>
            <span className="ct-trigger-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 2 10 5-10 5L2 7l10-5Z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" /></svg></span>
            <span className="ct-trigger-copy"><b>{tracksOpen ? 'Hide tracks' : 'View tracks'}</b><small>{visibleTracks.map((t) => t.name).slice(0, 3).join(' · ')}{visibleTracks.length > 3 ? ' …' : ''}</small></span>
            <span className="club-tracks-count">{visibleTracks.length}</span>
            <svg className="ct-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <div className="ct-panel" id={`ct-panel-${club.id}`} hidden={!tracksOpen}>
            {tracksOpen && visibleTracks.map((track) => (
              <TrackRow key={track.id || 'general'} club={club} track={track} scheduleView={scheduleView}
                onApply={(c, t) => onApply?.(c, t)} onToggleSchedule={onPreviewTrack} />
            ))}
          </div>
        </div>
      )}

      {app && app.status !== 'rejected' && (
        <div className="clubs-actions left">
          <button type="button" className="secondary-button clubs-withdraw-action" onClick={() => onWithdraw(app, club)}>
            {app.status === 'approved' ? 'Leave this club' : 'Withdraw application'}
          </button>
        </div>
      )}
    </li>
  );
}

function ClubApplicationDetailsPage({ application, club, track, onBack, onWithdraw }) {
  const clubInitial = club?.name?.trim().charAt(0).toUpperCase() || '?';
  const president = club?.president || application.president;
  const personalDetails = [
    ['Full name', application.fullName],
    ['Major', application.major],
    ['GPA', application.gpa],
    ['Motivation', application.motivation],
    ['Previous activities', application.previousActivities]
  ].filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '');
  const sessions = Array.isArray(track?.sessions)
    ? track.sessions
    : Array.isArray(application.sessions) ? application.sessions : [];
  const trackName = track?.name || application.trackName || 'General';

  return (
    <section className="clubs-page clubs-student-page clubs-application-page clubs-application-details-page">
      <button type="button" className="clubs-btn secondary clubs-application-back" onClick={onBack}>
        <span className="clubs-back-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5m7 7-7-7 7-7" />
        </svg></span>
        <span>Back to my applications</span>
      </button>
      <header className="clubs-review-head clubs-application-detail-hero">
        <span className="clubs-review-avatar" aria-hidden="true">{clubInitial}</span>
        <div className="clubs-review-identity">
          <span className="clubs-application-kicker">MY APPLICATION</span>
          <h1>{application.clubName || club?.name || 'Club application'}</h1>
          <span className="clubs-application-track-tag"><span>TRACK</span>{application.trackName || track?.name || 'General'}</span>
        </div>
        <span className={`club-status ${statusClass(application.status)}`}>{APPLICATION_TEXT[application.status] || application.status}</span>
      </header>

      {application.isTrackHead && (
        <p className="clubs-track-head-notice">
          {application.status === 'approved'
            ? 'You are the head of this track.'
            : application.status === 'rejected'
              ? 'Your request to be the head of this track was rejected.'
              : 'You requested to be the head of this track.'}
        </p>
      )}
      {application.clashesWithSchedule && <p className="clubs-warning">This track clashes with your schedule. You can still apply.</p>}
      {application.status !== 'pending' && (
        <p className="clubs-application-decision-note">
          {application.decisionNote
            ? `Note from the club president: ${application.decisionNote}`
            : 'The club president did not include a reason with this decision.'}
        </p>
      )}
      {application.previousRejections?.map((rejection, index) => (
        <p key={`${rejection.trackName}-${index}`} className="clubs-application-decision-note">
          Previous rejection for {rejection.trackName || 'another track'}: {rejection.note || 'The president did not include a reason.'}
        </p>
      ))}

      {president && (
        <section className="clubs-application-detail-card" aria-labelledby="club-application-president">
          <h2 id="club-application-president">Club president</h2>
          <dl className="clubs-application-detail-fields">
            <div><dt>Name</dt><dd>{president.name || 'Not provided'}</dd></div>
            <div><dt>Email</dt><dd>{president.email
              ? <a href={`mailto:${president.email}`}>{president.email}</a>
              : 'Not provided'}</dd></div>
          </dl>
        </section>
      )}

      <section className="clubs-application-detail-card" aria-labelledby="club-application-info">
        <h2 id="club-application-info">Application details</h2>
        {personalDetails.length
          ? <dl className="clubs-application-detail-fields">
              {personalDetails.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          : <p className="clubs-hint">Submitted application details are not available here.</p>}
      </section>

      <section className="clubs-application-detail-card" aria-labelledby="club-application-sessions">
        <h2 id="club-application-sessions">{trackName} sessions</h2>
        {sessions.length
          ? <ul className="club-sessions">
              {sessions.map((session, index) => (
                <li key={session.id || `${session.day || 'session'}-${index}`}>
                  <span><strong>{session.day || 'Day not specified'}</strong>{session.startTime && session.endTime ? ` ${session.startTime}–${session.endTime}` : ''}{session.location ? ` · ${session.location}` : ''}</span>
                </li>
              ))}
            </ul>
          : <p className="clubs-hint">Session details are not available for this application.</p>}
      </section>

      {application.status !== 'rejected' && (
        <div className="clubs-actions left">
          <button type="button" className="secondary-button clubs-withdraw-action" onClick={onWithdraw}>
            {application.status === 'approved' ? 'Leave this club' : 'Withdraw application'}
          </button>
        </div>
      )}
    </section>
  );
}

function ClubPresidentApplicationPage({ application, club, request, error, notice, onDismissNotice, onBack, onDecision, onRemoveMember, onError }) {
  const [decisionNote, setDecisionNote] = useState('');
  const [confirmingRejection, setConfirmingRejection] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const trackId = application.trackId || application.track?.id || application.track?._id;
  const track = club.tracks?.find((item) =>
    (trackId && String(item.id) === String(trackId)) || item.name === application.trackName
  );
  const scheduleTrackId = track?.id || trackId || 'none';
  const sessions = club.schedule?.trackSessions?.find((entry) =>
    String(entry.trackId || 'none') === String(scheduleTrackId)
  )?.sessions || track?.sessions || [];
  const trackName = track?.name || application.trackName || 'General';
  const initials = application.fullName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
  const canViewCv = /\.pdf$/i.test(application.cv?.name || '');

  useEffect(() => {
    setDecisionNote('');
    setConfirmingRejection(false);
    setConfirmingRemoval(false);
  }, [application.id]);

  return (
    <section className="clubs-page clubs-student-page clubs-application-page clubs-admin-application-page clubs-application-review-page">
      <button type="button" className="clubs-btn secondary clubs-application-back" onClick={onBack}>
        <span className="clubs-back-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5m7 7-7-7 7-7" />
        </svg></span>
        <span>Back to applications</span>
      </button>
      <header className="clubs-review-head">
        <span className="clubs-review-avatar" aria-hidden="true">{initials}</span>
        <div className="clubs-review-identity">
          <span className="clubs-application-kicker">APPLICATION REVIEW</span>
          <h1>{application.fullName}</h1>
          <p>{application.student?.email || 'Email not provided'}</p>
          <span className="clubs-review-context">{club.name} · {trackName}</span>
        </div>
        <span className={`club-status ${statusClass(application.status)}`}>{APPLICATION_TEXT[application.status] || application.status}</span>
      </header>

      {notice && <LoginSuccessToast key={notice} topLayer message={notice} dismissLabel="Dismiss club message" onDismiss={onDismissNotice} />}
      {error && <ErrorDialog message={error} title="Something went wrong" closeLabel="Cancel" showCloseIcon onClose={() => onError('')} />}
      {application.isTrackHead && (
        <p className="clubs-track-head-notice" role="status">
          The applicant requested to be the head of this track. Approval rechecks their schedule and head-role eligibility.
        </p>
      )}
      {application.clashesWithSchedule && <p className="clubs-warning">This track clashes with the applicant’s class schedule.</p>}

      <dl className="clubs-review-stats">
        <div className="is-violet"><dt>GPA</dt><dd>{application.gpa ?? 'Not provided'}</dd></div>
        <div className="is-blue"><dt>Track</dt><dd>{trackName}</dd></div>
        <div className="is-teal"><dt>Weekly sessions</dt><dd>{sessions.length}</dd></div>
        <div className="is-amber"><dt>Schedule fit</dt><dd>{application.clashesWithSchedule === true ? 'Conflict' : application.clashesWithSchedule === false ? 'No clash' : 'Not checked'}</dd></div>
      </dl>

      <section className="clubs-review-card is-blue" aria-labelledby="admin-application-details">
        <h2 id="admin-application-details">
          <span className="clubs-review-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" /></svg>
          </span>
          Applicant details
        </h2>
        <dl className="clubs-review-fields">
          <div><dt>Email</dt><dd>{application.student?.email || 'Not provided'}</dd></div>
          <div><dt>Student ID</dt><dd>{application.student?.studentId || 'Not provided'}</dd></div>
          <div><dt>Major</dt><dd>{application.major || 'Not provided'}</dd></div>
        </dl>
        <div className="clubs-review-answer">
          <h3>Why they want to join</h3>
          <p>{application.motivation || 'No response provided.'}</p>
        </div>
        {application.previousActivities && (
          <div className="clubs-review-answer">
            <h3>Previous activities</h3>
            <p>{application.previousActivities}</p>
          </div>
        )}
        {application.status !== 'pending' && application.decisionNote && (
          <div className="clubs-review-answer">
            <h3>Decision note</h3>
            <p>{application.decisionNote}</p>
          </div>
        )}
        {application.cv && (
          <div className="clubs-review-file-actions">
            {canViewCv && (
              <button type="button" className="secondary-button clubs-application-action" onClick={() =>
                request.preview(`/api/clubs/applications/${application.id}/cv`).catch((e) => onError(e.message))
              }>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
                View CV
              </button>
            )}
            <button type="button" className="secondary-button clubs-application-action" onClick={() =>
              request.download(`/api/clubs/applications/${application.id}/cv`, application.cv.name).catch((e) => onError(e.message))
            }>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></svg>
              Download CV
            </button>
          </div>
        )}
      </section>

      <section className="clubs-review-card is-teal" aria-labelledby="admin-application-sessions">
        <h2 id="admin-application-sessions">
          <span className="clubs-review-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" /></svg>
          </span>
          {trackName} sessions
        </h2>
        {sessions.length
          ? <ul className="club-sessions">
              {sessions.map((session, index) => (
                <li key={session.id || `${session.day || 'session'}-${index}`}>
                  <span><strong>{session.day || 'Day not specified'}</strong>{session.startTime && session.endTime ? ` ${session.startTime}–${session.endTime}` : ''}{session.location ? ` · ${session.location}` : ''}</span>
                </li>
              ))}
            </ul>
          : <p className="clubs-hint">Session details are not available for this track.</p>}
      </section>

      {application.status === 'pending' && (
        <div className="clubs-actions left clubs-review-decisions">
          <label className="clubs-decision-note">
            <span className="clubs-decision-note-heading">
              <span>Decision reason</span>
              <span className="clubs-decision-note-optional">Optional</span>
            </span>
            <textarea
              rows="3"
              maxLength="500"
              value={decisionNote}
              onChange={(event) => setDecisionNote(event.target.value)}
              aria-describedby="clubs-decision-note-hint"
              placeholder="Write a thoughtful message for the applicant..."
            />
            <span id="clubs-decision-note-hint" className="clubs-decision-note-hint">
              This note will be shared with the applicant. Up to 500 characters.
            </span>
          </label>
          <button type="button" className="primary-button" onClick={() => onDecision(application, 'approved', decisionNote)}>Approve</button>
          <button type="button" className="secondary-button" onClick={() => setConfirmingRejection(true)}>Reject</button>
        </div>
      )}
      {confirmingRejection && (
        <AccountStatusConfirmation
          message={`Reject ${application.fullName}'s application to ${club.name}?`}
          dismissLabel="Close rejection confirmation"
          onCancel={() => setConfirmingRejection(false)}
          onConfirm={() => {
            setConfirmingRejection(false);
            onDecision(application, 'rejected', decisionNote);
          }}
        />
      )}
      {application.status === 'approved' && (
        <div className="clubs-actions left clubs-review-decisions">
          <button type="button" className="secondary-button clubs-remove-member" onClick={() => setConfirmingRemoval(true)}>
            Remove student from club
          </button>
        </div>
      )}
      {confirmingRemoval && (
        <AccountStatusConfirmation
          message={`Remove ${application.fullName} from ${club.name}? Their membership will end.`}
          dismissLabel="Close member removal confirmation"
          onCancel={() => setConfirmingRemoval(false)}
          onConfirm={() => {
            setConfirmingRemoval(false);
            onRemoveMember(application);
          }}
        />
      )}
    </section>
  );
}

export default function ClubsStudentPage({ base, token, onBack }) {
  const request = useMemo(() => createClubsRequest(base, token), [base, token]);
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [data, setData] = useState(null);
  const [managed, setManaged] = useState([]);
  const [mine, setMine] = useState([]);
  const [tab, setTab] = useState('clubs');
  const [clubScope, setClubScope] = useState('all');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedClubId, setSelectedClubId] = useState(null);
  const [applying, setApplying] = useState(null);
  const [viewingApplication, setViewingApplication] = useState(null);
  const [reviewingApplication, setReviewingApplication] = useState(null);
  const [presidentApplicationsClubId, setPresidentApplicationsClubId] = useState(null);
  const [withdrawConfirmation, setWithdrawConfirmation] = useState(null);
  const [viewingTracks, setViewingTracks] = useState(null);
  const [scheduleView, setScheduleView] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const loadedTermId = useRef(null);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const onMessage = useCallback((m) => { setError(''); setNotice(m); }, []);
  const clearNotice = useCallback(() => setNotice(''), []);
  const onError = useCallback((m) => { if (m) setNotice(''); setError(m); }, []);
  const updateApplicationViews = useCallback((available, currentApplications) => {
    setData(available);
    setMine(currentApplications);
    setViewingApplication((current) => {
      if (!current) return current;
      return currentApplications.find((application) => String(application.id) === String(current.id)) || current;
    });
  }, []);

  useEffect(() => {
    request('/api/terms').then((d) => {
      const list = availableClubTerms(d.terms || []);
      const selectableTerms = list.filter((term) => !isPastTerm(term));
      setTerms(list);
      setTermId((current) => selectableTerms.some((term) => String(term.id) === String(current))
        ? current
        : defaultClubTerm(selectableTerms)?.id || '');
    }).catch((e) => onError(e.message));
  }, [request, onError]);

  useEffect(() => {
    if (!termId) {
      setLoading(false);
      setData(null);
      setManaged([]);
      setMine([]);
      return;
    }
    if (loadedTermId.current !== termId) setLoading(true);
    const q = `?term=${encodeURIComponent(termId)}`;
    Promise.all([
      request(`/api/clubs/available${q}`),
      request(`/api/clubs/managed${q}`).catch(() => ({ clubs: [] })),
      request(`/api/clubs/applications/mine${q}`).catch(() => ({ applications: [] }))
    ]).then(([available, managedData, applications]) => {
      const currentApplications = applications.applications || [];
      updateApplicationViews(available, currentApplications);
      setManaged(managedData.clubs || []);
      loadedTermId.current = termId;
      if (!termId && available.term) setTermId(available.term.id);
      setError('');
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [request, termId, reload, updateApplicationViews]);

  useEffect(() => {
    if (!termId) return undefined;
    let active = true;
    const refreshApplicationsWhenVisible = async () => {
      if (document.hidden) return;
      const q = `?term=${encodeURIComponent(termId)}`;
      try {
        const [available, applications] = await Promise.all([
          request(`/api/clubs/available${q}`),
          request(`/api/clubs/applications/mine${q}`)
        ]);
        if (active) updateApplicationViews(available, applications.applications || []);
      } catch (e) {
        if (active) onError(e.message);
      }
    };
    const interval = window.setInterval(refreshApplicationsWhenVisible, 30000);
    window.addEventListener('focus', refreshApplicationsWhenVisible);
    document.addEventListener('visibilitychange', refreshApplicationsWhenVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshApplicationsWhenVisible);
      document.removeEventListener('visibilitychange', refreshApplicationsWhenVisible);
    };
  }, [request, termId, onError, updateApplicationViews]);

  const clubs = data?.clubs || [];
  const myClubs = clubs.filter((club) => club.myApplication?.status === 'approved');
  const scopedClubs = clubScope === 'mine' ? myClubs : clubs;
  const normalizedQuery = query.trim().toLowerCase();
  const fitsCount = scopedClubs.filter((club) => club.match !== 'conflict').length;
  const defaultTermId = terms.find((term) => !isPastTerm(term))?.id || data?.term?.id || '';
  const selectedTerm = terms.find((term) => String(term.id) === String(termId));
  const filteredByTerm = Boolean(termId && defaultTermId && String(termId) !== String(defaultTermId));
  const filterChips = [
    ...(filter === 'fits' ? [{ key: 'schedule', label: 'Fits my schedule', onRemove: () => setFilter('all') }] : []),
    ...(filteredByTerm && selectedTerm ? [{ key: 'term', label: termLabel(selectedTerm), onRemove: () => setTermId(defaultTermId) }] : [])
  ];
  const activeFilterCount = (filter === 'fits' ? 1 : 0) + (filteredByTerm ? 1 : 0);
  const shown = scopedClubs.filter((club) =>
    (filter === 'all' || club.match !== 'conflict') &&
    (!normalizedQuery || String(club.name || '').toLowerCase().includes(normalizedQuery))
  );
  const selectedClub = scheduleView?.club ||
    shown.find((club) => String(club.id) === String(selectedClubId)) ||
    null;
  const [detailClub, detailClosing] = useExitValue(scheduleView ? null : selectedClub);
  const clubsToShow = scheduleView ? [scheduleView.club] : shown;
  const canApplyToSchedule = Boolean(scheduleView &&
    !scheduleView.club.isPresident &&
    !scheduleView.club.myApplication &&
    !scheduleView.club.isFull &&
    !scheduleView.club.isApplicationClosed
  );

  function applyToSchedule() {
    if (!scheduleView || !canApplyToSchedule) return;
    setApplying({ club: scheduleView.club, track: scheduleView.track });
    setScheduleView(null);
  }

  function clearFilters() {
    setFilter('all');
    setTermId(defaultTermId);
  }

  function toggleSchedule(club, track) {
    const key = `${club.id}:${track.id || ''}`;
    if (scheduleView?.key === key) {
      setScheduleView(null);
      return;
    }
    setSelectedClubId(club.id);
    setViewingTracks(null);
    setScheduleView({ key, club, track, loading: true, data: null, error: '' });
    request(`/api/clubs/${club.id}/preview?term=${encodeURIComponent(termId)}&track=${encodeURIComponent(track.id || '')}`)
      .then((preview) => setScheduleView((current) => current?.key === key ? { ...current, loading: false, data: preview } : current))
      .catch((e) => setScheduleView((current) => current?.key === key ? { ...current, loading: false, error: e.message } : current));
  }

  function askToWithdraw(app, club, onSuccess) {
    setWithdrawConfirmation({ app, club, onSuccess });
  }

  async function withdraw(app) {
    try {
      const d = await request(`/api/clubs/applications/${app.id}`, { method: 'DELETE' });
      onMessage(d.message);
      refresh();
      return true;
    } catch (e) {
      onError(e.message);
      return false;
    }
  }

  async function confirmWithdraw() {
    const target = withdrawConfirmation;
    setWithdrawConfirmation(null);
    if (await withdraw(target.app)) target.onSuccess?.();
  }

  async function decideApplication(app, decision, note = '') {
    onError('');
    try {
      const result = await request(`/api/clubs/applications/${app.id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, note: note.trim() })
      });
      onMessage(result.message);
      refresh();
      setReviewingApplication(null);
    } catch (e) {
      onError(e.message);
    }
  }

  async function downloadPdf(club) {
    try { await request.download(eventsPdfPath(club.id, termId), `${club.name}-events.pdf`); }
    catch (e) { onError(e.message); }
  }

  if (applying) {
    return (
      <ClubApplicationPage
        request={request} club={applying.club} track={applying.track} termId={termId}
        onBack={() => setApplying(null)}
        onDone={(message) => { setApplying(null); setViewingTracks(null); onMessage(message); setTab('applications'); refresh(); }}
      />
    );
  }

  if (reviewingApplication) {
    return (
      <ClubPresidentApplicationPage
        application={reviewingApplication.application}
        club={reviewingApplication.club}
        request={request}
        onDismissNotice={clearNotice}
        error={error}
        notice={notice}
        onError={onError}
        onBack={() => setReviewingApplication(null)}
        onDecision={decideApplication}
        onRemoveMember={async (app) => {
          onError('');
          try {
            const result = await request(`/api/clubs/applications/${app.id}/member`, { method: 'DELETE' });
            onMessage(result.message);
            refresh();
            setReviewingApplication(null);
          } catch (e) {
            onError(e.message);
          }
        }}
      />
    );
  }

  if (viewingApplication) {
    const applicationClubId = viewingApplication.clubId || viewingApplication.club?.id || viewingApplication.club?._id;
    const applicationClub = clubs.find((club) =>
      (applicationClubId && String(club.id) === String(applicationClubId)) || club.name === viewingApplication.clubName
    ) || viewingApplication.club;
    const applicationTrackId = viewingApplication.trackId || viewingApplication.track?.id || viewingApplication.track?._id;
    const applicationTrack = applicationClub?.tracks?.find((track) =>
      (applicationTrackId && String(track.id) === String(applicationTrackId)) || track.name === viewingApplication.trackName
    ) || viewingApplication.track;

    return (
      <>
      <ClubApplicationDetailsPage
        application={viewingApplication}
        club={applicationClub}
        track={applicationTrack}
        onBack={() => setViewingApplication(null)}
        onWithdraw={() => askToWithdraw(viewingApplication, { name: viewingApplication.clubName }, () => {
          setViewingApplication(null);
          setTab('applications');
        })}
      />
      {withdrawConfirmation && <AccountStatusConfirmation
        message={withdrawConfirmation.app.status === 'approved'
          ? `Leave ${withdrawConfirmation.club.name}?`
          : `Withdraw your application to ${withdrawConfirmation.club.name}?`}
        dismissLabel="Close withdrawal confirmation"
        onCancel={() => setWithdrawConfirmation(null)}
        onConfirm={confirmWithdraw}
      />}
      </>
    );
  }

  if (scheduleView) {
    const { club, track } = scheduleView;
    const data = scheduleView.data;
    return (
      <section className="clubs-page clubs-student-page ct-week-page">
        <button type="button" className="clubs-btn secondary clubs-application-back" onClick={() => setScheduleView(null)}>
          <span className="clubs-back-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m7 7-7-7 7-7" /></svg></span>
          <span>Back to {club.name}</span>
        </button>
        <header className="ct-week-hero">
          <span className="ct-week-avatar" aria-hidden="true">{String(club.name || '?').trim().charAt(0).toUpperCase()}</span>
          <div className="ct-week-copy">
            <span className="cp-kicker">YOUR WEEK WITH THIS TRACK</span>
            <h1>{club.name} <span>· {track.name}</span></h1>
            <div className="ct-week-chips">
              {track.committee && <span className="club-tag">{track.committee}</span>}
              {data?.scheduleAvailable && (data.hasClash
                ? <span className="ct-chip is-bad">{data.clashes.length} {data.clashes.length === 1 ? 'clash' : 'clashes'}</span>
                : <span className="ct-chip is-good">No clashes</span>)}
              {data?.scheduleAvailable && <span className="ct-chip">{data.newDaysUsed.length ? `Uses your day off: ${data.newDaysUsed.join(', ')}` : 'Keeps your days off'}</span>}
              {data?.scheduleAvailable && <span className="ct-chip">Days off after joining: {data.daysOffAfter.length ? data.daysOffAfter.join(', ') : 'none'}</span>}
            </div>
          </div>
          {canApplyToSchedule && <button type="button" className="clubs-add-club ct-week-apply" onClick={applyToSchedule}>
            <span className="clubs-add-club-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
            Apply to {track.name}
          </button>}
        </header>
        {data?.hasClash && <p className="clubs-warning">Clash: {data.clashes.join(' · ')}. You can still apply.</p>}
        {scheduleView.loading && <ListSkeleton inset rows={6} label="Loading your weekly schedule…" />}
        {scheduleView.error && <p className="clubs-warning" role="alert">{scheduleView.error}</p>}
        {data && <div className="ct-week-board"><SchedulePreview data={data} hideSummary /></div>}
      </section>
    );
  }

  if (viewingTracks) {
    const { club, tracks } = viewingTracks;
    return (
      <section className={`clubs-page clubs-student-page clubs-tracks-page${scheduleView ? ' has-schedule' : ''}`}>
        <button type="button" className="clubs-btn secondary clubs-application-back" onClick={() => setViewingTracks(null)}>
          <span className="clubs-back-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5m7 7-7-7 7-7" />
          </svg></span>
          <span>Back to clubs</span>
        </button>
        <header className="clubs-heading">
          <div>
            <span className="clubs-application-kicker">CLUB TRACKS</span>
            <h1>{club.name}</h1>
            <p>{club.category || 'Club'} · {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}</p>
          </div>
        </header>
        <div className={`clubs-tracks-page-layout${scheduleView ? ' has-schedule' : ''}`}>
          <div className="clubs-tracks-page-list">
            {tracks.map((track) => (
              <TrackRow
                key={track.id || 'general'}
                club={club}
                track={track}
                onApply={(selectedClub, selectedTrack) => { setApplying({ club: selectedClub, track: selectedTrack }); setScheduleView(null); }}
                onToggleSchedule={toggleSchedule}
                scheduleView={scheduleView}
              />
            ))}
          </div>
          {scheduleView && (
            <aside className="clubs-schedule-detail" aria-label="Weekly schedule preview">
              <header className="clubs-schedule-detail-head">
                <div>
                  <span className="clubs-schedule-eyebrow">YOUR WEEK</span>
                  <h2>{scheduleView.club.name}</h2>
                  <p>{scheduleView.track.name}{scheduleView.track.committee ? ` · ${scheduleView.track.committee}` : ''}</p>
                </div>
                <div className="clubs-schedule-detail-actions">
                  {canApplyToSchedule && <button type="button" className="clubs-btn" onClick={applyToSchedule}>Apply</button>}
                  <button type="button" className="clubs-detail-close" aria-label="Close schedule preview" onClick={() => setScheduleView(null)}>×</button>
                </div>
              </header>
              {scheduleView.loading && <ListSkeleton inset rows={4} label="Loading your weekly schedule…" />}
              {scheduleView.error && <p className="clubs-error" role="alert">{scheduleView.error}</p>}
              {scheduleView.data && <SchedulePreview data={scheduleView.data} />}
            </aside>
          )}
        </div>
      </section>
    );
  }

  return (
    <>
    <section className={`clubs-page clubs-student-page${scheduleView ? ' has-schedule' : ''}${tab === 'clubs' && selectedClub ? ' has-club-selection' : ''}`}>
      <header className="clubs-heading">
        <div className="clubs-heading-title">
          {onBack ? <PageTitleBack onBack={onBack} noHelp><h1>Clubs &amp; activities</h1></PageTitleBack> : <h1>Clubs &amp; activities</h1>}
        </div>
        <div className="clubs-heading-tools">
          <HelpButton text={CLUBS_HELP_TEXT} />
        </div>
      </header>

      <div className="clubs-tabs" role="tablist" aria-label="Clubs sections">
        <button type="button" role="tab" aria-selected={tab === 'clubs'} className={`clubs-tab${tab === 'clubs' ? ' active' : ''}`} onClick={() => setTab('clubs')}>Clubs <span>{clubs.length}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'applications'} className={`clubs-tab${tab === 'applications' ? ' active' : ''}`} onClick={() => setTab('applications')}>My applications <span>{mine.length}</span></button>
        {managed.length > 0 && (
          <button type="button" role="tab" aria-selected={tab === 'president'} className={`clubs-tab${tab === 'president' ? ' active' : ''}`} onClick={() => setTab('president')}>
            I am a club president <span>{managed.length}</span>
          </button>
        )}
      </div>

      {notice && <LoginSuccessToast key={notice} topLayer message={notice} dismissLabel="Dismiss club message" onDismiss={clearNotice} />}
      {error && <ErrorDialog message={error} title="Something went wrong" closeLabel="Cancel" showCloseIcon onClose={() => setError('')} />}
      {data && !data.scheduleAvailable && <p className="clubs-warning" role="status">{data.message}. Clashes can’t be checked until your schedule is ready, but you can still apply.</p>}

      {tab === 'clubs' && (
        <>
          <div className="clubs-student-scope" role="group" aria-label="Club membership filter">
            <button type="button" className={clubScope === 'all' ? 'active' : ''} aria-pressed={clubScope === 'all'} onClick={() => { setClubScope('all'); setSelectedClubId(null); setScheduleView(null); }}>
              All clubs <span>{clubs.length}</span>
            </button>
            <button type="button" className={clubScope === 'mine' ? 'active' : ''} aria-pressed={clubScope === 'mine'} onClick={() => { setClubScope('mine'); setSelectedClubId(null); setScheduleView(null); }}>
              My clubs <span>{myClubs.length}</span>
            </button>
          </div>
          <SearchBar
            value={query}
            onChange={setQuery}
            ariaLabel="Search clubs by name"
            placeholder="Search by club name"
            filterTitle="Filter clubs"
            activeCount={activeFilterCount}
            chips={filterChips}
          >
            <label className="form-field">
              <span>Term</span>
              <select data-native-select value={termId} onChange={(e) => { setTermId(e.target.value); setScheduleView(null); }}>
                {terms.filter((term) => !isPastTerm(term)).map((term) => <option key={term.id} value={term.id}>{termLabel(term)}</option>)}
              </select>
            </label>
            <label className="form-field">
              <span>Schedule fit</span>
              <select data-native-select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">All clubs ({scopedClubs.length})</option>
                <option value="fits">Fits my schedule ({fitsCount})</option>
              </select>
            </label>
            <ClearButton className="secondary-button" disabled={!activeFilterCount} onClear={clearFilters}>Clear</ClearButton>
          </SearchBar>
          <div className={`clubs-browse-layout${scheduleView ? ' has-schedule' : selectedClub ? ' has-detail' : ''}${detailClosing ? ' is-closing' : ''}`}>
            <div className="clubs-browse-list">
              {scheduleView ? (
                <ul className="clubs-list">
                  {clubsToShow.map((club) => (
                    <ClubCard key={club.id} club={club} scheduleView={scheduleView}
                      onWithdraw={askToWithdraw} onPdf={downloadPdf}
                      onToggleSchedule={clubScope === 'mine' ? toggleSchedule : undefined}
                      onViewTracks={(selectedClub, tracks) => { setViewingTracks({ club: selectedClub, tracks }); setScheduleView(null); }}
                      onPreviewTrack={toggleSchedule} onApply={(c, t) => setApplying({ club: c, track: t })} />
                  ))}
                </ul>
              ) : (
                <>
                  <div className="clubs-browse-list-head">
                    <h2>{loading ? 'Loading clubs…' : `${shown.length} ${shown.length === 1 ? 'club' : 'clubs'}`}</h2>
                  </div>
                  {loading && <ListSkeleton inset rows={6} label="Loading clubs…" />}
                  {!loading && !shown.length && !error && <p className="clubs-empty">
                    {!scopedClubs.length && clubScope === 'mine'
                      ? 'You have not been accepted to any clubs for this term yet.'
                      : !clubs.length
                      ? 'No clubs are published for this term yet.'
                      : normalizedQuery
                        ? `No club names match “${query.trim()}”. Try another name or change the schedule filter.`
                        : 'No published club fits your schedule. Choose “All clubs” in the filter to see the rest.'}
                  </p>}
                  <ul className="clubs-student-club-list">
                    {shown.map((club) => (
                      <li key={club.id}>
                        <button
                          type="button"
                          className={`clubs-student-club-row${selectedClub && String(selectedClub.id) === String(club.id) ? ' is-selected' : ''}`}
                          aria-pressed={Boolean(selectedClub && String(selectedClub.id) === String(club.id))}
                          onClick={() => setSelectedClubId(club.id)}
                        >
                          <span className="clubs-student-club-row-head">
                            <strong>{club.name}</strong>
                            <span className="club-tag">{club.category}</span>
                            {(club.myApplication?.status === 'approved' || club.isPresident) && (
                              <span className="clubs-student-club-badges">
                                {club.myApplication?.status === 'approved' && <span className="clubs-joined-badge">Joined</span>}
                                {club.isPresident && <span className="clubs-president-badge">President</span>}
                              </span>
                            )}
                          </span>
                          <small>
                            {club.president?.name || 'President not chosen'} · {club.tracks.length} {club.tracks.length === 1 ? 'track' : 'tracks'} · {club.memberCount} members
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {scheduleView && (
              <aside className="clubs-schedule-detail" aria-label="Weekly schedule preview">
                <header className="clubs-schedule-detail-head">
                  <div>
                    <span className="clubs-schedule-eyebrow">YOUR WEEK</span>
                    <h2>{scheduleView.club.name}</h2>
                    <p>{scheduleView.track.name}{scheduleView.track.committee ? ` · ${scheduleView.track.committee}` : ''}</p>
                  </div>
                  <div className="clubs-schedule-detail-actions">
                    {canApplyToSchedule && <button type="button" className="clubs-btn" onClick={applyToSchedule}>Apply</button>}
                    <button type="button" className="clubs-detail-close" aria-label="Close schedule preview" onClick={() => setScheduleView(null)}>×</button>
                  </div>
                </header>
                {scheduleView.loading && <ListSkeleton inset rows={4} label="Loading your weekly schedule…" />}
                {scheduleView.error && <p className="clubs-error" role="alert">{scheduleView.error}</p>}
                {scheduleView.data && <SchedulePreview data={scheduleView.data} />}
              </aside>
            )}
            {!scheduleView && detailClub && (
              <div className={`clubs-browse-detail${detailClosing ? ' is-closing' : ''}`} aria-label="Selected club details" aria-hidden={detailClosing || undefined}>
                <ul className="clubs-list">
                  <ClubCard
                    club={detailClub}
                    scheduleView={null}
                    onWithdraw={askToWithdraw}
                    onPdf={downloadPdf}
                    onToggleSchedule={clubScope === 'mine' ? toggleSchedule : undefined}
                    onClose={() => setSelectedClubId(null)}
                    onViewTracks={(club, tracks) => setViewingTracks({ club, tracks })}
                    onPreviewTrack={toggleSchedule}
                    onApply={(c, t) => setApplying({ club: c, track: t })}
                  />
                </ul>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'applications' && (
        <>
          {loading && <ListSkeleton rows={5} label="Loading your applications…" />}
          {!loading && !mine.length && <p className="clubs-empty">You have not applied to any club in this term.</p>}
          {!loading && <ul className="clubs-requests">
            {mine.map((a) => (
              <li key={a.id}>
                <strong>{a.clubName}</strong>
                <span className="club-tag">{a.trackName || 'General'}</span>
                {a.isTrackHead && <span className="clubs-track-head-badge">{a.status === 'approved' ? 'Track head' : a.status === 'rejected' ? 'Head request rejected' : 'Head requested'}</span>}
                <span className={`club-status ${statusClass(a.status)}`}>{APPLICATION_TEXT[a.status]}</span>
                {a.clashesWithSchedule && <em>Clashes with your classes</em>}
                {a.decisionNote && <em>Note: {a.decisionNote}</em>}
                <div className="clubs-student-application-actions">
                  <button type="button" className="secondary-button clubs-application-action" onClick={() => setViewingApplication(a)}>View application</button>
                  {a.status !== 'rejected' && (
                    <button type="button" className="secondary-button clubs-withdraw-action" onClick={() => askToWithdraw(a, { name: a.clubName })}>
                      {a.status === 'approved' ? 'Leave' : 'Withdraw'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>}
        </>
      )}

      {tab === 'president' && (
        loading
          ? <ListSkeleton rows={4} label="Loading your managed clubs…" />
          : <ClubPresidentPanel
              request={request} termId={termId} clubs={managed}
              scheduleBlocks={data?.scheduleAvailable ? data.scheduleBlocks : []}
              applicationsClubId={presidentApplicationsClubId} onOpenApplications={setPresidentApplicationsClubId}
              onReload={refresh} onMessage={onMessage} onError={onError}
              onViewApplication={(application, club) => {
                setError('');
                setNotice('');
                setPresidentApplicationsClubId(club.id);
                setReviewingApplication({ application, club });
              }}
            />
      )}

    </section>
    {withdrawConfirmation && <AccountStatusConfirmation
      message={withdrawConfirmation.app.status === 'approved'
        ? `Leave ${withdrawConfirmation.club.name}?`
        : `Withdraw your application to ${withdrawConfirmation.club.name}?`}
      dismissLabel="Close withdrawal confirmation"
      onCancel={() => setWithdrawConfirmation(null)}
      onConfirm={confirmWithdraw}
    />}
    </>
  );
}

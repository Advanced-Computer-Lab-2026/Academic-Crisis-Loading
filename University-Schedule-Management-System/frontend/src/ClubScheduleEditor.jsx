import { useState } from 'react';
import AppConfirmDialog from './AppConfirmDialog.jsx';
import ClubSessionsEditor, { cleanSessions } from './ClubSessionsEditor.jsx';
import './clubs.css';

// The editable state of a club schedule: sessions of every track, plus the important events.
export function initialScheduleState(club) {
  const sessionsByTrack = {};
  const keys = club.tracks.length ? club.tracks.map((t) => t.id) : ['none'];
  for (const key of keys) {
    const found = club.schedule.trackSessions.find((ts) => (ts.trackId || 'none') === key);
    sessionsByTrack[key] = cleanSessions(found?.sessions || []);
  }
  return {
    sessionsByTrack,
    events: club.schedule.events.map(({ name, date, startTime, endTime }) => ({
      name, date, startTime: startTime || '', endTime: endTime || ''
    })),
    applicationDeadline: club.schedule.applicationDeadline || ''
  };
}

export const cleanEvents = (events) => events
  .filter((e) => e.name.trim() && e.date)
  .map((e) => ({ name: e.name.trim(), date: e.date, startTime: e.startTime || '', endTime: e.endTime || '' }));
export const localDateInputValue = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function eventConflictMessage(event, scheduleBlocks) {
  if (event.date && event.date < localDateInputValue()) return 'Event date cannot be in the past.';
  const hasStart = Boolean(event.startTime);
  const hasEnd = Boolean(event.endTime);
  if (hasStart !== hasEnd) return 'Enter both the start and end times, or leave both blank.';
  if (hasStart && event.startTime >= event.endTime) return 'The end time must be later than the start time.';
  if (!event.date || !scheduleBlocks.length) return '';

  const [year, month, day] = event.date.split('-').map(Number);
  if (!year || !month || !day) return '';
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const dayBlocks = scheduleBlocks.filter((block) => block.day === weekday);
  if (!dayBlocks.length) return '';
  if (!hasStart) return 'You have scheduled classes or club sessions on this day. Add event times to check for an overlap.';

  return dayBlocks.some((block) => event.startTime < block.endTime && event.endTime > block.startTime)
    ? 'This event overlaps with a class or club session on your schedule.'
    : '';
}

export function schedulePayload(state, termId) {
  return {
    term: termId,
    trackSessions: Object.entries(state.sessionsByTrack)
      .filter(([, sessions]) => sessions.length)
      .map(([id, sessions]) => ({ trackId: id === 'none' ? null : id, sessions: cleanSessions(sessions) })),
    events: cleanEvents(state.events),
    applicationDeadline: state.applicationDeadline || null
  };
}

function EventsEditor({ events, onChange, disabled, scheduleBlocks }) {
  const [removalIndex, setRemovalIndex] = useState(null);
  const minDate = localDateInputValue();
  const update = (i, key, value) => onChange(events.map((e, x) => (x === i ? { ...e, [key]: value } : e)));
  return (
    <>
      <fieldset className="clubs-sessions clubs-events-editor cev" disabled={disabled}>
        <legend className="header-sr-only">Important events</legend>
        <header className="cse-track-head">
          <span className="cse-track-icon is-pink" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7L12 2Z" /></svg></span>
          <div><h3>Important events</h3><small>Key dates for your club. Students can download them as a PDF.</small></div>
          <span className="cse-track-count">{events.length} {events.length === 1 ? 'event' : 'events'}</span>
        </header>
        {!events.length && <p className="cse-empty">No events yet. Add an orientation, a workshop or a deadline.</p>}
        <div className="cev-list">
          {events.map((e, i) => {
            const conflictMessage = eventConflictMessage(e, scheduleBlocks);
            const when = e.date ? new Date(`${e.date}T00:00:00`) : null;
            return (
              <div className={`cev-card${conflictMessage ? ' has-issue' : ''}`} key={i}>
                <span className="cev-date" aria-hidden="true">
                  <small>{when ? when.toLocaleDateString('en-GB', { month: 'short' }) : 'Date'}</small>
                  <b>{when ? when.getDate() : '–'}</b>
                  <small>{when ? when.toLocaleDateString('en-GB', { weekday: 'short' }) : ''}</small>
                </span>
                <div className="cev-fields">
                  <label className="cse-field cev-name"><span>Event name</span>
                    <input aria-label={`Event ${i + 1} name`} placeholder="e.g. Orientation day" value={e.name} maxLength={120} onChange={(ev) => update(i, 'name', ev.target.value)} />
                  </label>
                  <label className="cse-field"><span>Date</span>
                    <input type="date" aria-label={`Event ${i + 1} date`} min={minDate} value={e.date} onChange={(ev) => update(i, 'date', ev.target.value)} />
                  </label>
                  <label className="cse-field"><span>Starts <em>optional</em></span>
                    <input type="time" step="300" aria-label={`Event ${i + 1} start time (optional)`} value={e.startTime || ''} onChange={(ev) => update(i, 'startTime', ev.target.value)} />
                  </label>
                  <label className="cse-field"><span>Ends <em>optional</em></span>
                    <input type="time" step="300" aria-label={`Event ${i + 1} end time (optional)`} value={e.endTime || ''} onChange={(ev) => update(i, 'endTime', ev.target.value)} />
                  </label>
                </div>
                <button type="button" className="cse-remove cev-remove" aria-label={`Remove event ${i + 1}`} onClick={() => setRemovalIndex(i)}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
                </button>
                {conflictMessage && <p className="cev-issue" role="status">{conflictMessage}</p>}
              </div>
            );
          })}
        </div>
        {events.length < 30 && (
          <button type="button" className="cse-add" onClick={() => onChange([...events, { name: '', date: '', startTime: '', endTime: '' }])}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Add an event
          </button>
        )}
      </fieldset>
      {removalIndex !== null && (
        <AppConfirmDialog
          title={`Are you sure you want to remove ${events[removalIndex]?.name ? `"${events[removalIndex].name}"` : 'this event'}?`}
          points={[{ text: 'Save events afterwards to update the club calendar.' }]}
          confirmLabel="Yes, remove"
          danger
          onClose={() => setRemovalIndex(null)}
          onConfirm={() => {
            const index = removalIndex;
            setRemovalIndex(null);
            onChange(events.filter((_, eventIndex) => eventIndex !== index));
          }}
        />
      )}
    </>
  );
}

// Sessions are entered for each track of the club. Events are shared by the whole club.
export default function ClubScheduleEditor({ club, state, onChange, scheduleBlocks = [], sessionsDisabled = false, sessionsReadOnly = false, eventsDisabled = false }) {
  const tracks = club.tracks.length ? club.tracks : [{ id: 'none', name: 'Club sessions', committee: '' }];
  const eventScheduleBlocks = [
    ...scheduleBlocks,
    ...Object.values(state.sessionsByTrack).flatMap((sessions) => sessions.map(({ day, startTime, endTime }) => ({ day, startTime, endTime })))
  ];
  return (
    <div className="clubs-schedule-editor">
      {tracks.map((t) => (
        <section className="clubs-track-block cse-track" key={t.id}>
          <header className="cse-track-head">
            <span className="cse-track-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 2v4M16 2v4M3 10h18" /><rect x="3" y="4" width="18" height="18" rx="2" /></svg></span>
            <div><h3>{t.name}</h3><small>{t.committee || 'Weekly sessions'}</small></div>
            <span className="cse-track-count">{(state.sessionsByTrack[t.id] || []).length} {(state.sessionsByTrack[t.id] || []).length === 1 ? 'session' : 'sessions'}</span>
            {sessionsReadOnly && <span className="cse-lock" title="Ask the administrator to change sessions"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>Locked</span>}
          </header>
          <ClubSessionsEditor
            label={`Sessions of ${t.name}`}
            sessions={state.sessionsByTrack[t.id] || []}
            disabled={sessionsDisabled}
            readOnly={sessionsReadOnly}
            onChange={(sessions) => onChange({ ...state, sessionsByTrack: { ...state.sessionsByTrack, [t.id]: sessions } })}
          />
        </section>
      ))}
      <fieldset className="clubs-sessions clubs-deadline-editor cse-deadline" disabled={sessionsDisabled}>
        <legend className="header-sr-only">Application deadline</legend>
        <header className="cse-track-head">
          <span className="cse-track-icon is-amber" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></span>
          <div><h3>Application deadline</h3><small>When applications close this term</small></div>
        </header>
        <label className="clubs-deadline-field">Last day to apply
          <input
            type="date"
            value={state.applicationDeadline || ''}
            onChange={(event) => onChange({ ...state, applicationDeadline: event.target.value })}
          />
        </label>
        <p className="clubs-hint">Students can apply through the end of this date. Leave blank for no deadline this term.</p>
        {state.applicationDeadline && (
          <button type="button" className="clubs-link" onClick={() => onChange({ ...state, applicationDeadline: '' })}>Clear deadline</button>
        )}
      </fieldset>
      <EventsEditor events={state.events} disabled={eventsDisabled} scheduleBlocks={eventScheduleBlocks}
        onChange={(events) => onChange({ ...state, events })} />
    </div>
  );
}

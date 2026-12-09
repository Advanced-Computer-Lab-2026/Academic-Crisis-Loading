import { useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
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
      <fieldset className="clubs-sessions clubs-events-editor" disabled={disabled}>
        <legend>Important events</legend>
        <p className="clubs-events-note">Add key dates for your club. Students can download the event list as a PDF.</p>
        {events.map((e, i) => {
          const conflictMessage = eventConflictMessage(e, scheduleBlocks);
          return (
            <div className="clubs-event-row" key={i}>
              <input aria-label={`Event ${i + 1} name`} placeholder="Event name" value={e.name} maxLength={120} onChange={(ev) => update(i, 'name', ev.target.value)} />
              <input type="date" aria-label={`Event ${i + 1} date`} min={minDate} value={e.date} onChange={(ev) => update(i, 'date', ev.target.value)} />
              <label className="clubs-event-time-field">
                <span>Start time <small>Optional</small></span>
                <span className="clubs-event-time-input">
                  <input type="time" step="300" aria-label={`Event ${i + 1} start time (optional)`} value={e.startTime || ''} onChange={(ev) => update(i, 'startTime', ev.target.value)} />
                  {!e.startTime && <span aria-hidden="true">08:30 AM</span>}
                </span>
              </label>
              <label className="clubs-event-time-field">
                <span>End time <small>Optional</small></span>
                <span className="clubs-event-time-input">
                  <input type="time" step="300" aria-label={`Event ${i + 1} end time (optional)`} value={e.endTime || ''} onChange={(ev) => update(i, 'endTime', ev.target.value)} />
                  {!e.endTime && <span aria-hidden="true">09:30 AM</span>}
                </span>
              </label>
              <button type="button" className="clubs-link danger" onClick={() => setRemovalIndex(i)}>Remove</button>
              {conflictMessage && <p className="clubs-event-conflict" role="status">{conflictMessage}</p>}
            </div>
          );
        })}
        {events.length < 30 && (
          <button type="button" className="clubs-add-event" onClick={() => onChange([...events, { name: '', date: '', startTime: '', endTime: '' }])}>
            <span aria-hidden="true">+</span> Add an event
          </button>
        )}
      </fieldset>
      {removalIndex !== null && (
        <AccountStatusConfirmation
          message={`Remove "${events[removalIndex]?.name || 'this event'}"?`}
          dismissLabel="Close event removal confirmation"
          onCancel={() => setRemovalIndex(null)}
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
        <section className="clubs-track-block" key={t.id}>
          <h3>{t.name}{t.committee ? <span> · {t.committee}</span> : null}</h3>
          <ClubSessionsEditor
            label={`Sessions of ${t.name}`}
            sessions={state.sessionsByTrack[t.id] || []}
            disabled={sessionsDisabled}
            readOnly={sessionsReadOnly}
            onChange={(sessions) => onChange({ ...state, sessionsByTrack: { ...state.sessionsByTrack, [t.id]: sessions } })}
          />
        </section>
      ))}
      <fieldset className="clubs-sessions clubs-deadline-editor" disabled={sessionsDisabled}>
        <legend>Application deadline</legend>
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

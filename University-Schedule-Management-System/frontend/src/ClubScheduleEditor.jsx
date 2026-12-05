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
  return { sessionsByTrack, events: club.schedule.events.map(({ name, date }) => ({ name, date })) };
}

export const cleanEvents = (events) => events.filter((e) => e.name.trim() && e.date).map((e) => ({ name: e.name.trim(), date: e.date }));

export function schedulePayload(state, termId) {
  return {
    term: termId,
    trackSessions: Object.entries(state.sessionsByTrack)
      .filter(([, sessions]) => sessions.length)
      .map(([id, sessions]) => ({ trackId: id === 'none' ? null : id, sessions: cleanSessions(sessions) })),
    events: cleanEvents(state.events)
  };
}

function EventsEditor({ events, onChange, disabled }) {
  const update = (i, key, value) => onChange(events.map((e, x) => (x === i ? { ...e, [key]: value } : e)));
  return (
    <fieldset className="clubs-sessions" disabled={disabled}>
      <legend>Important events (students can download them as a PDF)</legend>
      {events.length === 0 && <p className="clubs-hint">No events yet, for example the opening event.</p>}
      {events.map((e, i) => (
        <div className="clubs-event-row" key={i}>
          <input aria-label={`Event ${i + 1} name`} placeholder="Event name" value={e.name} maxLength={120} onChange={(ev) => update(i, 'name', ev.target.value)} />
          <input type="date" aria-label={`Event ${i + 1} date`} value={e.date} onChange={(ev) => update(i, 'date', ev.target.value)} />
          <button type="button" className="clubs-link danger" onClick={() => onChange(events.filter((_, x) => x !== i))}>Remove</button>
        </div>
      ))}
      {events.length < 30 && (
        <button type="button" className="clubs-link" onClick={() => onChange([...events, { name: '', date: '' }])}>+ Add an event</button>
      )}
    </fieldset>
  );
}

// Sessions are entered for each track of the club. Events are shared by the whole club.
export default function ClubScheduleEditor({ club, state, onChange, sessionsDisabled = false, eventsDisabled = false }) {
  const tracks = club.tracks.length ? club.tracks : [{ id: 'none', name: 'Club sessions', committee: '' }];
  return (
    <div className="clubs-schedule-editor">
      {tracks.map((t) => (
        <section className="clubs-track-block" key={t.id}>
          <h3>{t.name}{t.committee ? <span> · {t.committee}</span> : null}</h3>
          <ClubSessionsEditor
            label={`Sessions of ${t.name}`}
            sessions={state.sessionsByTrack[t.id] || []}
            disabled={sessionsDisabled}
            onChange={(sessions) => onChange({ ...state, sessionsByTrack: { ...state.sessionsByTrack, [t.id]: sessions } })}
          />
        </section>
      ))}
      <EventsEditor events={state.events} disabled={eventsDisabled} onChange={(events) => onChange({ ...state, events })} />
    </div>
  );
}

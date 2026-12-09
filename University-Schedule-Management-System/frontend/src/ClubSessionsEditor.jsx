import { CLUB_DAYS } from './clubsApi.js';
import './clubs.css';

const NEW_SESSION = { day: 'Sunday', startTime: '18:00', endTime: '19:30', location: '' };

// Rows of (day, start, end, location) for one track.
export default function ClubSessionsEditor({ sessions, onChange, disabled = false, readOnly = false, label = 'Weekly sessions' }) {
  const update = (index, key, value) =>
    onChange(sessions.map((s, i) => (i === index ? { ...s, [key]: value } : s)));

  return (
    <div className="clubs-session-group">
      <p className="clubs-session-label">{label}</p>
      <fieldset className="clubs-sessions" aria-label={label} disabled={disabled}>
        {sessions.length === 0 && <p className="clubs-hint">No sessions yet.</p>}
        {sessions.map((s, i) => (
          <div className="clubs-session-row" key={i}>
            <select className="clubs-session-day" aria-label={`Session ${i + 1} day`} value={s.day} onChange={(e) => update(i, 'day', e.target.value)}>
              {CLUB_DAYS.map((d) => <option key={d}>{d}</option>)}
            </select>
            <input className="clubs-session-location" aria-label={`Session ${i + 1} location`} placeholder="Location" value={s.location} onChange={(e) => update(i, 'location', e.target.value)} />
            <label className="clubs-session-time-field">Start time
              <input className="clubs-session-start" type="time" step="300" aria-label={`Session ${i + 1} start time`} value={s.startTime} onChange={(e) => update(i, 'startTime', e.target.value)} required />
            </label>
            <label className="clubs-session-time-field">End time
              <input className="clubs-session-end" type="time" step="300" aria-label={`Session ${i + 1} end time`} value={s.endTime} onChange={(e) => update(i, 'endTime', e.target.value)} required />
            </label>
            {!readOnly && <button type="button" className="clubs-link danger clubs-session-remove" onClick={() => onChange(sessions.filter((_, x) => x !== i))}>Remove</button>}
          </div>
        ))}
        {!readOnly && sessions.length < 6 && (
          <button type="button" className="clubs-link" onClick={() => onChange([...sessions, { ...NEW_SESSION }])}>+ Add a session</button>
        )}
      </fieldset>
    </div>
  );
}

export const cleanSessions = (sessions = []) =>
  sessions.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location || '' }));

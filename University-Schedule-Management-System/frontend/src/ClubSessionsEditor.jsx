import { CLUB_DAYS } from './clubsApi.js';
import './clubs.css';

const NEW_SESSION = { day: 'Sunday', startTime: '18:00', endTime: '19:30', location: '' };

const minutes = (time) => { const [h, m] = String(time || '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
function duration(start, end) {
  const a = minutes(start); const b = minutes(end);
  if (a === null || b === null) return '';
  if (b <= a) return 'Ends before it starts';
  const total = b - a; const h = Math.floor(total / 60); const m = total % 60;
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ');
}

const Svg = ({ children, size = 16 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

// Weekly sessions (day, start, end, location) of one track, each shown as a small card.
export default function ClubSessionsEditor({ sessions, onChange, disabled = false, readOnly = false, label = 'Weekly sessions' }) {
  const update = (index, key, value) =>
    onChange(sessions.map((s, i) => (i === index ? { ...s, [key]: value } : s)));

  return (
    <fieldset className="cse" aria-label={label} disabled={disabled}>
      {sessions.length === 0 && <p className="cse-empty">No sessions yet. Add the first weekly session.</p>}
      {sessions.map((s, i) => {
        const length = duration(s.startTime, s.endTime);
        const bad = length === 'Ends before it starts';
        return (
          <div className={`cse-card${bad ? ' is-invalid' : ''}`} key={i}>
            <div className="cse-card-head">
              <span className="cse-index">{i + 1}</span>
              <b>Session {i + 1}</b>
              {length && <span className={`cse-length${bad ? ' is-bad' : ''}`}><Svg size={13}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>{length}</span>}
              {!readOnly && (
                <button type="button" className="cse-remove" aria-label={`Remove session ${i + 1}`} onClick={() => onChange(sessions.filter((_, x) => x !== i))}>
                  <Svg size={15}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></Svg>
                </button>
              )}
            </div>
            <div className="cse-grid">
              <label className="cse-field"><span>Day</span>
                <select aria-label={`Session ${i + 1} day`} value={s.day} onChange={(e) => update(i, 'day', e.target.value)}>
                  {CLUB_DAYS.map((d) => <option key={d}>{d}</option>)}
                </select>
              </label>
              <label className="cse-field"><span>Location</span>
                <input aria-label={`Session ${i + 1} location`} placeholder="e.g. C7.301" value={s.location} onChange={(e) => update(i, 'location', e.target.value)} />
              </label>
              <label className="cse-field"><span>Starts</span>
                <input type="time" step="300" aria-label={`Session ${i + 1} start time`} value={s.startTime} onChange={(e) => update(i, 'startTime', e.target.value)} required />
              </label>
              <label className="cse-field"><span>Ends</span>
                <input type="time" step="300" aria-label={`Session ${i + 1} end time`} value={s.endTime} onChange={(e) => update(i, 'endTime', e.target.value)} required />
              </label>
            </div>
          </div>
        );
      })}
      {!readOnly && sessions.length < 6 && (
        <button type="button" className="cse-add" onClick={() => onChange([...sessions, { ...NEW_SESSION }])}>
          <Svg size={15}><path d="M12 5v14M5 12h14" /></Svg>Add a session
        </button>
      )}
    </fieldset>
  );
}

export const cleanSessions = (sessions = []) =>
  sessions.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location || '' }));

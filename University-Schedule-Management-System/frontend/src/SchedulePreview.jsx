import './clubs.css';
import WeeklyTimetable from './WeeklyTimetable.jsx';

const SESSION_TYPES = ['lecture', 'tutorial', 'lab'];

// The student's week with one club track added: which days off get sessions, and what clashes.
export default function SchedulePreview({ data, hideSummary = false }) {
  if (!data) return null;
  if (!data.scheduleAvailable) {
    return <p className="clubs-warning" role="status">{data.message}. We can’t show your week until your schedule is ready.</p>;
  }
  const list = (days) => days.join(', ');
  const week = data.week.map((day) => ({
    day: day.day,
    sessions: day.sessions.map((session) => ({
      ...session,
      type: session.fit === 'conflict'
        ? 'clash'
        : session.kind === 'class' ? session.type || 'lecture' : 'club',
      courseCode: session.courseCode || session.title,
      courseName: session.courseName || (session.kind === 'new-club' ? 'Club session' : ''),
      room: session.location || ''
    }))
  }));
  return (
    <div className="schedule-preview">
      {!hideSummary && <ul className="preview-summary">
        {data.hasClash
          ? data.clashes.map((c) => <li key={c} className="bad">Clash: {c}</li>)
          : <li className="good">No clash with your classes or your other clubs.</li>}
        {data.newDaysUsed.length > 0
          ? <li className="note">Adds sessions on your {data.newDaysUsed.length === 1 ? 'day off' : 'days off'}: {list(data.newDaysUsed)}.</li>
          : <li className="good">Does not use any of your days off.</li>}
        <li className="muted">Days off now: {data.daysOffBefore.length ? list(data.daysOffBefore) : 'none'}. After joining: {data.daysOffAfter.length ? list(data.daysOffAfter) : 'none'}.</li>
      </ul>}

      <div className="weekly-timetable-heading preview-timetable-heading">
        <div><h3>Your weekly schedule</h3><span>Including this club track</span></div>
        <div className="weekly-timetable-legend" aria-label="Schedule session types">
          {SESSION_TYPES.map((type) => <span key={type} data-type={type}><i aria-hidden="true"/>{type[0].toUpperCase() + type.slice(1)}</span>)}
          <span data-type="club"><i aria-hidden="true"/>Club</span>
          <span data-type="clash"><i aria-hidden="true"/>Clash</span>
        </div>
      </div>
      <WeeklyTimetable week={week} showHeading={false} showTimeHint={false} label="Your week with this club added"/>
    </div>
  );
}

import './weekly-schedule.css';
import {layoutTimetableSessions, requiredSlotHeight} from './timetableLayout.js';
import {useLayoutEffect, useRef, useState} from 'react';

const QUARTER_HOUR = 15;
const TYPES = ['lecture', 'tutorial', 'lab'];
// Study sessions booked in the Study Planner have their own type, colour and label.
const STUDY_TYPE = 'study-session';
const CLUB_TYPE = 'club';
const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab', [STUDY_TYPE]: 'Study session', [CLUB_TYPE]: 'Club session' };

const PinIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>;
const RestIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v3M12 3.5v3"/></svg>;

function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function formatClock(minutes) {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, '0')}:00`;
}

const capitalise = value => String(value || '').replace(/^./, character => character.toUpperCase());
const typeLabel = value => TYPE_LABELS[String(value || '').toLowerCase()] || capitalise(value);

export default function WeeklyTimetable({ week, showChangeRequests, onRequestChange, onSessionClick, showTimeHint = true, showHeading = true, label = 'Weekly timetable' }) {
  const timetableRef = useRef(null);
  const [slotHeight, setSlotHeight] = useState(0);
  const [focus, setFocus] = useState(null); // {type} or {course}: the other sessions fade while it is hovered
  const days = Array.isArray(week) ? week : [];
  const sessions = [];
  const untimedSessions = [];

  days.forEach((day, dayIndex) => {
    (day.sessions || []).forEach((session, sessionIndex) => {
      const start = timeToMinutes(session.startTime);
      const end = timeToMinutes(session.endTime);
      if (start === null || end === null || end <= start) {
        untimedSessions.push({day: day.day, session, key: `${day.day}-${sessionIndex}`});
      } else {
        sessions.push({day: day.day, dayIndex, session, sessionIndex, start, end});
      }
    });
  });

  const earliest = sessions.length ? Math.min(...sessions.map((item) => item.start)) : 8 * 60;
  const latest = sessions.length ? Math.max(...sessions.map((item) => item.end)) : earliest + 60;
  const timelineStart = Math.floor(earliest / 60) * 60;
  const timelineEnd = Math.max(timelineStart + 60, Math.ceil(latest / 60) * 60);
  const slotCount = Math.ceil((timelineEnd - timelineStart) / QUARTER_HOUR);
  const today = new Intl.DateTimeFormat('en-US', {weekday: 'long', timeZone: 'Africa/Cairo'}).format(new Date());
  const isOff = day => !day.sessions?.length;
  const offDays = days.filter(isOff).length;
  const placed = layoutTimetableSessions(sessions);
  const widths = days.map((day, index) => isOff(day) ? 0 : 1 + .65 * (Math.max(1, ...placed.filter(item => item.dayIndex === index).map(item => item.laneCount)) - 1));
  const columns = widths.map(width => width ? `minmax(calc(var(--weekly-day-width) * ${width}), ${width}fr)` : 'minmax(var(--weekly-off-width), .55fr)').join(' ');

  // Rows are made tall enough for the longest session text, so nothing is ever cut.
  useLayoutEffect(() => {
    const container = timetableRef.current;
    if (!container) return undefined;
    let frame = 0;
    let active = true;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (active) setSlotHeight(requiredSlotHeight(container)); });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(container);
    document.fonts?.ready.then(measure);
    return () => { active = false; cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [week]);

  if (!days.length) return <p className="muted schedule-empty">The weekly schedule is unavailable.</p>;

  return <>
    {showHeading && <div className="weekly-timetable-heading">
      <div><h3>Weekly timetable</h3>{showTimeHint && <span>Times are shown in 24-hour format.</span>}</div>
      <div className="weekly-timetable-legend" aria-label="Session types">
        {[...TYPES, ...(sessions.some(item => String(item.session.type).toLowerCase() === STUDY_TYPE) ? [STUDY_TYPE] : []), ...(sessions.some(item => String(item.session.type).toLowerCase() === CLUB_TYPE) ? [CLUB_TYPE] : [])].map(type => <span key={type} data-type={type} onPointerEnter={() => setFocus({type})} onPointerLeave={() => setFocus(null)}><i aria-hidden="true"/>{typeLabel(type)}</span>)}
      </div>
    </div>}
    <div ref={timetableRef} className="weekly-timetable-scroll" role="region" tabIndex={0} aria-label={`${label}; scroll horizontally to view all days`}>
      <div
        className="weekly-timetable-grid"
        style={{
          '--weekly-slot-count': slotCount,
          '--weekly-required-slot': `${slotHeight}px`,
          '--weekly-min-width': `calc(var(--weekly-time-width) + ${widths.reduce((total, width) => total + width, 0)} * var(--weekly-day-width) + ${offDays} * var(--weekly-off-width))`,
          gridTemplateColumns: `var(--weekly-time-width) ${columns}`
        }}
      >
        <div className="weekly-timetable-corner">Time</div>
        {days.map((day, dayIndex) => (
          <div className={`weekly-timetable-day-heading${isOff(day) ? ' is-off' : ''}${day.day === today ? ' is-today' : ''}`} key={`heading-${day.day}`}
            aria-current={day.day === today ? 'date' : undefined}
            style={{gridColumn: dayIndex + 2, gridRow: 1}}>
            <b>{day.day}</b>
            {isOff(day) && <span>Day off</span>}
          </div>
        ))}
        {Array.from({length: slotCount / 4}, (_, hourIndex) => {
          const minutes = timelineStart + hourIndex * 60;
          return <div className="weekly-timetable-time" key={`time-${minutes}`}
            style={{gridColumn: 1, gridRow: hourIndex * 4 + 2}}>
            {formatClock(minutes)}
          </div>;
        })}
        {days.map((day, dayIndex) => (
          <div className={`weekly-timetable-day-track${day.day === today ? ' is-today' : ''}`} aria-hidden="true" key={`track-${day.day}`}
            style={{gridColumn: dayIndex + 2, gridRow: `2 / span ${slotCount}`}}/>
        ))}
        {days.map((day, dayIndex) => isOff(day) && (
          <div className="weekly-timetable-day-off" aria-label={`${day.day} is a day off`} key={`off-${day.day}`}
            style={{gridColumn: dayIndex + 2, gridRow: `2 / span ${slotCount}`}}>
            <i aria-hidden="true"><RestIcon/></i><span>Day off</span>
          </div>
        ))}
        {placed.map(({day, dayIndex, session, sessionIndex, start, end, lane, laneCount}, order) => {
          const startSlot = Math.max(0, Math.floor((start - timelineStart) / QUARTER_HOUR));
          const endSlot = Math.min(slotCount, Math.ceil((end - timelineStart) / QUARTER_HOUR));
          const duration = Math.max(1, endSlot - startSlot);
          const type = String(session.type || '').toLowerCase();
          const interactive = typeof onSessionClick === 'function' && type !== STUDY_TYPE && type !== CLUB_TYPE;
          const selectSession = () => onSessionClick({...session, day});
          const dimmed = focus && !(focus.type ? focus.type === type : focus.course === session.courseCode);
          return <article
            className={`weekly-timetable-session${laneCount > 1 ? ' weekly-timetable-session-concurrent' : ''}${interactive ? ' is-interactive' : ''}${dimmed ? ' is-dim' : ''}`}
            data-type={type}
            data-slot-duration={duration}
            aria-label={`${session.courseCode || 'Course'} ${session.courseName || ''}, ${type}, ${day}, ${session.startTime} to ${session.endTime}, group ${session.groupNumber || 'not specified'}, room ${session.room || 'not specified'}`}
            title={`${session.courseCode || 'Course'} ${session.courseName || ''} · ${type} · ${day} ${session.startTime}–${session.endTime}${session.groupNumber ? ` · Group ${session.groupNumber}` : ''}${session.room ? ` · ${session.room}` : ''}`}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-haspopup={interactive ? 'dialog' : undefined}
            onClick={interactive ? selectSession : undefined}
            onKeyDown={interactive ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                selectSession();
              }
            } : undefined}
            onPointerEnter={() => setFocus({course: session.courseCode})}
            onPointerLeave={() => setFocus(null)}
            key={`${day}-${session.courseCode}-${type}-${session.groupNumber}-${sessionIndex}`}
            style={{
              '--i': order,
              gridColumn: dayIndex + 2,
              gridRow: `${startSlot + 2} / span ${duration}`,
              width: `calc(${100 / laneCount}% - 8px)`,
              marginLeft: `calc(${100 * lane / laneCount}% + 4px)`,
              justifySelf: 'start',
              boxSizing: 'border-box'
            }}
          >
            <span className="weekly-session-top">
              <span className="weekly-session-time">{session.startTime}–{session.endTime}</span>
              {session.type && <span className="weekly-session-type">{typeLabel(session.type)}</span>}
            </span>
            <b className="weekly-session-course">{session.courseCode || 'Course'}</b>
            <span className="weekly-session-name">{session.courseName}</span>
            {(session.groupNumber || session.room) && <span className="weekly-session-meta">
              {session.groupNumber ? <span>Group {session.groupNumber}</span> : null}
              {session.room ? <span className="weekly-session-room"><PinIcon/>{session.room}</span> : null}
            </span>}
            {showChangeRequests && type !== STUDY_TYPE && <button type="button" className="weekly-session-request"
              onClick={() => onRequestChange({...session, day})}>Request change</button>}
          </article>;
        })}
      </div>
    </div>
    {untimedSessions.length > 0 && <section className="weekly-untimed-sessions" aria-label="Sessions without valid times">
      <h4>Sessions with unavailable times</h4>
      {untimedSessions.map(({day, session, key}) => <p key={key}>
        <b>{day}</b> · {session.courseCode} {session.courseName} · {session.type} · Group {session.groupNumber}
      </p>)}
    </section>}
  </>;
}

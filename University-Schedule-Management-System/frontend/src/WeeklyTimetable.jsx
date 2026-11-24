import './weekly-schedule.css';
import {layoutTimetableSessions} from './timetableLayout.js';
import {useLayoutEffect, useRef, useState} from 'react';

const QUARTER_HOUR = 15;

function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function formatClock(minutes) {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, '0')}:00`;
}

export default function WeeklyTimetable({ week, showChangeRequests, onRequestChange, onSessionClick, showTimeHint = true, showHeading = true, label = 'Weekly timetable', fitEntries = false }) {
  const timetableRef = useRef(null);
  const [requiredSlotHeight, setRequiredSlotHeight] = useState(10);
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

  useLayoutEffect(() => {
    const container = timetableRef.current;
    if (!fitEntries || !container) return undefined;
    let frame = 0;
    let active = true;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!active) return;
        let minimum = 10;
        container.querySelectorAll('.weekly-timetable-session').forEach(entry => {
          const style = getComputedStyle(entry);
          const contentHeight = Array.from(entry.children).reduce((total, child) => total + child.getBoundingClientRect().height, 0);
          const gaps = Math.max(0, entry.children.length - 1) * (parseFloat(style.rowGap) || 0);
          const spacing = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth', 'marginTop', 'marginBottom']
            .reduce((total, key) => total + (parseFloat(style[key]) || 0), 0);
          minimum = Math.max(minimum, (contentHeight + gaps + spacing + 2) / Number(entry.dataset.slotDuration || 1));
        });
        const rounded = Math.ceil(minimum * 10) / 10;
        setRequiredSlotHeight(previous => previous === rounded ? previous : rounded);
      });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(container);
    window.addEventListener('resize', measure);
    document.fonts?.ready.then(measure);
    return () => { active = false; cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [fitEntries, week]);

  if (!days.length) return <p className="muted schedule-empty">The weekly schedule is unavailable.</p>;

  return <>
    {showHeading && <div className="weekly-timetable-heading">
      <div><h3>Weekly timetable</h3>{showTimeHint && <span>Times are shown in 24-hour format.</span>}</div>
      <div className="weekly-timetable-legend" aria-label="Session types">
        <span data-type="lecture">Lecture</span><span data-type="tutorial">Tutorial</span><span data-type="lab">Lab</span>
      </div>
    </div>}
    <div ref={timetableRef} className="weekly-timetable-scroll" role="region" tabIndex={0} aria-label={`${label}; scroll horizontally to view all days`}>
      <div
        className="weekly-timetable-grid"
        style={{'--weekly-day-count': days.length, '--weekly-slot-count': slotCount, '--weekly-fit-slot': `calc(${100 / slotCount}dvh - ${360 / slotCount}px)`, '--weekly-required-slot': `${requiredSlotHeight}px`}}
      >
        <div className="weekly-timetable-corner">Time</div>
        {days.map((day, dayIndex) => (
          <div className="weekly-timetable-day-heading" key={`heading-${day.day}`}
            style={{gridColumn: dayIndex + 2, gridRow: 1}}>
            <b>{day.day}</b>
            {!day.sessions?.length && <span>Day off</span>}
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
          <div className="weekly-timetable-day-track" aria-hidden="true" key={`track-${day.day}`}
            style={{gridColumn: dayIndex + 2, gridRow: `2 / span ${slotCount}`}}/>
        ))}
        {days.map((day, dayIndex) => !day.sessions?.length && (
          <div className="weekly-timetable-day-off" aria-label={`${day.day} is a day off`} key={`off-${day.day}`}
            style={{gridColumn: dayIndex + 2, gridRow: `2 / span ${slotCount}`}}>
            <span>Day off</span>
          </div>
        ))}
        {layoutTimetableSessions(sessions).map(({day, dayIndex, session, sessionIndex, start, end, lane, laneCount}) => {
          const startSlot = Math.max(0, Math.floor((start - timelineStart) / QUARTER_HOUR));
          const endSlot = Math.min(slotCount, Math.ceil((end - timelineStart) / QUARTER_HOUR));
          const duration = Math.max(1, endSlot - startSlot);
          const type = String(session.type || '').toLowerCase();
          const interactive = typeof onSessionClick === 'function';
          const selectSession = () => onSessionClick({...session, day});
          return <article
            className={`weekly-timetable-session${laneCount > 1 ? ' weekly-timetable-session-concurrent' : ''}${interactive ? ' is-interactive' : ''}`}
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
            key={`${day}-${session.courseCode}-${type}-${session.groupNumber}-${sessionIndex}`}
            style={{
              gridColumn: dayIndex + 2,
              gridRow: `${startSlot + 2} / span ${duration}`,
              width: `calc(${100 / laneCount}% - 8px)`,
              marginLeft: `calc(${100 * lane / laneCount}% + 4px)`,
              justifySelf: 'start',
              boxSizing: 'border-box'
            }}
          >
            <span className="weekly-session-time">{session.startTime}–{session.endTime}</span>
            <b className="weekly-session-course">{session.courseCode || 'Course'}</b>
            <span className="weekly-session-name">{session.courseName}</span>
            <span className="weekly-session-meta">
              {String(session.type || '').replace(/^./, (character) => character.toUpperCase())}
              {session.groupNumber ? ` · Group ${session.groupNumber}` : ''}
              {session.room ? ` · ${session.room}` : ''}
            </span>
            {showChangeRequests && <button type="button" className="weekly-session-request"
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

import {useEffect, useMemo, useState} from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import './general-schedule.css';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const normalizedCode = value => String(value || '').replace(/\s+/g, '').toUpperCase();
const show = value => value == null || value === '' ? 'Not provided' : String(value);

function scheduleWeek(sessions) {
  return DAYS.map(day => ({
    day,
    sessions: sessions.filter(session => session.day === day).map(session => ({
      ...session,
      type: session.activityType || session.type
    }))
  }));
}

export default function GeneralSchedulePage({template, base, token, onBack, onUpdate}) {
  const [availability, setAvailability] = useState({offerings: [], loading: true, error: ''});
  const root = String(base || '').replace(/\/$/, '');
  const query = useMemo(() => new URLSearchParams({
    academicYear: String(template.academicYear || ''),
    term: String(template.term || ''),
    major: String(template.major || ''),
    semester: String(template.semester || '')
  }), [template.academicYear, template.term, template.major, template.semester]);

  useEffect(() => {
    const controller = new AbortController();
    setAvailability({offerings: [], loading: true, error: ''});
    (async () => {
      try {
        const response = await fetch(`${root}/api/schedule-templates/available-offerings?${query}`, {
          headers: token ? {Authorization: `Bearer ${token}`} : {},
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not check published course offerings.');
        if (!controller.signal.aborted) setAvailability({offerings: data.offerings || [], loading: false, error: ''});
      } catch (error) {
        if (!controller.signal.aborted) setAvailability({offerings: [], loading: false, error: error.message});
      }
    })();
    return () => controller.abort();
  }, [root, token, query]);

  const sessions = Array.isArray(template.sessions) ? template.sessions : [];
  const offerings = new Map(availability.offerings.map(offering => [normalizedCode(offering.courseCode), offering]));
  const availableSessions = availability.loading || availability.error ? [] : sessions.filter(session => {
    const offering = offerings.get(normalizedCode(session.courseCode));
    return offering?.slots?.some(slot => slot.activityType === session.activityType
      && String(slot.groupNumber) === String(session.groupNumber)
      && slot.day === session.day && slot.startTime === session.startTime && slot.endTime === session.endTime);
  });
  const unavailableCount = sessions.length - availableSessions.length;
  const title = `${show(template.major)} · Semester ${show(template.semester)}`;

  return <section className="eh-page general-schedule-page" aria-labelledby="general-schedule-title">
    <header className="general-schedule-heading">
      <div className="general-schedule-title-row">
        <PageTitleBack onBack={onBack} label="Back to schedule templates" noHelp>
          <h1 id="general-schedule-title">General schedule</h1>
        </PageTitleBack>
        {onUpdate && <button type="button" className="primary-button" onClick={onUpdate}>Update</button>}
      </div>
      <p>{title}</p>
    </header>
    <div className="general-schedule-meta" aria-label="Schedule template details">
      <span><small>Academic year</small><b>{show(template.academicYear)}</b></span>
      <span><small>Term</small><b>{show(template.term)}</b></span>
      <span><small>Study group</small><b>{show(template.studyGroup)}</b></span>
      <span><small>Sessions</small><b>{availability.loading ? 'Checking…' : availability.error ? '—' : availableSessions.length}</b></span>
    </div>
    {availability.loading && <p className="general-schedule-empty" role="status">Checking published course offerings…</p>}
    {availability.error && <p className="general-schedule-empty" role="alert">{availability.error}</p>}
    {!availability.loading && !availability.error && unavailableCount > 0
      && <p className="general-schedule-unavailable-message" role="status">Some courses in this template are no longer offered. Their sessions are hidden.</p>}
    {!availability.loading && !availability.error && <WeeklyTimetable
      week={scheduleWeek(availableSessions)} showHeading={false} showTimeHint={false}
      label={`${title} general schedule`}/>}
  </section>;
}

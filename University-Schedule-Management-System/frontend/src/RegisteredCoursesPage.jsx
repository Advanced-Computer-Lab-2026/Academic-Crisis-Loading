import { useEffect, useRef, useState } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import './registered-courses.css';

async function getData(url, token, signal) {
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'We couldn’t load your registered courses.');
  return data;
}

const SLOT_LABELS = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];

function CourseScheduleDialog({ course, base, token, onClose }) {
  const dialogRef = useRef(null);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setDetails(null);
    setError('');
    getData(
      `${base.replace(/\/$/, '')}/api/registered-courses/${encodeURIComponent(course.code)}`,
      token,
      controller.signal
    ).then(data => {
      if (!controller.signal.aborted) setDetails(data);
    }).catch(requestError => {
      if (!controller.signal.aborted) setError(requestError.message);
    });
    return () => controller.abort();
  }, [base, token, course.code, retry]);

  function handleKeyDown(event) {
    if (event.key !== 'Tab') return;
    const buttons = [...dialogRef.current.querySelectorAll('button:not(:disabled)')];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog ref={dialogRef} className="registered-schedule-dialog" aria-labelledby="registered-schedule-title"
      onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={handleKeyDown}>
      <header className="registered-schedule-head">
        <div>
          <span className="registered-schedule-eyebrow">Course schedule · {course.code}</span>
          <h2 id="registered-schedule-title">{course.name}</h2>
        </div>
        <button type="button" className="registered-schedule-close" aria-label="Close course schedule" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>
      <div className="registered-schedule-body">
        {!details && !error && <div className="registered-schedule-loading" role="status"><span className="transcript-spinner" />Loading course schedule…</div>}
        {error && <div className="registered-schedule-error" role="alert"><p>{error}</p><button type="button" className="secondary-button" onClick={() => setRetry(value => value + 1)}>Try again</button></div>}
        {details && <>
          <div className="registered-schedule-meta">
            <span>{[details.term, details.academicYear].filter(Boolean).join(' · ') || 'Course schedule'}</span>
            <span>{course.creditHours} credit {course.creditHours === 1 ? 'hour' : 'hours'}</span>
          </div>
          <div className="registered-schedule-sessions">
            {SLOT_LABELS.map(([key, label]) => {
              const slot = details[key];
              return <section className={`registered-session registered-session-${key}${slot ? '' : ' is-unassigned'}`} key={key}>
                <header><span className="registered-session-marker" aria-hidden="true" /><h3>{label}</h3>{slot?.groupNumber != null && <span className="registered-session-group">Group {slot.groupNumber}</span>}</header>
                {slot ? <>
                  <p className="registered-session-day">{slot.day || 'Day not assigned'}</p>
                  <p className="registered-session-time">{slot.startTime && slot.endTime ? <><time>{slot.startTime}</time><span aria-hidden="true"> – </span><time>{slot.endTime}</time></> : 'Time not assigned'}</p>
                  <dl><div><dt>Room</dt><dd>{slot.room || 'Not assigned'}</dd></div></dl>
                </> : <p className="registered-session-empty">Not assigned</p>}
              </section>;
            })}
          </div>
        </>}
      </div>
    </dialog>
  );
}

export default function RegisteredCoursesPage({ base, token, itemId, role, onBackToDashboard }) {
  const [courses, setCourses] = useState([]);
  const [totalCreditHours, setTotalCreditHours] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setSelectedCourse(null);
    getData(`${base.replace(/\/$/, '')}/api/registered-courses`, token, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setCourses(data.courses || []);
        setTotalCreditHours(data.totalCreditHours || 0);
      })
      .catch(requestError => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [base, token]);

  const detailsView = itemId === 33;

  if (role === 'normal-student') {
    const colors = ['var(--violet-600)', 'var(--violet-400)', 'var(--violet-200)', 'var(--violet-800)', 'var(--violet-300)', 'var(--violet-500)'];
    let previous = 0;
    const slices = courses.map((course, index) => {
      const start = previous;
      previous += totalCreditHours ? Number(course.creditHours || 0) / totalCreditHours * 100 : 0;
      return `${colors[index % colors.length]} ${start}% ${previous}%`;
    });
    return <section className="registered-courses-page normal-courses-page">
      <header className="normal-courses-heading">
        <PageTitleBack onBack={onBackToDashboard}><h1>My registered courses</h1></PageTitleBack>
      </header>
      {error && <div className="notice error-notice registered-courses-error" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
      {loading ? <div className="registered-courses-loading" role="status"><span className="transcript-spinner" />Loading your courses…</div> : !error && <div className="normal-courses-layout">
        <section className="normal-courses-main" aria-labelledby="normal-courses-title">
          <div className="normal-courses-list-heading"><h2 id="normal-courses-title">Courses</h2><span>{courses.length} {courses.length === 1 ? 'course' : 'courses'}</span></div>
          {courses.length ? <div className="normal-courses-list">{courses.map(course => <article className="normal-course-card" key={course.id || course.code}>
            <div className="normal-course-code">{course.code}</div>
            <div className="normal-course-name"><h3>{course.name}</h3><span>{course.code}</span></div>
            <div className="normal-course-hours"><strong>{course.creditHours}</strong><span>{course.creditHours === 1 ? 'credit' : 'credits'}</span></div>
            <button type="button" className="secondary-button normal-course-action" aria-haspopup="dialog" aria-label={`View schedule for ${course.name}`} onClick={() => setSelectedCourse(course)}>View schedule <span aria-hidden="true">↗</span></button>
          </article>)}</div> : <p className="registered-courses-empty">You have no registered courses.</p>}
        </section>
        <aside className="normal-credit-card" aria-label="Credit load">
          <div className="normal-credit-heading"><h2>Credit load</h2><span>Total credit hours</span></div>
          <div className="normal-credit-chart" style={{ background: slices.length && totalCreditHours ? `conic-gradient(${slices.join(', ')})` : 'var(--md-primary-c)' }}><div><strong>{totalCreditHours}</strong><span>credit hours</span></div></div>
          <ul>{courses.map((course, index) => <li key={course.id || course.code}><span className="normal-credit-dot" style={{ background: colors[index % colors.length] }} /><span>{course.code}</span><b>{course.creditHours} h</b></li>)}</ul>
        </aside>
      </div>}
      {selectedCourse && <CourseScheduleDialog key={selectedCourse.code} course={selectedCourse} base={base} token={token} onClose={() => setSelectedCourse(null)} />}
    </section>;
  }

  return (
    <section className="registered-courses-page">
      <div className="feature-view-head registered-courses-heading">
        <div>
          <div className="breadcrumb">University services <span>›</span> {detailsView ? 'My registered Courses' : 'Registered courses'}</div>
          <PageTitleBack onBack={onBackToDashboard}><h1>{detailsView ? 'My registered Courses' : 'My registered courses and credit hours'}</h1></PageTitleBack>
        </div>
        {!loading && !error && <dl className="registered-course-totals" aria-label="Registration totals">
          <div><dt>Registered courses</dt><dd>{courses.length}</dd></div>
          <div><dt>Total credit hours</dt><dd>{totalCreditHours}</dd></div>
        </dl>}
      </div>
      {error && <div className="notice error-notice registered-courses-error" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
      {loading ? (
        <div className="registered-courses-loading" role="status"><span className="transcript-spinner" />Loading your courses…</div>
      ) : !error && <>
        <section className="registered-courses-card">
          {courses.length ? (
            <div className="registered-course-list">
              {courses.map(course => (
                <article className="registered-course" key={course.id || course.code}>
                  <div className="registered-course-main">
                    <span className="course-code">{course.code}</span>
                    <h2><button type="button" className="registered-course-name" aria-haspopup="dialog" onClick={() => setSelectedCourse(course)}>{course.name}</button></h2>
                  </div>
                  <span className="registered-course-credits">{course.creditHours} {course.creditHours === 1 ? 'credit' : 'credits'}</span>
                  {detailsView && <button type="button" className="secondary-button registered-course-toggle" aria-haspopup="dialog" aria-label={`View schedule for ${course.name}`} onClick={() => setSelectedCourse(course)}>View schedule <span aria-hidden="true">↗</span></button>}
                </article>
              ))}
            </div>
          ) : <p className="registered-courses-empty">You have no registered courses.</p>}
        </section>
      </>}
      {selectedCourse && <CourseScheduleDialog key={selectedCourse.code} course={selectedCourse} base={base} token={token} onClose={() => setSelectedCourse(null)} />}
    </section>
  );
}

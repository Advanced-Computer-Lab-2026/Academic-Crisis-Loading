import { useEffect, useState } from 'react';

async function getData(url, token) {
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'We couldn’t load your registered courses.');
  return data;
}

const SLOT_LABELS = [
  ['lecture', 'Lecture'],
  ['tutorial', 'Tutorial'],
  ['lab', 'Lab']
];

export default function RegisteredCoursesPage({ base, token, itemId }) {
  const [courses, setCourses] = useState([]);
  const [totalCreditHours, setTotalCreditHours] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingCourse, setLoadingCourse] = useState('');
  const [details, setDetails] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getData(`${base.replace(/\/$/, '')}/api/registered-courses`, token)
      .then(data => {
        if (!active) return;
        setCourses(data.courses || []);
        setTotalCreditHours(data.totalCreditHours || 0);
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [base, token]);

  async function loadDetails(course) {
    if (details[course.code]) {
      setDetails(current => {
        const updated = { ...current };
        delete updated[course.code];
        return updated;
      });
      return;
    }

    setLoadingCourse(course.code);
    setError('');
    try {
      const data = await getData(
        `${base.replace(/\/$/, '')}/api/registered-courses/${encodeURIComponent(course.code)}`,
        token
      );
      setDetails(current => ({ ...current, [course.code]: data }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingCourse('');
    }
  }

  const detailsView = itemId === 33;

  return (
    <section className="registered-courses-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> {detailsView ? 'Registered course schedule details' : 'Registered courses'}</div>
          <h1>{detailsView ? 'My registered course details' : 'My registered courses and credit hours'}</h1>
          <p>
            {detailsView
              ? 'View the assigned lecture, tutorial and lab times for your registered courses.'
              : 'Review your registered courses and total credit hours.'}
          </p>
        </div>
        <span className="status-chip">My courses</span>
      </div>

      {error && <div className="notice error-notice registered-courses-error" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
      {loading ? (
        <div className="registered-courses-loading" role="status"><span className="transcript-spinner" />Loading your courses…</div>
      ) : (
        <section className="registered-courses-card">
          <header className="registered-courses-summary">
            <div><span>Registered courses</span><b>{courses.length}</b></div>
            <div><span>Total credit hours</span><b>{totalCreditHours}</b></div>
          </header>
          {courses.length ? (
            <div className="registered-course-list">
              {courses.map(course => {
                const courseDetails = details[course.code];
                return (
                  <article className="registered-course" key={course.id || course.code}>
                    <div className="registered-course-main">
                      <span className="course-code">{course.code}</span>
                      <h2>{course.name}</h2>
                    </div>
                    <span className="registered-course-credits">{course.creditHours} credits</span>
                    {detailsView && (
                      <button
                        type="button"
                        className="secondary-button registered-course-toggle"
                        onClick={() => loadDetails(course)}
                        disabled={loadingCourse === course.code}
                        aria-expanded={Boolean(courseDetails)}
                      >
                        {loadingCourse === course.code
                          ? 'Loading…'
                          : courseDetails
                            ? 'Hide schedule'
                            : 'View schedule'}
                      </button>
                    )}
                    {courseDetails && (
                      <div className="registered-course-details">
                        <p>
                          {courseDetails.term && courseDetails.academicYear
                            ? `${courseDetails.term} · ${courseDetails.academicYear}`
                            : 'Schedule'}
                        </p>
                        <div className="registered-slots">
                          {SLOT_LABELS.map(([key, label]) => {
                            const slot = courseDetails[key];
                            return (
                              <div className="registered-slot" key={key}>
                                <span>{label}</span>
                                {slot ? (
                                  <b>
                                    {slot.day}, {slot.startTime}–{slot.endTime}
                                    {slot.room ? ` · ${slot.room}` : ''}
                                  </b>
                                ) : <b>Not assigned</b>}
                              </div>
                            );
                          })}
                        </div>
                        {courseDetails.message && <small>{courseDetails.message}</small>}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="registered-courses-empty">You have no registered courses.</p>
          )}
        </section>
      )}
    </section>
  );
}

import { useEffect, useState } from 'react';

const EMPTY_HISTORY = {
  completedCourses: [],
  currentCourses: [],
  remainingCourses: []
};

function courseTitle(course) {
  return course.name || course.title || 'Untitled course';
}

function courseCode(course) {
  return course.code || course.courseCode || 'Course code unavailable';
}

function courseCredits(course) {
  return course.creditHours ?? 0;
}

function CourseList({ courses, type }) {
  if (!courses.length) {
    return <div className="history-empty">No {type.toLowerCase()} courses to display.</div>;
  }

  return (
    <div className="history-course-list">
      {courses.map((course, index) => (
        <article
          className="history-course"
          key={`${course.code || course.courseCode || course.name || type}-${index}`}
        >
          <div className="history-course-main">
            <span className="history-course-code">{courseCode(course)}</span>
            <h3>{courseTitle(course)}</h3>
          </div>
          <div className="history-course-credit">
            <b>{courseCredits(course)}</b>
            <span>credits</span>
          </div>
          {type === 'Completed' && (
            <div className="history-course-grade">
              <span>Grade</span>
              <b>{course.grade || '—'}</b>
            </div>
          )}
          {type === 'Remaining' && (
            <div className="history-course-details">
              <div>
                <span>Prerequisites</span>
                <b>
                  {Array.isArray(course.prerequisites) && course.prerequisites.length
                    ? course.prerequisites.join(', ')
                    : 'None listed'}
                </b>
              </div>
              <div>
                <span>Offering season</span>
                <b>{course.offeringSeason || 'Not specified'}</b>
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function HistorySection({ title, description, courses, type }) {
  const credits = courses.reduce(
    (sum, course) => sum + (Number(course.creditHours) || 0),
    0
  );

  return (
    <section className={`history-section history-${type.toLowerCase()}`}>
      <header className="history-section-heading">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <span>
          {courses.length} {courses.length === 1 ? 'course' : 'courses'}
          <i aria-hidden="true">·</i>
          {credits} credits
        </span>
      </header>
      <CourseList courses={courses} type={type} />
    </section>
  );
}

export default function AcademicHistoryPage({ base, token, user, selfView = false }) {
  const [studentId, setStudentId] = useState('');
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  // Staff pick from the advising students stored in the database.
  useEffect(() => {
    if (selfView) return undefined;
    let cancelled = false;
    async function loadStudents() {
      setStudentsLoading(true);
      setStudentsError('');
      try {
        const response = await fetch(
          `${base.replace(/\/$/, '')}/api/students?studentType=advising`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load the advising students.');
        if (!cancelled) {
          setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));
        }
      } catch (requestError) {
        if (!cancelled) setStudentsError(requestError.message);
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    }
    loadStudents();
    return () => { cancelled = true; };
  }, [selfView, base, token]);

  async function loadHistory(reference) {
    const id = String(reference || '').trim();
    if (!id) {
      setError('Enter a student ID to view academic history.');
      return;
    }

    setLoading(true);
    setError('');
    setHistory(null);
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/users/${encodeURIComponent(id)}/academic-history`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'We couldn’t load academic history. Please try again.');
      }
      setHistory({ ...EMPTY_HISTORY, ...data.academicHistory });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!selfView) return;
    if (user?.id) {
      loadHistory(user.id);
    } else {
      setError('Your account ID is unavailable. Sign out and sign in again to load your academic history.');
    }
  }, [selfView, user?.id, base, token]);

  function submitSearch(event) {
    event.preventDefault();
    loadHistory(studentId);
  }

  const initials = (history?.student?.name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <section className="academic-history-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">
            University services <span>›</span> Academic history
          </div>
          <h1>{selfView ? 'My academic history' : 'Academic history'}</h1>
          <p>
            {selfView
              ? 'Review your completed courses, current studies and remaining degree requirements.'
              : 'Find an advising student to review their academic progress and degree requirements.'}
          </p>
        </div>
        <span className="status-chip">Academic records</span>
      </div>

      {!selfView && (
        <form className="history-search" onSubmit={submitSearch}>
          <label className="form-field">
            <span>Advising student ID</span>
            <select
              required
              value={studentId}
              onChange={(event) => setStudentId(event.target.value)}
              disabled={studentsLoading}
            >
              <option value="">{studentsLoading ? 'Loading students…' : 'Select an advising student'}</option>
              {students.map((student) => (
                <option key={student.id || student.studentId} value={student.studentId}>
                  {student.studentId} — {student.fullName}
                </option>
              ))}
            </select>
          </label>
          <button className="action-submit" disabled={loading}>
            {loading ? 'Loading history…' : 'View academic history'}
          </button>
        </form>
      )}
      {!selfView && !studentsLoading && (studentsError || !students.length) && (
        <p className="muted">{studentsError || 'No advising students were found in the database.'}</p>
      )}

      {loading && selfView && (
        <div className="history-loading" role="status">
          <span className="transcript-spinner" />
          Loading your academic history…
        </div>
      )}

      {error && (
        <div className="notice error-notice history-error" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {history && (
        <div className="history-record">
          <section className="history-profile">
            <div className="history-student">
              <span className="history-avatar">{initials}</span>
              <div>
                <span className="history-label">ADVISING STUDENT</span>
                <h2>{history.student?.name || history.student?.fullName || 'Student'}</h2>
                <p>
                  {history.student?.studentId || 'Student ID unavailable'}
                  {history.student?.email ? ` · ${history.student.email}` : ''}
                </p>
              </div>
            </div>
            <div className="history-advisor">
              <span className="history-label">ADVISOR</span>
              <b>{history.advisor?.name || history.advisor?.fullName || 'Not assigned'}</b>
              {history.advisor?.email && <small>{history.advisor.email}</small>}
            </div>
          </section>

          <section className="history-metrics" aria-label="Academic summary">
            <div>
              <span>Major</span>
              <b>{history.major || 'Not specified'}</b>
            </div>
            <div>
              <span>GPA</span>
              <b>{history.gpa ?? '—'}</b>
            </div>
            <div>
              <span>Completed hours</span>
              <b>{history.completedHours ?? 0}</b>
            </div>
            <div>
              <span>Current semester</span>
              <b>{history.currentSemester || 'Not specified'}</b>
            </div>
          </section>

          <HistorySection
            title="Completed courses"
            description="Courses completed and grades earned"
            courses={history.completedCourses}
            type="Completed"
          />
          <HistorySection
            title="Current courses"
            description="Courses in progress this semester"
            courses={history.currentCourses}
            type="Current"
          />
          <HistorySection
            title="Remaining courses"
            description="Courses still required to complete the degree"
            courses={history.remainingCourses}
            type="Remaining"
          />
        </div>
      )}
    </section>
  );
}
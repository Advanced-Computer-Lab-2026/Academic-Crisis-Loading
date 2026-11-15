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
              <b>{course.grade || 'â€”'}</b>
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

function HistorySection({ title, description, courses, type, collapsible = false }) {
  const [open, setOpen] = useState(!collapsible);
  const credits = courses.reduce(
    (sum, course) => sum + (Number(course.creditHours) || 0),
    0
  );

  return (
    <section className={`history-section history-${type.toLowerCase()}`}>
      <header className="history-section-heading">
        <div>
          <h2>{title}</h2>

        </div>
        <span>
          {courses.length} {courses.length === 1 ? 'course' : 'courses'}
          <i aria-hidden="true">Â·</i>
          {credits} credits
        </span>
        {collapsible && <button type="button" className="history-section-toggle" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`} onClick={() => setOpen(value => !value)}><svg className={open ? 'is-open' : ''} width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>}
      </header>
      {open && <CourseList courses={courses} type={type} />}
    </section>
  );
}

export default function AcademicHistoryPage({ base, token, user, selfView = false }) {
  const [studentId, setStudentId] = useState('');
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [students, setStudents] = useState([]);
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(true);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const staffView = ['advisor', 'coordinator'].includes(String(user?.role || '').replace(/_/g, '-'));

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
        throw new Error(data.message || 'We couldnâ€™t load academic history. Please try again.');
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
    if (studentId) {
      loadHistory(studentId);
      return;
    }
    const query = searchText.trim().toLocaleLowerCase();
    if (!query) {
      setError('Search for a student by name, email or ID.');
      return;
    }
    const matches = students.filter(student => [student.fullName, student.name, student.email, student.studentId]
      .some(value => String(value || '').toLocaleLowerCase().includes(query)));
    if (matches.length === 1) {
      setStudentId(matches[0].studentId);
      setSearchText(matches[0].fullName || matches[0].name || matches[0].studentId);
      loadHistory(matches[0].studentId);
    } else {
      setError(matches.length ? 'Select a student from the matching results.' : 'No matching student was found.');
    }
  }

  const searchMatches = searchOpen
    ? (searchText.trim()
      ? students.filter(student => [student.fullName, student.name, student.email, student.studentId]
        .some(value => String(value || '').toLocaleLowerCase().includes(searchText.trim().toLocaleLowerCase())))
      : students)
    : [];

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
            University services <span>â€º</span> Academic history
          </div>
          <h1>{selfView ? 'My academic history' : 'Academic history'}</h1>

        </div>
        <span className="status-chip">Academic records</span>
      </div>

      {!selfView && (
        <form className="history-search" onSubmit={submitSearch}>
          <div className="history-search-field">
            <label htmlFor="academic-history-student-search">Search students</label>
            <div className="history-search-input"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="academic-history-student-search" type="search" value={searchText} placeholder={studentsLoading ? 'Loading students…' : 'Search by student name, GUC email or ID'} disabled={studentsLoading} autoComplete="off" aria-autocomplete="list" aria-expanded={searchOpen} aria-controls="academic-history-student-options" onFocus={() => setSearchOpen(true)} onChange={event => { setSearchOpen(true); setSearchText(event.target.value); setStudentId(''); setHistory(null); setError(''); }} /><button type="button" className="history-search-dropdown-toggle" aria-label={searchOpen ? 'Hide student list' : 'Show all students'} aria-expanded={searchOpen} onClick={() => setSearchOpen(open => !open)}><svg className={searchOpen ? 'is-open' : ''} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button></div>
            {searchOpen && <div className="history-search-results" id="academic-history-student-options" role="listbox" aria-label="Students">{studentsLoading ? <div className="history-search-no-results">Loading students…</div> : searchMatches.length ? searchMatches.map(student => <button type="button" role="option" aria-selected={studentId === student.studentId} key={student.id || student.studentId} onClick={() => { setStudentId(student.studentId); setSearchText(student.fullName || student.name || student.studentId); setSearchOpen(false); setError(''); loadHistory(student.studentId); }}><b>{student.fullName || student.name || 'Student'}</b><span>{student.studentId}{student.email ? ` · ${student.email}` : ''}</span></button>) : <div className="history-search-no-results">No matching students found.</div>}</div>}
          </div>
          <button className="action-submit" disabled={loading}>
            {loading ? 'Loading historyâ€¦' : 'View academic history'}
          </button>
        </form>
      )}
      {!selfView && !studentsLoading && (studentsError || !students.length) && (
        <p className="muted">{studentsError || 'No advising students were found in the database.'}</p>
      )}

      {loading && selfView && (
        <div className="history-loading" role="status">
          <span className="transcript-spinner" />
          Loading your academic historyâ€¦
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
                  {history.student?.email ? ` Â· ${history.student.email}` : ''}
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
              <b>{history.gpa ?? 'â€”'}</b>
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
            collapsible={staffView || selfView}
          />
          <HistorySection
            title="Current courses"
            description="Courses in progress this semester"
            courses={history.currentCourses}
            type="Current"
            collapsible={staffView || selfView}
          />
          <HistorySection
            title="Remaining courses"
            description="Courses still required to complete the degree"
            courses={history.remainingCourses}
            type="Remaining"
            collapsible={staffView || selfView}
          />
        </div>
      )}
    </section>
  );
}

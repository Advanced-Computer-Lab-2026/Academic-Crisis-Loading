import { useEffect, useMemo, useRef, useState } from 'react';
import './mandatory-courses-page.css';

async function request(base, path, token, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) throw Error(data?.message || data?.error || 'We could not complete that request.');
  return data;
}

export default function MandatoryCoursesPage({ base, token }) {
  const [studentId, setStudentId] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(0);
  const searchRef = useRef(null);
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  // Staff pick from the advising students stored in the database.
  useEffect(() => {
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
  }, [base, token]);

  const [courses, setCourses] = useState([]);
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const matchingStudents = useMemo(() => {
    const query = studentQuery.trim().toLowerCase();
    if (!query) return students;
    return students.filter((item) => [item.fullName, item.name, item.studentId, item.email]
      .some((value) => String(value || '').toLowerCase().includes(query)));
  }, [studentQuery, students]);

  function chooseStudent(selected) {
    setStudentId(selected.studentId);
    setStudentQuery(`${selected.studentId} — ${selected.fullName || selected.name || 'Student'}`);
    setPickerOpen(false);
    setActiveOption(0);
    setCourses([]);
    setStudent(null);
    setSubmitted(false);
    setError('');
    loadCourses(null, selected.studentId);
  }

  async function loadCourses(event, requestedStudentId = studentId) {
    event?.preventDefault();
    if (!requestedStudentId.trim()) {
      setError('Please enter a student ID.');
      return;
    }

    setLoading(true);
    setError('');
    setCourses([]);
    setStudent(null);
    setSubmitted(true);

    try {
      const data = await request(
        base,
        `/api/academic/students/${encodeURIComponent(requestedStudentId.trim())}/mandatory-courses`,
        token
      );
      setCourses(data.mandatoryCourses || []);
      if (data.student) setStudent(data.student);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  const totalCredits = courses.reduce((sum, c) => sum + (Number(c.credits) || 0), 0);

  return (
    <section className="mandatory-courses-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Mandatory course candidates</div>
          <h1>Mandatory course candidates</h1>

        </div>
        <span className="status-chip">Academic records</span>
      </div>

      <div className="mandatory-search-card">
        <div className="mandatory-search-heading"><div><h2>Find a student</h2><p>Search by student name, ID, or university email.</p></div>{!studentsLoading && <span>{students.length} students</span>}</div>
        <form onSubmit={loadCourses} className="transcript-search-form">
          <div className="mandatory-student-picker">
            <div className="form-field">
              <label htmlFor="mandatory-student-search"><span>Search students<i className="required-mark">Required</i></span></label>
              <div className="mandatory-student-searchbox">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
                <input
                  id="mandatory-student-search"
                  ref={searchRef}
                  type="search"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={pickerOpen && !studentsLoading && (matchingStudents.length > 0 || Boolean(studentQuery.trim()))}
                  aria-controls="mandatory-student-options"
                  aria-activedescendant={pickerOpen && matchingStudents[activeOption] ? `mandatory-student-option-${activeOption}` : undefined}
                  autoComplete="off"
                  required
                  value={studentQuery}
                  disabled={studentsLoading}
                  placeholder={studentsLoading ? 'Loading advising students…' : 'Search by student name, GUC email or ID'}
                  onFocus={() => setPickerOpen(true)}
                  onChange={(event) => {
                    setStudentQuery(event.target.value);
                    setStudentId('');
                    setPickerOpen(true);
                    setActiveOption(0);
                    setCourses([]);
                    setStudent(null);
                    setSubmitted(false);
                    setError('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' && matchingStudents.length) {
                      event.preventDefault(); setPickerOpen(true); setActiveOption(index => (index + 1) % matchingStudents.length);
                    } else if (event.key === 'ArrowUp' && matchingStudents.length) {
                      event.preventDefault(); setPickerOpen(true); setActiveOption(index => (index - 1 + matchingStudents.length) % matchingStudents.length);
                    } else if (event.key === 'Escape') setPickerOpen(false);
                    else if (event.key === 'Enter' && pickerOpen && matchingStudents.length) {
                      event.preventDefault(); chooseStudent(matchingStudents[activeOption] || matchingStudents[0]);
                    }
                  }}
                  onBlur={() => window.setTimeout(() => setPickerOpen(false), 120)}
                />
                {pickerOpen && !studentsLoading && matchingStudents.length > 0 && <div className="mandatory-student-options" id="mandatory-student-options" role="listbox" aria-label="Matching advising students">
                  {matchingStudents.slice(0, 50).map((item, index) => <button
                    type="button"
                    role="option"
                    aria-selected={studentId === item.studentId || activeOption === index}
                    id={`mandatory-student-option-${index}`}
                    key={item.id || item.studentId}
                    className={`mandatory-student-option${activeOption === index ? ' is-active' : ''}`}
                    onMouseDown={event => event.preventDefault()}
                    onMouseEnter={() => setActiveOption(index)}
                    onClick={() => chooseStudent(item)}
                  ><span className="mandatory-option-avatar">{String(item.fullName || item.name || 'S').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><span><b>{item.fullName || item.name}</b><small>{item.studentId}{item.email ? ` · ${item.email}` : ''}</small></span></button>)}
                </div>}
                {pickerOpen && !studentsLoading && studentQuery.trim() && matchingStudents.length === 0 && <div className="mandatory-student-options mandatory-student-no-match" id="mandatory-student-options" role="status">No advising students match “{studentQuery.trim()}”.</div>}
              </div>
            </div>
            {studentsError && <small className="mandatory-student-load-error" role="alert">{studentsError}</small>}
          </div>
          <button className="action-submit" disabled={loading || studentsLoading || !studentId}>
            {loading ? 'Loading…' : 'View mandatory courses'}
          </button>
        </form>
      </div>

      {student && (
        <div className="student-found">
          <span className="student-avatar">
            {(student.name || student.fullName || 'S').split(/\\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()}
          </span>
          <div>
            <b>{student.name || student.fullName || 'Student'}</b>
            <small>{student.studentId || studentId} {student.email ? `· ${student.email}` : ''}</small>
          </div>
        </div>
      )}

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {loading && submitted && (
        <div className="workflow-state">
          <span className="transcript-spinner" /> Loading mandatory courses…
        </div>
      )}

      {courses.length > 0 && (
        <section className="mandatory-results">
          <div className="result-heading">
            <h3>Results</h3>
            <span>{courses.length} mandatory course{courses.length === 1 ? '' : 's'}</span>
          </div>

          <div className="mandatory-summary">
            <div>
              <span>Total mandatory candidates</span>
              <b>{courses.length}</b>
            </div>
            <div>
              <span>Total credits at risk</span>
              <b>{totalCredits}</b>
            </div>
            <div>
              <span>Failed</span>
              <b>{courses.filter((c) => c.status === 'failed').length}</b>
            </div>
            <div>
              <span>Unattended</span>
              <b>{courses.filter((c) => c.status === 'unattended').length}</b>
            </div>
          </div>

          <div className="data-table-wrap">
            <table className="data-table mandatory-table">
              <thead>
                <tr>
                  <th>Course code</th>
                  <th>Course name</th>
                  <th>Status</th>
                  <th>Credits</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((course, index) => (
                  <tr key={`${course.courseCode}-${index}`}>
                    <td>
                      <span className="course-code">{course.courseCode || '—'}</span>
                    </td>
                    <td>{course.courseName || 'Course name unavailable'}</td>
                    <td>
                      <span className={`status-pill ${course.status}`}>
                        {course.status}
                      </span>
                    </td>
                    <td>{course.credits || 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>


        </section>
      )}

      {submitted && !loading && courses.length === 0 && !error && (
        <div className="workflow-state">
          {student ? 'No mandatory course candidates found for this student.' : 'No mandatory course candidates to display.'}
        </div>
      )}

      {!submitted && (
        <div className="workflow-state">
          Enter a student ID above to view their mandatory course candidates.
        </div>
      )}
    </section>
  );
}

import { useEffect, useState } from 'react';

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

  async function loadCourses(event) {
    event.preventDefault();
    if (!studentId.trim()) {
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
        `/api/academic/students/${encodeURIComponent(studentId.trim())}/mandatory-courses`,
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
          <p>View failed and unattended courses flagged as mandatory candidates for an advising student.</p>
        </div>
        <span className="status-chip">Academic records</span>
      </div>

      <div className="mandatory-search-card">
        <div className="transcript-step">
          <span>1</span>
          <div>
            <h2>Find a student</h2>
            <p>Choose a student to view their failed and unattended mandatory course candidates.</p>
          </div>
        </div>
        <form onSubmit={loadCourses} className="transcript-search-form">
          <label className="form-field">
            <span>Student ID<i className="required-mark">Required</i></span>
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

          <p className="mandatory-note">
            These courses are flagged as mandatory candidates because the student has failed or not attended them and has not received an approved removal. Review these courses when advising the student on their academic plan.
          </p>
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
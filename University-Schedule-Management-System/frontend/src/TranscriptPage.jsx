import { useEffect, useMemo, useState } from 'react';

async function getData(url, token) {
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  const data = await response.json();
  if (!response.ok) {
    throw Error(data.message || 'We couldn’t load the transcript. Check the student ID and try again.');
  }
  return data;
}

function TranscriptDocument({ transcript, student, studentId, onPrint }) {
  const courses = useMemo(
    () => transcript?.terms?.flatMap(term =>
      (term.results || []).map(result => ({ ...result, term: term.term }))
    ) || [],
    [transcript]
  );
  const totalCredits = courses.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);
  const name = student?.name || student?.fullName || 'Student';
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  return (
    <article className="transcript-document">
      <header className="transcript-banner">
        <div>
          <div className="transcript-kicker">UNIVERSITY RECORD</div>
          <h2>Academic Transcript</h2>
          <p>Official academic results by term</p>
        </div>
        <div className="transcript-year-badge">
          <span>ACADEMIC YEAR</span>
          <b>{transcript.academicYear}</b>
        </div>
      </header>
      <section className="transcript-student">
        <div className="transcript-student-mark">{initials || '?'}</div>
        <div className="transcript-student-name">
          <span>STUDENT</span>
          <h3>{name}</h3>
        </div>
        <div className="transcript-student-id">
          <span>STUDENT ID</span>
          <b>{student?.studentId || studentId}</b>
        </div>
        <div className="transcript-student-email">
          <span>UNIVERSITY EMAIL</span>
          <b>{student?.email || '—'}</b>
        </div>
      </section>
      <section className="transcript-summary">
        <div><span>Terms recorded</span><b>{transcript.terms?.length || 0}</b></div>
        <div><span>Courses completed</span><b>{courses.length}</b></div>
        <div><span>Credits earned</span><b>{totalCredits}</b></div>
        {onPrint && (
          <button className="quiet-button transcript-print" onClick={onPrint}>
            Print or save as PDF
          </button>
        )}
      </section>
      <div className="transcript-terms">
        {(transcript.terms || []).map((term, index) => (
          <section className="transcript-term" key={`${term.term}-${index}`}>
            <header>
              <div>
                <span className="term-index">{String(index + 1).padStart(2, '0')}</span>
                <h3>{term.term}</h3>
              </div>
              <span>{term.results?.length || 0} {(term.results?.length || 0) === 1 ? 'course' : 'courses'}</span>
            </header>
            {term.results?.length ? (
              <div className="transcript-table-wrap">
                <table className="transcript-table">
                  <thead><tr><th>Course</th><th>Course title</th><th>Credits</th><th>Grade</th></tr></thead>
                  <tbody>
                    {term.results.map((result, rowIndex) => (
                      <tr key={`${result.courseCode}-${rowIndex}`}>
                        <td><span className="course-code">{result.courseCode}</span></td>
                        <td>{result.courseName}</td>
                        <td>{result.credits}</td>
                        <td><span className="grade-pill">{result.grade}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="transcript-empty-term">No course results recorded for this term.</p>}
          </section>
        ))}
      </div>
      <footer className="transcript-footer">
        <span>Academic records</span>
        <span>{transcript.academicYear} · {student?.studentId || studentId}</span>
      </footer>
    </article>
  );
}

export default function TranscriptPage({ base, token, user, selfView = false }) {
  const isStaff = ['advisor', 'coordinator'].includes(String(user?.role || '').replace(/_/g, '-'));
  const [mode, setMode] = useState('single');
  const [studentId, setStudentId] = useState('');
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

  const [student, setStudent] = useState(null);
  const [years, setYears] = useState([]);
  const [year, setYear] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [bulkYears, setBulkYears] = useState([]);
  const [bulkYear, setBulkYear] = useState('');
  const [bulkTranscripts, setBulkTranscripts] = useState([]);
  const [bulkLoaded, setBulkLoaded] = useState(false);
  const [loadingYears, setLoadingYears] = useState(false);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [loadingBulkYears, setLoadingBulkYears] = useState(false);
  const [loadingBulk, setLoadingBulk] = useState(false);
  const [downloadingBulk, setDownloadingBulk] = useState(false);
  const [error, setError] = useState('');
  const root = base.replace(/\/$/, '');

  async function loadYears(id) {
    setLoadingYears(true);
    setError('');
    setStudent(null);
    setYears([]);
    setYear('');
    setTranscript(null);
    setStudentId(id);
    try {
      const data = await getData(
        `${root}/api/transcripts/years?studentId=${encodeURIComponent(id.trim())}`,
        token
      );
      setStudent(data.student);
      const availableYears = data.academicYears || [];
      setYears(availableYears);
      const latest = availableYears[0] || '';
      setYear(selfView ? '' : latest);
      if (!latest) {
        setError('No transcript years are available for this student.');
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingYears(false);
      setLoadingTranscript(false);
    }
  }

  async function viewTranscript(event) {
    event.preventDefault();
    if (!studentId.trim() || !year) return;
    setLoadingTranscript(true);
    setError('');
    setTranscript(null);
    try {
      const data = await getData(
        `${root}/api/transcripts?studentId=${encodeURIComponent(studentId.trim())}&academicYear=${encodeURIComponent(year)}`,
        token
      );
      setTranscript(data.transcript || data);
      setStudent(data.transcript?.student || student);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingTranscript(false);
    }
  }

  async function loadAllTranscripts(event) {
    event.preventDefault();
    if (!bulkYear) return;
    setLoadingBulk(true);
    setBulkTranscripts([]);
    setBulkLoaded(false);
    setError('');
    try {
      const data = await getData(
        `${root}/api/transcripts/all?academicYear=${encodeURIComponent(bulkYear)}`,
        token
      );
      setBulkTranscripts(data.transcripts || []);
      setBulkLoaded(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingBulk(false);
    }
  }

  async function downloadAllTranscripts() {
    if (!bulkYear) return;
    setDownloadingBulk(true);
    setError('');
    try {
      const response = await fetch(
        `${root}/api/transcripts/all/pdf?academicYear=${encodeURIComponent(bulkYear)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!response.ok) {
        const data = await response.json();
        throw Error(data.message || 'We couldn’t create the combined transcript PDF.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `transcripts-${bulkYear}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDownloadingBulk(false);
    }
  }

  useEffect(() => {
    const ref = user?.studentId || user?.id;
    if (selfView && ref) loadYears(ref);
    else if (selfView) {
      setError('Your account ID is not available. Sign out and sign in again to load your transcript.');
    }
  }, [selfView, user?.studentId, user?.id, root, token]);

  useEffect(() => {
    if (!isStaff) return;
    let active = true;
    setLoadingBulkYears(true);
    getData(`${root}/api/transcripts/all/years`, token)
      .then(data => {
        if (!active) return;
        const availableYears = data.academicYears || [];
        setBulkYears(availableYears);
        setBulkYear(availableYears[0] || '');
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingBulkYears(false);
      });
    return () => { active = false; };
  }, [isStaff, root, token]);

  const transcriptName = student?.name || student?.fullName || 'Student';

  return (
    <section className="transcript-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Academic records</div>
          <h1>{selfView ? 'My academic transcript' : 'Academic transcript'}</h1>
          <p>
            {selfView
              ? 'View your official course results by academic year.'
              : 'View an individual student transcript or all available transcripts for an academic year.'}
          </p>
        </div>
        <span className="status-chip">Academic records</span>
      </div>

      {isStaff && (
        <nav className="transcript-mode-tabs" aria-label="Transcript view">
          <button
            type="button"
            className={mode === 'single' ? 'active' : ''}
            aria-pressed={mode === 'single'}
            onClick={() => { setMode('single'); setError(''); }}
          >
            One student
          </button>
          <button
            type="button"
            className={mode === 'all' ? 'active' : ''}
            aria-pressed={mode === 'all'}
            onClick={() => { setMode('all'); setError(''); }}
          >
            All students by year
          </button>
        </nav>
      )}

      {(!isStaff || mode === 'single') && (
        <section className="transcript-search-card">
          {!selfView && (
            <>
              <div className="transcript-step">
                <span>1</span>
                <div><h2>Find a student</h2><p>Choose the student from the list.</p></div>
              </div>
              <form onSubmit={event => { event.preventDefault(); loadYears(studentId.trim()); }} className="transcript-search-form">
                <label className="form-field">
                  <span>University student ID<i className="required-mark">Required</i></span>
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
                <button className="action-submit" disabled={loadingYears}>
                  {loadingYears ? 'Searching…' : 'Find transcripts'}
                </button>
              </form>
            </>
          )}
          {selfView && (
            <div className="self-transcript-status">
              {loadingYears ? <><span className="transcript-spinner" />Loading your academic record…</> : student ? (
                <div className="student-found">
                  <span className="student-avatar">{transcriptName.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
                  <div><b>{transcriptName}</b><small>{student.studentId || ''} {student.email ? `· ${student.email}` : ''}</small></div>
                  <span className="found-check">✓</span>
                </div>
              ) : null}
            </div>
          )}
          {!selfView && student && (
            <div className="student-found">
              <span className="student-avatar">{transcriptName.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
              <div><b>{transcriptName}</b><small>{student.studentId || studentId} {student.email ? `· ${student.email}` : ''}</small></div>
              <span className="found-check">✓</span>
            </div>
          )}
          {years.length > 0 && (
            <form onSubmit={viewTranscript} className="transcript-year-form">
              <label className="form-field">
                <span>Academic year<i className="required-mark">Required</i></span>
                <select
                  required
                  value={year}
                  onChange={event => {
                    setYear(event.target.value);
                    setTranscript(null);
                    setError('');
                  }}
                >
                  {selfView && <option value="">Choose an academic year</option>}
                  {years.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <button className="action-submit" disabled={loadingTranscript}>
                {loadingTranscript ? 'Loading transcript…' : 'View transcript'}
              </button>
            </form>
          )}
          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
        </section>
      )}

      {isStaff && mode === 'all' && (
        <section className="transcript-search-card">
          <div className="transcript-step">
            <span>1</span>
            <div><h2>Choose an academic year</h2><p>View every available student transcript from the selected year.</p></div>
          </div>
          <form onSubmit={loadAllTranscripts} className="transcript-year-form transcript-bulk-form">
            <label className="form-field">
              <span>Academic year<i className="required-mark">Required</i></span>
              <select
                required
                value={bulkYear}
                onChange={event => {
                  setBulkYear(event.target.value);
                  setBulkTranscripts([]);
                  setBulkLoaded(false);
                }}
                disabled={loadingBulkYears || !bulkYears.length}
              >
                {bulkYears.length
                  ? bulkYears.map(value => <option key={value} value={value}>{value}</option>)
                  : <option value="">{loadingBulkYears ? 'Loading academic years…' : 'No transcript years available'}</option>}
              </select>
            </label>
            <button className="action-submit" disabled={loadingBulkYears || loadingBulk || !bulkYear}>
              {loadingBulk ? 'Loading transcripts…' : 'View all transcripts'}
            </button>
          </form>
          {bulkTranscripts.length > 0 && (
            <div className="transcript-bulk-actions">
              <span>{bulkTranscripts.length} student {bulkTranscripts.length === 1 ? 'transcript' : 'transcripts'} for {bulkYear}</span>
              <button className="action-submit" onClick={downloadAllTranscripts} disabled={downloadingBulk}>
                {downloadingBulk ? 'Preparing PDF…' : 'Download all as PDF'}
              </button>
            </div>
          )}
          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
        </section>
      )}

      {transcript && mode === 'single' && (
        <TranscriptDocument
          transcript={transcript}
          student={student}
          studentId={studentId}
          onPrint={() => window.print()}
        />
      )}
      {isStaff && mode === 'all' && bulkTranscripts.length > 0 && (
        <div className="transcript-bulk-results">
          {bulkTranscripts.map((item, index) => (
            <TranscriptDocument
              key={`${item.student?.id || item.student?.studentId || index}-${item.academicYear}`}
              transcript={item}
              student={item.student}
            />
          ))}
        </div>
      )}
      {isStaff && mode === 'all' && !loadingBulk && bulkYear && bulkTranscripts.length === 0 && !error && (
        <div className="transcript-bulk-empty">
          {bulkLoaded
            ? `No transcripts are available for ${bulkYear}.`
            : 'Choose a year and select “View all transcripts” to see its student records.'}
        </div>
      )}
    </section>
  );
}
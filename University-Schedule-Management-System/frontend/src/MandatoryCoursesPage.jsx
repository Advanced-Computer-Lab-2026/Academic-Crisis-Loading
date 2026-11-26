import { Directory, DetailHead, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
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

export function MandatoryCourseResults({ courses, loading, error }) {
  const totalCredits = courses.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);
  return <>
    {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
    {loading && <Loading label="Loading mandatory courses…"><div className="workflow-state"><span className="transcript-spinner" /> Loading mandatory courses…</div></Loading>}
    {!loading && !error && courses.length === 0 && <div className="workflow-state">No mandatory course candidates found for this student.</div>}
    {courses.length > 0 && (
      <section className="mandatory-results">
        <div className="mandatory-summary">
          <div><span>Total mandatory candidates</span><b>{courses.length}</b></div>
          <div><span>Total credits at risk</span><b>{totalCredits}</b></div>
          <div><span>Failed</span><b>{courses.filter(course => course.status === 'failed').length}</b></div>
          <div><span>Unattended</span><b>{courses.filter(course => course.status === 'unattended').length}</b></div>
        </div>
        <div className="data-table-wrap">
          <table className="data-table mandatory-table">
            <thead><tr><th>Course code</th><th>Course name</th><th>Status</th><th>Credits</th></tr></thead>
            <tbody>
              {courses.map((course, index) => (
                <tr key={`${course.courseCode}-${index}`}>
                  <td><span className="course-code">{course.courseCode || '—'}</span></td>
                  <td>{course.courseName || 'Course name unavailable'}</td>
                  <td><span className={`status-pill ${course.status}`}>{course.status}</span></td>
                  <td>{course.credits || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )}
  </>;
}

export function MandatoryCourseCandidates({ base, token, studentCode }) {
  const [result, setResult] = useState({ courses: [], loading: true, error: '' });
  useEffect(() => {
    const code = String(studentCode || '').trim();
    if (!code) {
      setResult({ courses: [], loading: false, error: 'Student ID is unavailable; mandatory course candidates could not be loaded.' });
      return undefined;
    }

    const controller = new AbortController();
    setResult({ courses: [], loading: true, error: '' });
    request(base, `/api/academic/students/${encodeURIComponent(code)}/mandatory-courses`, token, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult({ courses: data.mandatoryCourses || [], loading: false, error: '' }); })
      .catch(failure => { if (!controller.signal.aborted) setResult({ courses: [], loading: false, error: failure.message }); });
    return () => controller.abort();
  }, [base, token, studentCode]);

  return <div aria-busy={result.loading}><MandatoryCourseResults {...result}/></div>;
}

export default function MandatoryCoursesPage({ base, token, studentCode = '' }) {
  const enhanced = useEnhanced();
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsError, setStudentsError] = useState('');
  const [query, setQuery] = useState(studentCode || '');
  const [selected, setSelected] = useState(null);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  // Staff pick from the advising students stored in the database.
  useEffect(() => {
    let cancelled = false;
    request(base, '/api/students?studentType=advising', token)
      .then((data) => { if (!cancelled) setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive')); })
      .catch((e) => { if (!cancelled) setStudentsError(e.message); })
      .finally(() => { if (!cancelled) setStudentsLoading(false); });
    return () => { cancelled = true; };
  }, [base, token]);

  // A student chosen in the hub fills the search box and opens straight away.
  useEffect(() => { setQuery(studentCode || ''); if (!studentCode) closePanel(); }, [studentCode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!studentCode || studentsLoading) return;
    const match = students.find((s) => s.studentId === studentCode);
    if (match && selected?.studentId !== studentCode) openStudent(match);
  }, [studentCode, students, studentsLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = (s) => s.fullName || s.name || s.email || s.studentId || 'Student';
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => !q || [s.fullName, s.name, s.studentId, s.email].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => name(a).localeCompare(name(b)));
  }, [query, students]);

  async function openStudent(s) {
    const n = ++latest.current;
    setSelected(s);
    setCourses([]);
    setError('');
    setLoading(true);
    try {
      const data = await request(base, `/api/academic/students/${encodeURIComponent(s.studentId)}/mandatory-courses`, token);
      if (n === latest.current) setCourses(data.mandatoryCourses || []);
    } catch (e) {
      if (n === latest.current) setError(e.message);
    } finally {
      if (n === latest.current) setLoading(false);
    }
  }

  const hoverTimer = useRef(0);
  const leaveTimer = useRef(0);
  useEffect(() => () => { clearTimeout(hoverTimer.current); clearTimeout(leaveTimer.current); }, []);
  function closePanel() { latest.current++; setSelected(null); setCourses([]); setError(''); setLoading(false); }
  // The card opens when the mouse is over a row and closes when the mouse leaves the results and the card.
  function peek(s) {
    clearTimeout(leaveTimer.current);
    clearTimeout(hoverTimer.current);
    if (s.studentId !== selected?.studentId) hoverTimer.current = setTimeout(() => openStudent(s), 120);
  }
  const layoutHover = {
    onMouseEnter: () => clearTimeout(leaveTimer.current),
    onMouseLeave: () => { clearTimeout(hoverTimer.current); leaveTimer.current = setTimeout(closePanel, 250); }
  };

  const details = <MandatoryCourseResults courses={courses} loading={loading} error={error}/>;

  if (enhanced) return (
    <section className="mandatory-courses-page eh-page">
      <PageHead title="Mandatory course candidates"/>
      <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID"/>
      <Directory label="Students" head={`${visible.length} ${visible.length === 1 ? 'student' : 'students'}`} loading={studentsLoading} loadingLabel="Loading students…" error={studentsError}
        empty={students.length ? 'No students match your search.' : 'No advising students were found.'} columns={['Student', 'Student ID', 'GUC email']} template="minmax(240px, 1.3fr) minmax(120px, .7fr) minmax(220px, 1.3fr)"
        rows={visible.map(s => ({ id: s.studentId, student: s, name: name(s), sub: s.studentId, cells: [s.studentId, s.email || '—'], label: `View mandatory courses of ${name(s)}` }))}
        selectedId={selected?.studentId} onSelect={row => openStudent(row.student)} onDeselect={closePanel} detailLabel="Mandatory courses"
        detail={selected && <>
          <DetailHead name={name(selected)} kicker="MANDATORY COURSES" sub={`${selected.studentId} · ${selected.email || '—'}`} onClose={closePanel}/>
          <div className="admin-directory-content" aria-busy={loading}>{details}</div>
        </>}/>
    </section>
  );

  return (
    <section className="mandatory-courses-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Mandatory course candidates</div>
          <h1>Mandatory course candidates</h1>
        </div>
        <span className="status-chip">Academic records</span>
      </div>

      <div className="ssl-search gp-form sb-host">
        <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID" />
      </div>

      <div className={`ssl-layout${selected ? ' has-panel' : ''}`} {...layoutHover}>
        <div className="ssl-results">
          {studentsError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}
          <div className="gp-summary">
            <b>Results</b>
            <span role="status">{studentsLoading ? 'Loading students…' : `${visible.length} ${visible.length === 1 ? 'student' : 'students'} · hover a row to open it`}</span>
          </div>
          {!studentsLoading && visible.length === 0 ? (
            <div className="gp-empty">{students.length ? 'No students match your search.' : 'No advising students were found.'}</div>
          ) : (
            <div className="data-table-wrap ssl-scroll">
              <table className="data-table gp-table">
                <thead><tr><th>Student</th><th className="ssl-extra">GUC email</th></tr></thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id || s.studentId} className="ssl-tr" aria-selected={selected?.studentId === s.studentId}
                      onMouseEnter={() => peek(s)} onFocus={() => peek(s)} onClick={() => { clearTimeout(hoverTimer.current); if (selected?.studentId === s.studentId) closePanel(); else openStudent(s); }}>
                      <td><button type="button" className="ssl-name" aria-label={`View mandatory courses of ${name(s)}`}>{name(s)}</button><small>{s.studentId}</small></td>
                      <td className="ssl-extra">{s.email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selected && (
          <aside className="ssl-panel" aria-label={`Mandatory courses of ${name(selected)}`} onKeyDown={(e) => { if (e.key === 'Escape') closePanel(); }}>
            <div className="ssl-panel-head">
              <div><h2>{name(selected)}</h2><p>{selected.studentId} · {selected.email || '—'}</p></div>
              <button type="button" className="ssl-close" onClick={closePanel} aria-label="Close details" title="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>
            {details}
          </aside>
        )}
      </div>
    </section>
  );
}
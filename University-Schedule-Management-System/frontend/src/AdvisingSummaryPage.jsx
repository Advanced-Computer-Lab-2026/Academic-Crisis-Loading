import { useEffect, useRef, useState } from 'react';

export default function AdvisingSummaryPage({ base, token }) {
  const API = `${String(base || '').replace(/\/$/, '')}/api/advising-summary`;
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  async function load(text = search) {
    const currentRequest = ++requestId.current;
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (text.trim()) params.set('search', text.trim());
      const response = await fetch(`${API}?${params}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const type = response.headers.get('content-type') || '';
      if (!type.includes('application/json')) throw new Error('The server returned a non-JSON response. Check the API route and backend connection.');
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Request failed');
      if (currentRequest === requestId.current) {
        setStudents(data.students || []);
        setSelected(null);
      }
    } catch (err) {
      if (currentRequest === requestId.current) setError(err.message);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => load(search), search ? 250 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, API, token]);

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Advising summary</div>
          <h1>Advising summary</h1>

        </div>
        <span className="status-chip">Available</span>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div><b>We couldn’t load the summary</b><p>{error}</p></div>
        </div>
      )}

      <form className="action-card advising-summary-search" onSubmit={event => { event.preventDefault(); load(search); }}>
        <label className="form-field">
          <span>Search</span>
          <input type="search" placeholder="Student ID, full name or GUC email" value={search}
            onChange={event => { setSearch(event.target.value); setSelected(null); }} />
        </label>
        <button type="submit" className="action-submit" disabled={loading}>Search</button>
      </form>

      <article className="action-card" style={{ marginTop: 18 }}>
        <div className="result-heading">
          <h3>Advising students</h3>
          <span>{students.length} {students.length === 1 ? 'student' : 'students'}</span>
        </div>

        {loading && !students.length && <div className="workflow-state">Loading…</div>}
        {!loading && !students.length && !error && (
          <div className="empty-feature"><div className="empty-icon">i</div>
            <div><b>No advising students found</b><p>Try a different search.</p></div></div>
        )}

        {students.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th><th>Student ID</th><th>Advising reason</th><th>Details</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.fullName}</b></td>
                    <td>{s.studentId}</td>
                    <td>{s.advisingReason || '—'}</td>
                    <td>
                      <button type="button" className="quiet-button" onClick={() => setSelected(s)}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      {selected && (
        <div className="advising-summary-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="advising-summary-modal" role="dialog" aria-modal="true" aria-labelledby="advising-summary-modal-title">
            <header className="transcript-view-modal-header">
              <div><span>ADVISING STUDENT</span><h2 id="advising-summary-modal-title">{selected.fullName}</h2></div>
              <button type="button" className="transcript-modal-x" aria-label="Close" onClick={() => setSelected(null)}>×</button>
            </header>
            <div className="advising-summary-modal-content">
              <div className="action-card-head">
                <span className="advising-summary-advisor-label">Advisor</span>
                <strong className="advising-summary-advisor-name">{selected.assignedAdvisor?.fullName || 'No assigned advisor'}</strong>
              </div>

          <div className="data-cards">
            <div className="data-card">
              <h3>Advising reason</h3>
              <div className="data-pair"><span>Reason</span><b>{selected.advisingReason || '—'}</b></div>
              <div className="data-pair"><span>GPA</span><b>{selected.gpa ?? '—'}</b></div>
              <div className="data-pair"><span>Academic standing</span><b>{selected.academicStanding || '—'}</b></div>
            </div>

            <div className="data-card advising-summary-allowance-card">
              <h3>Credit-hour allowance</h3>
              <div className="data-pair"><span>Allowed credit hours</span><b>{selected.allowance.creditHourAllowance ?? 'Not available'}{selected.allowance.creditHourAllowance != null ? ' hours' : ''}</b></div>
              <div className="data-pair"><span>Can receive extra hours</span><b className={selected.allowance.canReceiveExtraHours ? 'allowance-yes' : 'allowance-no'}>{selected.allowance.canReceiveExtraHours ? 'Yes' : 'No'}</b></div>
            </div>

            <div className="data-card">
              <h3>Schedule status</h3>
              <div className="data-pair"><span>Status</span><b>{selected.scheduleStatus}</b></div>
              <div className="data-pair"><span>Blocking step</span><b>{selected.blockingStep || 'None'}</b></div>
              <div className="data-pair"><span>Last update</span><b>{selected.lastUpdate ? new Date(selected.lastUpdate).toLocaleString() : '—'}</b></div>
            </div>
          </div>

          <div className={`result-panel bachelor-eligibility-panel ${selected.bachelorProject.eligible ? 'is-eligible' : 'is-ineligible'}`}>
            <div className="result-heading">
              <div><h3>Bachelor-project eligibility</h3><p>Semester 1–6 course progress and English requirements</p></div>
              <span className={`bachelor-status ${selected.bachelorProject.eligible ? 'is-eligible' : 'is-ineligible'}`}>
                <i aria-hidden="true">{selected.bachelorProject.eligible ? '✓' : '!'}</i>
                {selected.bachelorProject.eligible ? 'Eligible' : 'Not eligible'}
              </span>
            </div>
            {selected.bachelorProject.eligible ? (
              <div className="bachelor-summary-notice is-eligible"><b>Requirements met</b><span>English requirements are complete and no more than two semester 1–6 courses are failed or outstanding.</span></div>
            ) : (
              <div className="bachelor-summary-notice is-ineligible"><b>Requirements still to meet</b><ul>
                {selected.bachelorProject.reasons.map((r) => <li key={r}>{r}</li>)}
              </ul></div>
            )}
            <div className="bachelor-course-grid">
              {[
                { key: 'failedCourses', title: 'Failed courses', detail: 'Semesters 1–6', empty: 'No failed courses in semesters 1–6.' },
                { key: 'unattendedCourses', title: 'Not yet taken', detail: 'Semesters 1–6', empty: 'No outstanding courses in semesters 1–6.' },
                { key: 'missingEnglish', title: 'English courses missing', detail: 'Including RPW', empty: 'All required English courses are complete.' }
              ].map(({ key, title, detail, empty }) => {
                const courses = selected.bachelorProject[key] || [];
                return <section className="bachelor-course-card" key={key}>
                  <header><div><h4>{title}</h4><span>{detail}</span></div><b>{courses.length}</b></header>
                  {courses.length ? <ul>{courses.map((course, index) => <li key={`${course.code}-${index}`}>
                    <strong>{course.code}</strong><span>{course.name || 'Course title unavailable'}</span>
                  </li>)}</ul> : <p className="bachelor-course-empty">{empty}</p>}
                </section>;
              })}
            </div>
          </div>
            </div>
            <footer className="transcript-view-modal-footer">
              <button type="button" className="quiet-button" onClick={() => setSelected(null)}>Close</button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}

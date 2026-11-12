import { Fragment, useEffect, useRef, useState } from 'react';

const courseList = (list) => (list.length ? list.map((c) => `${c.code}${c.name ? ` – ${c.name}` : ''}`).join(', ') : 'None');

export default function AdvisingSummaryPage({ base, token }) {
  const API = `${String(base || '').replace(/\/$/, '')}/api/advising-summary`;
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function load(text = search) {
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
      setStudents(data.students || []);
      setSelectedId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // search as you type (no Search / Clear buttons), like the student directory
  const first = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => load(search), first.current ? 0 : 300);
    first.current = false;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Advising summary</div>
          <h1>Advising summary</h1>
          <p>Advising reason, credit-hour allowance, schedule status and bachelor-project eligibility for each advising student.</p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div><b>We couldn’t load the summary</b><p>{error}</p></div>
        </div>
      )}

      <section className="student-picker" style={{ marginTop: 20 }}>
        <label className="student-search" style={{ margin: 0 }}>
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search advising students" placeholder="Search by student ID, full name or GUC email"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </section>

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
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>Student</th><th>Advising reason</th><th>Credit-hour allowance</th>
                  <th>Schedule status</th><th>Bachelor project</th><th />
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const open = String(s.id) === String(selectedId);
                  return (
                    <Fragment key={s.id}>
                      <tr className={`gp-row ${open ? 'open' : ''}`} onClick={() => setSelectedId(open ? null : s.id)}>
                        <td><b>{s.fullName}</b><small>{s.studentId}{s.email ? ` · ${s.email}` : ''}</small></td>
                        <td>{s.advisingReason || '—'}</td>
                        <td>
                          {s.allowance.creditHourAllowance ?? '—'}
                          {s.allowance.isProbation && <small> Probation</small>}
                        </td>
                        <td>{s.scheduleStatus}</td>
                        <td><span className="status-chip">{s.bachelorProject.eligible ? 'Eligible' : 'Not eligible'}</span></td>
                        <td className="gp-toggle">{open ? 'Hide ▴' : 'Review ▾'}</td>
                      </tr>
                      {open && (
                        <tr className="gp-detail">
                          <td colSpan={6}>
                            <div style={{ padding: '16px 18px' }}>
          <div className="action-card-head">
            <div className="action-symbol">i</div>
            <div>
              <h2>{s.fullName}</h2>
              <p>{s.studentId} · {s.major || '—'} · semester {s.currentSemester ?? '—'}
                {s.assignedAdvisor ? ` · Advisor: ${s.assignedAdvisor.fullName}` : ' · No assigned advisor'}</p>
            </div>
          </div>

          <div className="data-cards">
            <div className="data-card">
              <h3>Advising reason</h3>
              <div className="data-pair"><span>Reason</span><b>{s.advisingReason || '—'}</b></div>
              <div className="data-pair"><span>GPA</span><b>{s.gpa ?? '—'}</b></div>
              <div className="data-pair"><span>Academic standing</span><b>{s.academicStanding || '—'}</b></div>
            </div>

            <div className="data-card">
              <h3>Credit-hour allowance</h3>
              <div className="data-pair"><span>Allowance</span><b>{s.allowance.creditHourAllowance ?? '—'} hours</b></div>
              <div className="data-pair"><span>Standard for semester {s.allowance.semester ?? '—'}</span><b>{s.allowance.standardAllowance ?? '—'} hours</b></div>
              <div className="data-pair"><span>Can receive extra hours</span><b>{s.allowance.canReceiveExtraHours ? 'Yes' : 'No'}</b></div>
              {s.allowance.note && <p className="muted">{s.allowance.note}</p>}
            </div>

            <div className="data-card">
              <h3>Schedule status</h3>
              <div className="data-pair"><span>Status</span><b>{s.scheduleStatus}</b></div>
              <div className="data-pair"><span>Blocking step</span><b>{s.blockingStep || 'None'}</b></div>
              <div className="data-pair"><span>Last update</span><b>{s.lastUpdate ? new Date(s.lastUpdate).toLocaleString() : '—'}</b></div>
            </div>
          </div>

          <div className="result-panel">
            <div className="result-heading">
              <h3>Bachelor-project eligibility</h3>
              <span>{s.bachelorProject.eligible ? 'Eligible' : 'Not eligible'}</span>
            </div>
            {s.bachelorProject.eligible ? (
              <div className="notice success-notice"><span className="notice-icon">✓</span>
                <div><b>All English courses and all courses of semesters 1–6 are complete.</b>
                  {s.bachelorProject.failedCourses.length > 0 && (
                    <p>Failed courses from semesters 1–6 ({s.bachelorProject.failedCourses.length}, within the limit of two): {courseList(s.bachelorProject.failedCourses)}</p>
                  )}
                </div></div>
            ) : (
              <div className="notice error-notice"><span className="notice-icon">!</span>
                <div><b>Not eligible yet</b>
                  <ul className="result-list">
                    {s.bachelorProject.reasons.map((r) => <li key={r}>{r}</li>)}
                  </ul></div></div>
            )}
            <div className="data-cards">
              <div className="data-card"><h3>Failed (semesters 1–6)</h3><p>{courseList(s.bachelorProject.failedCourses)}</p></div>
              <div className="data-card"><h3>Not yet taken (semesters 1–6)</h3><p>{courseList(s.bachelorProject.unattendedCourses)}</p></div>
              <div className="data-card"><h3>English courses missing</h3><p>{courseList(s.bachelorProject.missingEnglish)}</p></div>
            </div>
          </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  );
}
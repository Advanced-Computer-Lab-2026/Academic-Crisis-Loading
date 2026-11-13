import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';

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

  useEffect(() => {
    load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = students.find((s) => String(s.id) === String(selectedId));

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

      <article className="action-card">
        <div className="field-grid">
          <label className="form-field span-2">
            <span>Search</span>
            <input type="text" placeholder="Student ID, full name or GUC email" value={search}
              onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
          <button type="button" className="action-submit" onClick={() => load()} disabled={loading}>Search</button>
          <ClearButton type="button" className="quiet-button" disabled={loading} onClear={() => { setSearch(''); load(''); }}>Clear</ClearButton>
        </div>
      </article>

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
                  <th>Student</th><th>Student ID</th><th>Advising reason</th><th>Credit-hour allowance</th>
                  <th>Schedule status</th><th>Bachelor project</th><th>Details</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} style={String(s.id) === String(selectedId) ? { background: 'rgba(0,0,0,.04)' } : undefined}>
                    <td><b>{s.fullName}</b></td>
                    <td>{s.studentId}</td>
                    <td>{s.advisingReason || '—'}</td>
                    <td>
                      {s.allowance.creditHourAllowance ?? '—'}
                      {s.allowance.isProbation && <small> Probation</small>}
                    </td>
                    <td>{s.scheduleStatus}</td>
                    <td><span className="status-chip">{s.bachelorProject.eligible ? 'Eligible' : 'Not eligible'}</span></td>
                    <td>
                      <button type="button" className="quiet-button"
                        onClick={() => setSelectedId(String(s.id) === String(selectedId) ? null : s.id)}>
                        {String(s.id) === String(selectedId) ? 'Hide' : 'View'}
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
        <article className="action-card" style={{ marginTop: 18 }}>
          <div className="action-card-head">
            <div className="action-symbol">i</div>
            <div>
              <h2>{selected.fullName}</h2>
              <p>{selected.studentId} · {selected.major || '—'} · semester {selected.currentSemester ?? '—'}
                {selected.assignedAdvisor ? ` · Advisor: ${selected.assignedAdvisor.fullName}` : ' · No assigned advisor'}</p>
            </div>
          </div>

          <div className="data-cards">
            <div className="data-card">
              <h3>Advising reason</h3>
              <div className="data-pair"><span>Reason</span><b>{selected.advisingReason || '—'}</b></div>
              <div className="data-pair"><span>GPA</span><b>{selected.gpa ?? '—'}</b></div>
              <div className="data-pair"><span>Academic standing</span><b>{selected.academicStanding || '—'}</b></div>
            </div>

            <div className="data-card">
              <h3>Credit-hour allowance</h3>
              <div className="data-pair"><span>Allowance</span><b>{selected.allowance.creditHourAllowance ?? '—'} hours</b></div>
              <div className="data-pair"><span>Standard for semester {selected.allowance.semester ?? '—'}</span><b>{selected.allowance.standardAllowance ?? '—'} hours</b></div>
              <div className="data-pair"><span>Can receive extra hours</span><b>{selected.allowance.canReceiveExtraHours ? 'Yes' : 'No'}</b></div>
              {selected.allowance.note && <p className="muted">{selected.allowance.note}</p>}
            </div>

            <div className="data-card">
              <h3>Schedule status</h3>
              <div className="data-pair"><span>Status</span><b>{selected.scheduleStatus}</b></div>
              <div className="data-pair"><span>Blocking step</span><b>{selected.blockingStep || 'None'}</b></div>
              <div className="data-pair"><span>Last update</span><b>{selected.lastUpdate ? new Date(selected.lastUpdate).toLocaleString() : '—'}</b></div>
            </div>
          </div>

          <div className="result-panel">
            <div className="result-heading">
              <h3>Bachelor-project eligibility</h3>
              <span>{selected.bachelorProject.eligible ? 'Eligible' : 'Not eligible'}</span>
            </div>
            {selected.bachelorProject.eligible ? (
              <div className="notice success-notice"><span className="notice-icon">✓</span>
                <div><b>All English courses and all courses of semesters 1–6 are complete.</b>
                  {selected.bachelorProject.failedCourses.length > 0 && (
                    <p>Failed courses from semesters 1–6 ({selected.bachelorProject.failedCourses.length}, within the limit of two): {courseList(selected.bachelorProject.failedCourses)}</p>
                  )}
                </div></div>
            ) : (
              <div className="notice error-notice"><span className="notice-icon">!</span>
                <div><b>Not eligible yet</b>
                  <ul className="result-list">
                    {selected.bachelorProject.reasons.map((r) => <li key={r}>{r}</li>)}
                  </ul></div></div>
            )}
            <div className="data-cards">
              <div className="data-card"><h3>Failed (semesters 1–6)</h3><p>{courseList(selected.bachelorProject.failedCourses)}</p></div>
              <div className="data-card"><h3>Not yet taken (semesters 1–6)</h3><p>{courseList(selected.bachelorProject.unattendedCourses)}</p></div>
              <div className="data-card"><h3>English courses missing</h3><p>{courseList(selected.bachelorProject.missingEnglish)}</p></div>
            </div>
          </div>
        </article>
      )}
    </section>
  );
}
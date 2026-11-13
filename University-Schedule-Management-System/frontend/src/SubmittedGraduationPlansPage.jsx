import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';

const EMPTY = { search: '', status: '', advisorId: '', fromDate: '', toDate: '' };
const fmtDate = (value) => (value ? new Date(value).toLocaleDateString() : '—');
const fmtDateTime = (value) => (value ? new Date(value).toLocaleString() : '—');

export default function GraduationPlansPage({ base, token, user }) {
  const API = `${String(base || '').replace(/\/$/, '')}/api/graduation-plans`;
  const isCoordinator = String(user?.role || '').replace(/_/g, '-') === 'coordinator';

  const [plans, setPlans] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [filters, setFilters] = useState(EMPTY);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function load(f = filters) {
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      Object.entries(f).forEach(([key, value]) => {
        if (value && (key !== 'advisorId' || isCoordinator)) params.set(key, value);
      });
      const response = await fetch(`${API}?${params}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const type = response.headers.get('content-type') || '';
      if (!type.includes('application/json')) throw new Error('The server returned a non-JSON response. Check the API route and backend connection.');
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Request failed');
      setPlans(data.plans || []);
      if (data.advisors) setAdvisors(data.advisors);
      setSelectedId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(EMPTY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilter = (key) => (e) => setFilters((old) => ({ ...old, [key]: e.target.value }));
  const selected = plans.find((p) => String(p.id) === String(selectedId));

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Submitted graduation plans</div>
          <h1>Submitted graduation plans</h1>
          <p>
            {isCoordinator
              ? 'Every submitted graduation plan from all advisors, with its status.'
              : 'The graduation plans you created, with their status. Your private drafts are visible only to you.'}
          </p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div><b>We couldn’t load the plans</b><p>{error}</p></div>
        </div>
      )}

      <article className="action-card">
        <div className="field-grid">
          <label className="form-field span-2"><span>Search</span>
            <input type="text" placeholder="Student ID, student name, GUC email or advisor" value={filters.search}
              onChange={setFilter('search')} onKeyDown={(e) => e.key === 'Enter' && load()} />
          </label>
          <label className="form-field"><span>Status</span>
            <select value={filters.status} onChange={setFilter('status')}>
              <option value="">All statuses</option>
              {!isCoordinator && <option value="draft">Draft (private)</option>}
              <option value="submitted">Submitted</option>
              <option value="approved">Approved</option>
            </select>
          </label>
          {isCoordinator && (
            <label className="form-field"><span>Advisor</span>
              <select value={filters.advisorId} onChange={setFilter('advisorId')}>
                <option value="">All advisors</option>
                {advisors.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.email})</option>)}
              </select>
            </label>
          )}
          <label className="form-field"><span>Submitted from</span>
            <input type="date" value={filters.fromDate} onChange={setFilter('fromDate')} />
          </label>
          <label className="form-field"><span>Submitted to</span>
            <input type="date" value={filters.toDate} onChange={setFilter('toDate')} />
          </label>
        </div>
        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
          <button type="button" className="action-submit" onClick={() => load()} disabled={loading}>Search</button>
          <ClearButton type="button" className="quiet-button" disabled={loading}
            onClear={() => { setFilters(EMPTY); load(EMPTY); }}>Clear</ClearButton>
        </div>
      </article>

      <article className="action-card" style={{ marginTop: 18 }}>
        <div className="result-heading">
          <h3>Graduation plans</h3>
          <span>{plans.length} {plans.length === 1 ? 'plan' : 'plans'}</span>
          <button type="button" className="quiet-button" onClick={() => load()} disabled={loading}>Refresh</button>
        </div>

        {loading && !plans.length && <div className="workflow-state">Loading plans…</div>}
        {!loading && !plans.length && !error && (
          <div className="empty-feature"><div className="empty-icon">i</div>
            <div><b>No graduation plans found</b><p>There are no plans matching your search and filters.</p></div></div>
        )}

        {plans.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th><th>Student ID</th>{isCoordinator && <th>Advisor</th>}
                  <th>Status</th><th>Submitted</th><th>Terms</th><th>Credit hours</th><th>Details</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id} style={String(p.id) === String(selectedId) ? { background: 'rgba(0,0,0,.04)' } : undefined}>
                    <td><b>{p.student?.fullName || 'Unknown student'}</b></td>
                    <td>{p.student?.studentId || '—'}</td>
                    {isCoordinator && <td>{p.advisor?.fullName || '—'}</td>}
                    <td><span className="status-chip">{p.statusLabel}</span></td>
                    <td>{fmtDate(p.submittedAt)}</td>
                    <td>{p.termCount}</td>
                    <td>{p.totalCreditHours}</td>
                    <td>
                      <button type="button" className="quiet-button"
                        onClick={() => setSelectedId(String(p.id) === String(selectedId) ? null : p.id)}>
                        {String(p.id) === String(selectedId) ? 'Hide' : 'View'}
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
              <h2>{selected.student?.fullName || 'Unknown student'}</h2>
              <p>
                {selected.student?.studentId || '—'} · {selected.student?.major || '—'} · semester {selected.student?.currentSemester ?? '—'}
                {selected.advisor ? ` · Advisor: ${selected.advisor.fullName}` : ''}
              </p>
            </div>
          </div>

          <div className="data-cards">
            <div className="data-card">
              <h3>Status</h3>
              <div className="data-pair"><span>Status</span><b>{selected.statusLabel}</b></div>
              <div className="data-pair"><span>Submitted</span><b>{fmtDateTime(selected.submittedAt)}</b></div>
              <div className="data-pair"><span>Last update</span><b>{fmtDateTime(selected.updatedAt)}</b></div>
              {selected.isPrivate && <p className="muted">Only you can see this plan until it is submitted.</p>}
            </div>
            <div className="data-card">
              <h3>Plan summary</h3>
              <div className="data-pair"><span>Terms</span><b>{selected.termCount}</b></div>
              <div className="data-pair"><span>Courses</span><b>{selected.courseCount}</b></div>
              <div className="data-pair"><span>Total credit hours</span><b>{selected.totalCreditHours}</b></div>
            </div>
            {(selected.decidedAt || selected.decisionNote) && (
              <div className="data-card">
                <h3>Latest decision</h3>
                <div className="data-pair"><span>Decided</span><b>{fmtDateTime(selected.decidedAt)}</b></div>
                <div className="data-pair"><span>By</span><b>{selected.decidedBy || '—'}</b></div>
                <div className="data-pair"><span>Note</span><b>{selected.decisionNote || '—'}</b></div>
              </div>
            )}
            {selected.exitExam && (
              <div className="data-card">
                <h3>Exit exam</h3>
                <div className="data-pair"><span>Course</span><b>{selected.exitExam.course.code} – {selected.exitExam.course.name}</b></div>
              </div>
            )}
          </div>

          <div className="result-panel">
            <div className="result-heading"><h3>Planned terms</h3></div>
            {selected.terms.length === 0 && <p className="muted">No terms in this plan yet.</p>}
            {selected.terms.map((t, i) => (
              <div key={`${t.academicYear}-${t.season}-${i}`} style={{ marginBottom: 14 }}>
                <div className="result-heading">
                  <h3>{t.season} {t.academicYear}</h3>
                  <span>{t.courses.length} courses · {t.totalCreditHours} hours</span>
                </div>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Code</th><th>Course</th><th>Credit hours</th></tr></thead>
                    <tbody>
                      {t.courses.map((c) => (
                        <tr key={c.code}><td>{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          {selected.decisionHistory.length > 0 && (
            <div className="result-panel">
              <div className="result-heading"><h3>Decision history</h3></div>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Decision</th><th>Note</th><th>By</th><th>Decided</th></tr></thead>
                  <tbody>
                    {selected.decisionHistory.map((h, i) => (
                      <tr key={i}>
                        <td>{h.decision === 'accepted' ? 'Approved' : h.decision === 'rejected' ? 'Returned' : h.decision}</td>
                        <td>{h.note || '—'}</td><td>{h.decidedBy || '—'}</td><td>{fmtDateTime(h.decidedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
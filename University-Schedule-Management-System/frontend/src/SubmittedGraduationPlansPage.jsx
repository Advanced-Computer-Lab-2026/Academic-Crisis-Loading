import { Directory, DetailHead, PageHead, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { Icon } from './CourseHubParts.jsx';
import './gp-flow.css';
import './submitted-graduation-plan-detail.css';

const EMPTY = { search: '', status: '', advisorId: '', fromDate: '', toDate: '' };
const fmtDate = (value) => (value ? new Date(value).toLocaleDateString() : '—');
const fmtDateTime = (value) => (value ? new Date(value).toLocaleString() : '—');

export default function GraduationPlansPage({ base, token, user }) {
  const enhanced = useEnhanced();
  const API = `${String(base || '').replace(/\/$/, '')}/api/graduation-plans`;
  const isCoordinator = String(user?.role || '').replace(/_/g, '-') === 'coordinator';

  const [plans, setPlans] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [filters, setFilters] = useState(EMPTY);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  async function load(f = filters) {
    const request = ++requestId.current;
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
      if (request !== requestId.current) return;
      setPlans(data.plans || []);
      if (data.advisors) setAdvisors(data.advisors);
      setSelectedId(null);
    } catch (err) {
      if (request === requestId.current) setError(err.message);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => load(filters), 250);
    return () => { window.clearTimeout(timer); requestId.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, API, token, isCoordinator]);

  const setFilter = (key) => (e) => setFilters((old) => ({ ...old, [key]: e.target.value }));
  const activeFilterCount = useMemo(
    () =>
      ['status', 'advisorId', 'fromDate', 'toDate'].filter((k) =>
        k === 'advisorId' ? isCoordinator && Boolean(filters[k]) : Boolean(filters[k])
      ).length,
    [filters, isCoordinator]
  );

  const selected = plans.find((p) => String(p.id) === String(selectedId));

  if (enhanced) return (
    <section className="eh eh-page gp-submitted-page">
      <PageHead title="Submitted graduation plans"/>
      <SearchBar value={filters.search} onChange={val => setFilters(old => ({ ...old, search: val }))} placeholder="Search…" ariaLabel="Search graduation plans" activeCount={activeFilterCount}>
          <label className="form-field"><span>Status</span>
            <select data-native-select value={filters.status} onChange={setFilter('status')}>
              <option value="">All statuses</option>
              {!isCoordinator && <option value="draft">Draft (private)</option>}
              <option value="submitted">Submitted</option>
              <option value="approved">Approved</option>
            </select>
          </label>
          {isCoordinator && (
            <label className="form-field"><span>Advisor</span>
              <select data-native-select value={filters.advisorId} onChange={setFilter('advisorId')}>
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
        <ClearButton className="secondary-button" disabled={!Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY)}>Clear</ClearButton>
      </SearchBar>
      <Directory label="Graduation plans" head={`${plans.length} ${plans.length === 1 ? 'plan' : 'plans'}`} loading={loading} loadingLabel="Loading plans…" error={error && `We couldn’t load the plans. ${error}`} onRetry={() => load()}
        empty="There are no plans matching your search and filters."
        columns={['Student', 'Student ID', ...(isCoordinator ? ['Advisor'] : []), 'Submitted', 'Terms', 'Credit hours', 'Status']} template={`minmax(220px, 1.4fr) minmax(120px, .8fr) ${isCoordinator ? 'minmax(150px, 1fr) ' : ''}minmax(120px, .7fr) minmax(70px, .4fr) minmax(100px, .5fr) minmax(120px, .6fr)`}
        rows={plans.map(p => ({ id: p.id, name: p.student?.fullName || 'Unknown student', sub: p.student?.studentId || '—', cells: [p.student?.studentId || '—', ...(isCoordinator ? [p.advisor?.fullName || '—'] : []), fmtDate(p.submittedAt), p.termCount, p.totalCreditHours], badge: [p.statusLabel, scheduleStatusTone(p.statusLabel)] }))}
        selectedId={selectedId} onSelect={row => setSelectedId(String(row.id) === String(selectedId) ? null : row.id)} detailLabel="Graduation plan details"
        detail={selected && <>
          <DetailHead name={selected.student?.fullName || 'Unknown student'} kicker="GRADUATION PLAN" sub={`${selected.student?.studentId || '—'} · ${selected.student?.major || '—'} · semester ${selected.student?.currentSemester ?? '—'}${selected.advisor ? ` · Advisor: ${selected.advisor.fullName}` : ''}`} onClose={() => setSelectedId(null)}/>
          <div className="admin-directory-content gp-submitted-plan-detail">
            {(() => {
              const state = String(selected.status || selected.statusLabel || '').toLowerCase();
              const returned = /reject|return/.test(state);
              const done = /approv|accept/.test(state) ? 3 : /submit/.test(state) || returned ? 2 : 1;
              const stages = ['Private draft', 'Submitted', returned ? 'Returned' : 'Approved'];
              const tone = scheduleStatusTone(selected.statusLabel);
              return <section className="gps-status">
                <div className="gps-status-top">
                  <span className={`gp-plan-status-chip ${tone}`}><i/>{selected.statusLabel}</span>
                  <dl className="gps-dates">
                    <div><dt>Submitted</dt><dd>{fmtDateTime(selected.submittedAt)}</dd></div>
                    <div><dt>Last update</dt><dd>{fmtDateTime(selected.updatedAt)}</dd></div>
                  </dl>
                </div>
                <ol className="gp-flow is-compact" aria-label={`Plan status: ${selected.statusLabel}`}>
                  {stages.map((stage, index) => {
                    const step = returned && index === 2 ? 'returned' : index < done ? 'done' : index === done ? 'current' : 'upcoming';
                    return <li className={`gp-flow-step is-${step}`} key={stage} aria-current={step === 'current' ? 'step' : undefined}>
                      <span className="gp-flow-mark" aria-hidden="true">{step === 'done' ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg> : step === 'returned' ? '↩' : index + 1}</span>
                      <b>{stage}</b>
                      <small>{step === 'done' ? 'Done' : step === 'current' ? 'Awaiting decision' : step === 'returned' ? 'Back with advisor' : 'Upcoming'}</small>
                    </li>;
                  })}
                </ol>
              </section>;
            })()}

            <dl className="gps-metrics" aria-label="Plan summary">
              <div><span className="is-violet" aria-hidden="true"><Icon name="calendar" size={18}/></span><dt>Terms</dt><dd>{selected.termCount}</dd></div>
              <div><span className="is-blue" aria-hidden="true"><Icon name="book" size={18}/></span><dt>Courses</dt><dd>{selected.courseCount}</dd></div>
              <div><span className="is-green" aria-hidden="true"><Icon name="clock" size={18}/></span><dt>Credit hours</dt><dd>{selected.totalCreditHours}</dd></div>
            </dl>

            {(selected.decidedAt || selected.decisionNote) && <section className={`gps-decision tone-${scheduleStatusTone(selected.statusLabel)}`}>
              <header><span className="gps-label">Latest decision</span><small>{fmtDateTime(selected.decidedAt)}{selected.decidedBy ? ` · ${selected.decidedBy}` : ''}</small></header>
              <p>{selected.decisionNote || 'No note was added.'}</p>
            </section>}

            {selected.exitExam && <section className="gps-exit"><span className="gps-label">Exit exam</span><p><b>{selected.exitExam.course.code}</b> {selected.exitExam.course.name}</p></section>}

            {selected.terms.length > 0 && <section className="gps-section" aria-labelledby="gps-terms-title">
              <h3 id="gps-terms-title">Planned terms <span>{selected.terms.length}</span></h3>
              <div className="gps-terms">{selected.terms.map((t, i) => <article className="gps-term" key={`${t.academicYear}-${t.season}-${i}`}>
                <header><div><b>{t.season}</b><small>{t.academicYear}</small></div><span>{t.courses.length} {t.courses.length === 1 ? 'course' : 'courses'} · {t.totalCreditHours} h</span></header>
                <ul>{t.courses.map(c => <li key={c.code}><span className="gps-code">{c.code}</span><span className="gps-name">{c.name}</span><span className="gps-hours">{c.creditHours} h</span></li>)}</ul>
              </article>)}</div>
            </section>}

            {selected.decisionHistory.length > 0 && <section className="gps-section" aria-labelledby="gps-history-title">
              <h3 id="gps-history-title">Decision history <span>{selected.decisionHistory.length}</span></h3>
              <ol className="gps-history">{selected.decisionHistory.map((h, i) => {
                const label = h.decision === 'accepted' ? 'Approved' : h.decision === 'rejected' ? 'Returned' : h.decision;
                return <li key={i} className={`tone-${scheduleStatusTone(label)}`}>
                  <div className="gps-history-head"><span className={`admin-directory-badge ${scheduleStatusTone(label)}`}>{label}</span><small>{fmtDateTime(h.decidedAt)}{h.decidedBy ? ` · ${h.decidedBy}` : ''}</small></div>
                  <p>{h.note || 'No note was added.'}</p>
                </li>;
              })}</ol>
            </section>}
          </div>
        </>}/>
    </section>
  );

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Submitted graduation plans</div>
          <h1>Submitted graduation plans</h1>
        </div>
        <span className="status-chip">Available</span>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div><b>We couldn’t load the plans</b><p>{error}</p></div>
        </div>
      )}

      <SearchBar
        value={filters.search}
        onChange={(val) => setFilters((old) => ({ ...old, search: val }))}
        placeholder="Search…"
        activeCount={activeFilterCount}
      >
        <div className="field-grid">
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
        <div className="sb-popover-footer"><ClearButton className="secondary-button" disabled={!Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY)}>Clear</ClearButton></div>
      </SearchBar>

      <article className="action-card" style={{ marginTop: 18 }}>
        <div className="result-heading">
          <h3>Graduation plans</h3>
          <span>{plans.length} {plans.length === 1 ? 'plan' : 'plans'}</span>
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

import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';

// Advisor / Coordinator / Administrator: "Student weekly schedule".
// Centered search bar with a filter popup, then a results table. Clicking a student opens that
// student's weekly schedule in a card on the right; nothing is shown there until a student is chosen.
// The card reuses ProcessedSchedulePage (embedded), so Download PDF and Print work exactly as they do there.

const css = `
.ssl-search{width:min(100%,720px);margin:22px auto 0}
.ssl-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start;margin-top:18px}
.ssl-layout.has-panel{grid-template-columns:minmax(340px,1fr) minmax(0,1.35fr)}
.ssl-layout.has-panel .ssl-extra{display:none}
.ssl-results{min-width:0}
.ssl-scroll{max-height:min(360px,50vh);overflow-y:auto}
.ssl-scroll thead th{position:sticky;top:0;z-index:1;background:var(--md-surface-c,#fff)}
.ssl-tr{cursor:pointer;transition:background .15s}
.ssl-tr:hover td{background:var(--md-surface-ch,#f1f4fa)}
.ssl-tr[aria-selected="true"] td{background:var(--md-primary-c,#eaf0ff)}
.ssl-tr:focus-visible{outline:2px solid var(--md-primary,#6785d2);outline-offset:-2px}
.ssl-name{all:unset;cursor:pointer;display:block;font-weight:600;color:inherit}
.ssl-name:focus-visible{outline:2px solid var(--md-primary,#6785d2);outline-offset:2px;border-radius:4px}
.ssl-tr td small{display:block;margin-top:2px}
.ssl-pill{display:inline-block;padding:5px 12px;border-radius:999px;font-size:.75rem;font-weight:700;background:var(--md-surface-ch,#eef0f4);color:var(--md-on-surface-v,#5d687b);white-space:nowrap}
.ssl-pill.ok{background:#d5f1e1;color:#14532d}
.ssl-pill.wait{background:#fdf0c6;color:#5b4509}
.ssl-pill.bad{background:#fde0d6;color:#7c2d12}
:root[data-theme="dark"] .ssl-pill.ok{background:#1d4a35;color:#c8f0da}
:root[data-theme="dark"] .ssl-pill.wait{background:#4d3f12;color:#f7e6a5}
:root[data-theme="dark"] .ssl-pill.bad{background:#55302a;color:#ffd9cf}
.ssl-state{padding:18px 12px;color:var(--md-on-surface-v,#5d687b);font-size:.8125rem}
.ssl-panel{position:sticky;top:12px;max-height:calc(100vh - 100px);overflow:auto;padding:18px;display:grid;gap:14px;background:var(--md-surface-c,#fff);border:1px solid var(--md-outline-v,#e2e7f0);border-radius:var(--md-radius-card,14px);animation:ssl-in .18s ease-out}
@keyframes ssl-in{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.ssl-panel{animation:none}}
.ssl-panel-head{display:flex;align-items:flex-start;gap:12px}
.ssl-panel-head h2{margin:0;font-size:1.05rem;color:var(--md-on-surface,#182336)}
.ssl-panel-head p{margin:2px 0 0;color:var(--md-on-surface-v,#5d687b);font-size:.75rem}
.ssl-close{all:unset;cursor:pointer;margin-left:auto;flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:var(--md-on-surface-v,#5d687b)}
.ssl-close:hover,.ssl-close:focus-visible{background:var(--md-surface-ch,#f1f4fa)}
.ssl-panel .schedule-page{padding:0;margin:0;min-width:0}
.ssl-panel .schedule-document{max-width:100%;overflow-x:auto}
@media(max-width:1000px){.ssl-layout.has-panel{grid-template-columns:minmax(0,1fr)}.ssl-layout.has-panel .ssl-extra{display:table-cell}.ssl-panel{position:static;max-height:none}}
@media print{.feature-view-head,.ssl-search,.ssl-results,.ssl-panel-head{display:none!important}.ssl-layout,.ssl-layout.has-panel{display:block}.ssl-panel{position:static;max-height:none;overflow:visible;border:0;padding:0;animation:none}}
`;

const EMPTY = { q: '', studentType: '', advisor: '', status: '' };
const studentName = (s) => s.fullName || s.name || s.email || s.studentId || 'Student';
const typeLabel = (v) => (v === 'advising' ? 'Advising' : v === 'normal' ? 'Normal' : '—');
const tone = (status) => (/approv|complet|process|ready|assigned|accepted/i.test(status) ? 'ok' : /reject|block|expire|withdraw/i.test(status) ? 'bad' : /pend|draft|open|progress|request|not started/i.test(status) ? 'wait' : '');

export default function StudentScheduleListPage({ base, token, user, embedded = false }) {
  const root = String(base || '').replace(/\/$/, '');
  const headers = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : {}), [token]);

  const [students, setStudents] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [filters, setFilters] = useState(EMPTY);
  const [selected, setSelected] = useState(null);
  const panelRef = useRef(null);
  const lastRow = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingList(true);
      setListError('');
      try {
        const response = await fetch(`${root}/api/students`, { headers });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(body.message || 'Could not load the students.');
        if (!cancelled) setStudents((body.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));
      } catch (err) {
        if (!cancelled) setListError(err.message);
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    })();
    return () => { cancelled = true; };
  }, [root, headers]);

  const set = (key) => (event) => setFilters((old) => ({ ...old, [key]: event.target.value }));

  const options = useMemo(() => ({
    advisors: [...new Map(students.filter((s) => s.assignedAdvisor?._id).map((s) => [s.assignedAdvisor._id, s.assignedAdvisor.fullName || s.assignedAdvisor.email || s.assignedAdvisor._id])).entries()]
      .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    statuses: [...new Set(students.map((s) => s.workflowStatus).filter(Boolean))].sort()
  }), [students]);

  const visible = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return students
      .filter((s) => (!q || `${s.studentId || ''} ${studentName(s)} ${s.email || ''} ${s.assignedAdvisor?.fullName || ''}`.toLowerCase().includes(q))
        && (!filters.studentType || s.studentType === filters.studentType)
        && (!filters.advisor || (filters.advisor === 'none' ? !s.assignedAdvisor : s.assignedAdvisor?._id === filters.advisor))
        && (!filters.status || s.workflowStatus === filters.status))
      .sort((a, b) => studentName(a).localeCompare(studentName(b)));
  }, [students, filters]);

  function openStudent(student, element) {
    lastRow.current = element || null;
    setSelected(student);
  }

  function closePanel() {
    setSelected(null);
    lastRow.current?.focus?.();
  }

  // The card opens when the mouse is over a row and closes when it leaves the results and the card.
  // It stays open while the browser's print dialog is up, so Print / Download PDF still get the schedule.
  const hoverTimer = useRef(0);
  const leaveTimer = useRef(0);
  const printing = useRef(false);
  useEffect(() => {
    const on = () => { printing.current = true; };
    const off = () => { printing.current = false; };
    window.addEventListener('beforeprint', on);
    window.addEventListener('afterprint', off);
    return () => { window.removeEventListener('beforeprint', on); window.removeEventListener('afterprint', off); clearTimeout(hoverTimer.current); clearTimeout(leaveTimer.current); };
  }, []);
  function peek(student, element) {
    clearTimeout(leaveTimer.current);
    clearTimeout(hoverTimer.current);
    if (student.studentId !== selected?.studentId) hoverTimer.current = setTimeout(() => openStudent(student, element), 120);
  }
  const layoutHover = {
    onMouseEnter: () => clearTimeout(leaveTimer.current),
    onMouseLeave: () => {
      clearTimeout(hoverTimer.current);
      leaveTimer.current = setTimeout(() => { if (!printing.current) setSelected(null); }, 250);
    }
  };

  // On narrow screens the card appears under the table, so bring it into view.
  useEffect(() => {
    if (selected && window.matchMedia?.('(max-width: 1000px)').matches) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selected]);

  const activeCount = ['studentType', 'advisor', 'status'].filter((k) => filters[k]).length;

  return (
    <section className="schedule-page">
      <style>{css}</style>
      {!embedded && <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Student weekly schedule</div>
          <h1>Student weekly schedule</h1>
        </div>
        <span className="status-chip">Schedule</span>
      </div>}

      <div className="ssl-search gp-form sb-host">
        <SearchBar value={filters.q} onChange={(value) => setFilters((old) => ({ ...old, q: value }))} ariaLabel="Search students"
          placeholder="Student ID, name, GUC email or advisor name" activeCount={activeCount}>
          <label className="form-field">
            <span>Student type</span>
            <select value={filters.studentType} onChange={set('studentType')}>
              <option value="">All</option>
              <option value="advising">Advising</option>
              <option value="normal">Normal</option>
            </select>
          </label>
          <label className="form-field">
            <span>Advisor</span>
            <select value={filters.advisor} onChange={set('advisor')}>
              <option value="">All advisors</option>
              {options.advisors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              <option value="none">No advisor</option>
            </select>
          </label>
          <label className="form-field">
            <span>Workflow status</span>
            <select value={filters.status} onChange={set('status')}>
              <option value="">All statuses</option>
              {options.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <div className="gp-actions">
            <ClearButton className="secondary-button" onClear={() => setFilters(EMPTY)}>Clear</ClearButton>
          </div>
        </SearchBar>
      </div>

      <div className={`ssl-layout${selected ? ' has-panel' : ''}`} {...layoutHover}>
        <div className="ssl-results">
          {listError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{listError}</div></div>}
          <div className="gp-summary">
            <b>Results</b>
            <span role="status">{loadingList ? 'Loading students…' : `${visible.length} ${visible.length === 1 ? 'student' : 'students'} · hover a row to open it`}</span>
          </div>

          {!loadingList && visible.length === 0 ? (
            <div className="gp-empty">{students.length ? 'No students match these filters.' : 'No students were found.'}</div>
          ) : (
            <div className="data-table-wrap ssl-scroll">
              <table className="data-table gp-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th className="ssl-extra">Type</th>
                    <th className="ssl-extra">Advisor</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id || s.studentId} className="ssl-tr" aria-selected={selected?.studentId === s.studentId}
                      onMouseEnter={(event) => peek(s, event.currentTarget.querySelector('.ssl-name'))}
                      onFocus={(event) => peek(s, event.currentTarget.querySelector('.ssl-name'))}
                      onClick={(event) => { clearTimeout(hoverTimer.current); openStudent(s, event.currentTarget.querySelector('.ssl-name')); }}>
                      <td>
                        <button type="button" className="ssl-name" aria-label={`View weekly schedule of ${studentName(s)}`}>{studentName(s)}</button>
                        <small>{s.studentId}</small>
                      </td>
                      <td className="ssl-extra">{typeLabel(s.studentType)}</td>
                      <td className="ssl-extra">
                        {s.assignedAdvisor?.fullName || '—'}
                        <small>{s.assignedAdvisor?.email || ''}</small>
                      </td>
                      <td>{s.workflowStatus ? <span className={`ssl-pill ${tone(s.workflowStatus)}`}>{s.workflowStatus}</span> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selected && (
          <aside className="ssl-panel" ref={panelRef} aria-label={`Weekly schedule of ${studentName(selected)}`}
            onKeyDown={(event) => { if (event.key === 'Escape') closePanel(); }}>
            <div className="ssl-panel-head">
              <div>
                <h2>{studentName(selected)}</h2>
                <p>{selected.studentId} · {selected.email || '—'}</p>
              </div>
              <button type="button" className="ssl-close" onClick={closePanel} aria-label="Close schedule" title="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>

            <ProcessedSchedulePage key={selected.studentId} base={base} token={token} user={user}
              mode="weekly" allowStudentSelection fixedStudent={selected.studentId} embedded />
          </aside>
        )}
      </div>
    </section>
  );
}

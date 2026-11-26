import { PageHead, useEnhanced } from './Enhanced.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import {scheduleStatusTone} from './scheduleStatus.js';

// Advisor / Coordinator / Administrator: "Student weekly schedule".
// Clicking a student replaces the results list with that student's schedule; close returns to the list.
// The schedule reuses ProcessedSchedulePage (embedded), including its Download PDF and Print actions.

const css = `
.ssl-search{width:100%;margin:4px 0 14px}
.ssl-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start;margin-top:18px}
.ssl-layout.has-panel{grid-template-columns:minmax(0,1fr)}
.ssl-layout.has-panel .ssl-results{display:none}
.ssl-results{min-width:0}
.ssl-directory{display:flex;flex-direction:column;min-width:0;border:1px solid var(--md-outline-v);border-radius:16px;background:var(--t-card);overflow:hidden}
.ssl-directory-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 8px}
.ssl-directory-head h2{margin:0;font-size:.95rem}
.ssl-directory-head select{max-width:150px;min-height:38px;padding:6px 10px;border:1px solid var(--md-outline-v);border-radius:9px;background:var(--t-card);color:var(--md-on-surface);font:inherit;font-size:.7rem}
.ssl-directory-scroll{max-height:min(65vh,640px);overflow:auto;overscroll-behavior:contain;padding:0 8px 8px}
.ssl-directory-columns,.ssl-directory-row{display:grid;grid-template-columns:minmax(250px,1.25fr) minmax(120px,.55fr) minmax(250px,1.25fr) minmax(190px,.9fr);align-items:center;min-width:820px}
.ssl-directory-columns{position:sticky;top:0;z-index:2;padding:8px 10px;color:var(--md-on-surface-v);font-size:.72rem;font-weight:700;border-bottom:1px solid var(--md-outline-v);background:var(--t-card)}
.ssl-directory-row{gap:12px;width:100%;padding:10px;border:1px solid transparent;border-radius:10px;background:transparent;text-align:left;color:var(--md-on-surface);cursor:pointer}
.ssl-directory-row:hover{background:var(--md-primary-c);border-color:var(--violet-300)}
.ssl-directory-row:focus-visible{outline:2px solid var(--md-primary);outline-offset:2px}
.ssl-directory-student,.ssl-directory-advisor{display:flex;align-items:center;gap:10px;min-width:0}
.ssl-directory-avatar{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--md-primary-c);color:var(--md-on-primary-c);font-size:.7rem;font-weight:700}
.ssl-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ssl-directory-student-copy,.ssl-directory-advisor-copy{display:grid;gap:3px;min-width:0}
.ssl-directory-student-copy b,.ssl-directory-advisor-copy b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.72rem}
.ssl-directory-student-copy small,.ssl-directory-advisor-copy small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--md-on-surface-v);font-size:.65rem}
.ssl-directory-cell{min-width:0;overflow-wrap:anywhere;color:var(--md-on-surface-v);font-size:.7rem}
.ssl-directory-status{justify-self:start;max-width:100%;white-space:normal;text-align:center}
.ssl-pill{display:inline-block;padding:5px 12px;border-radius:999px;font-size:.75rem;font-weight:700;background:var(--md-surface-ch,#eef0f4);color:var(--md-on-surface-v,#5d687b);white-space:nowrap}
.ssl-pill.violet{background:var(--status-violet-bg);color:var(--status-violet-text)}
.ssl-pill.blue{background:var(--status-blue-bg);color:var(--status-blue-text)}
.ssl-pill.green{background:var(--status-green-bg);color:var(--status-green-text)}
.ssl-pill.teal{background:var(--status-teal-bg);color:var(--status-teal-text)}
.ssl-pill.orange{background:var(--status-orange-bg);color:var(--status-orange-text)}
.ssl-pill.expired{background:var(--status-expired-bg);color:var(--status-expired-text)}
.ssl-pill.amber{background:var(--status-amber-bg);color:var(--status-amber-text)}
.ssl-pill.red{background:var(--status-red-bg);color:var(--status-red-text)}
.ssl-pill.neutral{background:var(--md-surface-ch,#eef0f4);color:var(--md-on-surface-v,#5d687b)}
.ssl-state{padding:18px 12px;color:var(--md-on-surface-v,#5d687b);font-size:.8125rem}
.ssl-panel{position:sticky;top:12px;max-height:calc(100vh - 100px);overflow:auto;padding:18px;display:grid;gap:14px;background:var(--md-surface-c,#fff);border:1px solid var(--md-outline-v,#e2e7f0);border-radius:var(--md-radius-card,14px);animation:ssl-in .18s ease-out}
@keyframes ssl-in{from{opacity:0;transform:translateX(12px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.ssl-panel{animation:none}}
.ssl-panel-head{display:flex;align-items:flex-start;gap:12px}
.ssl-panel-head h2{margin:0;font-size:1.05rem;color:var(--md-on-surface,#182336)}
.ssl-panel-head p{margin:2px 0 0;color:var(--md-on-surface-v,#5d687b);font-size:.75rem}
.ssl-close{all:unset;cursor:pointer;margin-left:auto;flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:var(--md-on-surface-v,#5d687b)}
.ssl-close:hover,.ssl-close:focus-visible{background:var(--md-surface-ch,#f1f4fa)}
.ssl-panel{position:static;max-height:none;overflow:visible;padding:0;border:0;background:none;box-shadow:none}
.ssl-panel-head{align-items:center;gap:15px;padding:16px 20px;border:1px solid var(--md-outline-v);border-radius:18px;background:var(--t-card)}
.ssl-panel-avatar{display:grid;place-items:center;flex:none;width:50px;height:50px;border-radius:16px;background:var(--violet-gradient);color:#fff;font-size:.9rem;font-weight:800}
.ssl-panel .schedule-page{padding:0;margin:0;min-width:0}
.ssl-panel .schedule-page .schedule-document{max-width:100%;margin-top:0}
@media(max-width:1000px){.ssl-layout.has-panel{grid-template-columns:minmax(0,1fr)}.ssl-panel{position:static;max-height:none}}
@media print{.feature-view-head,.ssl-search,.ssl-results,.ssl-panel-head{display:none!important}.ssl-layout,.ssl-layout.has-panel{display:block}.ssl-panel{position:static;max-height:none;overflow:visible;border:0;padding:0;animation:none}}
`;

const EMPTY = { q: '', studentType: '', advisor: '', status: '' };
const studentName = (s) => s.fullName || s.name || s.email || s.studentId || 'Student';
const typeLabel = (v) => (v === 'advising' ? 'Advising' : v === 'normal' ? 'Normal' : '—');
const studentInitials = s => studentName(s).trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

export default function StudentScheduleListPage({ base, token, user, embedded = false, initialStudentId = null }) {
  const enhanced = useEnhanced();
  const root = String(base || '').replace(/\/$/, '');
  const headers = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : {}), [token]);

  const [students, setStudents] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');
  const [filters, setFilters] = useState(EMPTY);
  const [selected, setSelected] = useState(null);
  const [sort, setSort] = useState('name');
  const panelRef = useRef(null);
  const opened = useRef(false); // the student asked for by another page is opened once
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

  // Opened from another page (the advisor's schedule builder) for one student: show that student's schedule.
  useEffect(() => {
    if (!initialStudentId || opened.current || !students.length) return;
    const match = students.find((s) => String(s.studentId) === String(initialStudentId) || String(s.id) === String(initialStudentId));
    if (match) { opened.current = true; setSelected(match); }
  }, [initialStudentId, students]);

  const set = (key) => (event) => setFilters((old) => ({ ...old, [key]: event.target.value }));

  const options = useMemo(() => ({
    advisors: [...new Map(students.filter(s => s.assignedAdvisor?._id).map(s => [s.assignedAdvisor._id, s.assignedAdvisor.fullName || s.assignedAdvisor.email || s.assignedAdvisor._id])).entries()]
      .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    statuses: [...new Set(students.map(s => s.workflowStatus).filter(Boolean))].sort()
  }), [students]);

  const filterFields = [['studentType', 'Student type'], ['advisor', 'Advisor'], ['status', 'Workflow status']];

  const visible = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return students
      .filter((s) => (!q || `${s.studentId || ''} ${studentName(s)} ${s.email || ''} ${s.assignedAdvisor?.fullName || ''}`.toLowerCase().includes(q))
        && (!filters.studentType || s.studentType === filters.studentType)
        && (!filters.advisor || (filters.advisor === 'none' ? !s.assignedAdvisor : s.assignedAdvisor?._id === filters.advisor))
        && (!filters.status || s.workflowStatus === filters.status))
      .sort((a, b) => String(sort === 'id' ? a.studentId || '' : studentName(a)).localeCompare(String(sort === 'id' ? b.studentId || '' : studentName(b)), undefined, {numeric: true}));
  }, [students, filters, sort]);

  function openStudent(student, element) {
    lastRow.current = element || null;
    setSelected(student);
  }

  function closePanel() {
    setSelected(null);
    requestAnimationFrame(() => lastRow.current?.focus?.());
  }

  // The card opens when the mouse is over a row and closes when it leaves the results and the card.
  // It stays open while the browser's print dialog is up, so Print / Download PDF still get the schedule.
  // On narrow screens the card appears under the table, so bring it into view.
  useEffect(() => {
    if (selected && window.matchMedia?.('(max-width: 1000px)').matches) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selected]);

  const activeCount = filterFields.filter(([key]) => filters[key]).length;

  return (
    <section className={`schedule-page${enhanced && !embedded ? ' eh eh-page' : ''}`}>
      <style>{css}</style>
      {!embedded && (enhanced ? <PageHead title="Student weekly schedule"/> : <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Student weekly schedule</div>
          <h1>Student weekly schedule</h1>
        </div>
        <span className="status-chip">Schedule</span>
      </div>)}

      {!selected && <div className="ssl-search sb-host">
        <SearchBar value={filters.q} onChange={(value) => setFilters((old) => ({ ...old, q: value }))} ariaLabel="Search students"
          placeholder="Search by Student ID, name, GUC email or advisor name" activeCount={activeCount}>
          {filterFields.map(([key, label]) => <label className="form-field" key={key}>
            <span>{label}</span>
            <select data-native-select value={filters[key]} onChange={set(key)}>
              <option value="">All</option>
            {key === 'studentType' ? <><option value="advising">Advising</option><option value="normal">Normal</option></> : key === 'advisor' ? <>{options.advisors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}<option value="none">No advisor</option></> : options.statuses.map(status => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>)}
          <ClearButton className="secondary-button" disabled={!Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY)}>Clear</ClearButton>
        </SearchBar>
      </div>}

      <div className={`ssl-layout${selected ? ' has-panel' : ''}`}>
        <div className="ssl-results">
          {listError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{listError}</div></div>}
          <section className="ssl-directory" aria-label="Students">
            <div className="ssl-directory-head"><h2>{loadingList ? 'Loading students…' : `${visible.length} ${visible.length === 1 ? 'student' : 'students'}`}</h2><label><span className="ssl-sr-only">Sort students</span><select data-native-select value={sort} onChange={event => setSort(event.target.value)}><option value="name">Sort: Name</option><option value="id">Sort: Student ID</option></select></label></div>
            {listError ? <div className="ssl-state" role="alert">{listError}</div> : loadingList ? <ListSkeleton inset rows={6} label="Loading students…"/> : visible.length === 0 ? <div className="ssl-state">{students.length ? 'No students match these filters.' : 'No students were found.'}</div> : <div className="ssl-directory-scroll">
              <div className="ssl-directory-columns" aria-hidden="true"><span>Student</span><span>Type</span><span>Advisor</span><span>Workflow status</span></div>
              {visible.map(s => <button type="button" key={s.id || s.studentId} className="ssl-directory-row" aria-label={`View weekly schedule of ${studentName(s)}`} onClick={event => openStudent(s, event.currentTarget)}>
                <span className="ssl-directory-student"><span className="ssl-directory-avatar">{studentInitials(s)}</span><span className="ssl-directory-student-copy"><b>{studentName(s)}</b><small>{s.studentId}</small></span></span>
                <span className="ssl-directory-cell">{typeLabel(s.studentType)}</span>
                <span className="ssl-directory-advisor"><span className="ssl-directory-advisor-copy"><b>{s.assignedAdvisor?.fullName || '—'}</b>{s.assignedAdvisor?.email && <small>{s.assignedAdvisor.email}</small>}</span></span>
                <span className={`ssl-pill ssl-directory-status ${scheduleStatusTone(s.workflowStatus)}`}>{s.workflowStatus || '—'}</span>
              </button>)}
            </div>}
          </section>
        </div>

        {selected && (
          <aside className="ssl-panel" ref={panelRef} aria-label={`Weekly schedule of ${studentName(selected)}`}
            onKeyDown={(event) => { if (event.key === 'Escape') closePanel(); }}>
            <div className="ssl-panel-head">
              <span className="ssl-panel-avatar" aria-hidden="true">{studentInitials(selected)}</span>
              <div>
                <h2>{studentName(selected)}</h2>
                <p>{selected.studentId} · {selected.email || '—'}</p>
              </div>
              <button type="button" className="ssl-close" onClick={closePanel} aria-label="Close schedule" title="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>

            <ProcessedSchedulePage key={selected.studentId} base={base} token={token} user={user}
              mode="weekly" allowStudentSelection fixedStudent={selected.studentId} embedded hideScheduleSummary />
          </aside>
        )}
      </div>
    </section>
  );
}

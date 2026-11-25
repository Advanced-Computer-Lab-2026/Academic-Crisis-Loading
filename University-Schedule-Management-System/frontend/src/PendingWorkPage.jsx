import { DetailHead, DetailSection, Directory, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import './pending-work-dashboard.css';

// Req 122: the Coordinator's pending-work dashboard (read-only).
// Totals, then five views: students, requests awaiting action, and the groups by student type,
// request type and Advisor. Each group opens to show the actual students and requests.
// Statuses and stages come from the server (derived from logged workflow actions).
const VIEWS = [
  ['overview', 'Overview'],
  ['students', 'Find students'],
  ['requests', 'Requests awaiting action'],
  ['completedSwaps', 'Completed swaps'],
  ['studentType', 'By student type'],
  ['requestType', 'By request type'],
  ['advisor', 'By advisor']
];
const ADVISING_STAGES = [
  { status: 'Not Started', label: 'Not started', description: 'A schedule has not been started.' },
  { status: 'Draft', label: 'Schedule in draft', description: 'The advisor is preparing the schedule.' },
  { status: 'Ready for Student Review', label: 'Ready for review', description: 'The schedule is ready for the student to review.' },
  { status: 'Change Request Pending', label: 'Change requested', description: 'A student has requested a slot change.' },
  { status: 'Pending Approval', label: 'Awaiting approval', description: 'An extra-hours request is awaiting a decision.' },
  { status: 'Awaiting Payment Choice', label: 'Payment choice needed', description: 'An approved extra-hours charge needs a payment choice.' },
  { status: 'Deferred to Next Installment', label: 'Payment deferred', description: 'The charge was deferred to an installment.' },
  { status: 'Ready to Process', label: 'Ready to process', description: 'The recorded workflow status is ready to process.' },
  { status: 'Processed', label: 'Schedule processed', description: 'The schedule has been processed.' },
  { status: 'Reopened', label: 'Schedule reopened', description: 'A processed schedule was reopened.' }
];
const STATUS_HELP = Object.fromEntries([
  ...ADVISING_STAGES.map(({ status, description }) => [status, description]),
  ['Schedule Assigned', 'A normal-student group schedule has been assigned.'],
  ['Swap Request Open', 'The student is looking for a group swap.'],
  ['Swap Completed', 'The student completed a group swap.'],
  ['Swap Withdrawn', 'The student withdrew their group swap request.'],
  ['Swap Expired', 'The group swap request expired.']
]);

const VIEW_DESCRIPTIONS = {
  students: ['Find a student', 'See each student’s latest recorded stage, assigned advisor, and outstanding requests.'],
  requests: ['Requests awaiting action', 'Review each open request and who is expected to act next.'],
  completedSwaps: ['Completed group swaps', 'See the two students and groups involved in each completed swap.'],
  studentType: ['Students by type', 'Compare normal and advising students, then expand a group to see its students.'],
  requestType: ['Requests by type', 'Expand a request type to see the individual requests awaiting action.'],
  advisor: ['Students by advisor', 'Expand an advisor to see their students and outstanding requests.']
};
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can view the pending-work dashboard.';
  return message || 'Please try again.';
}

const stageLabel = (stages, key) => stages.find((s) => s.key === key)?.label ?? '—';

function StatusChips({ items }) {
  if (!items?.length) return <span className="muted">—</span>;
  return (
    <div className="pw-chips">
      {items.map((item) => (
        <span className="pw-chip" key={item.status ?? item.key}>
          {item.status ?? item.label} <b>{item.count}</b>
        </span>
      ))}
    </div>
  );
}

function Group({ title, subtitle, stats, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="pw-group">
      <button type="button" className="pw-group-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <div>
          <b>{title}</b>
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
        <div className="pw-group-stats">{stats}</div>
        <span className="pw-group-toggle">{open ? 'Hide ▴' : 'Show ▾'}</span>
      </button>
      {open && <div className="pw-group-body">{children}</div>}
    </section>
  );
}

function PendingList({ pending }) {
  if (!pending.length) return '—';
  return (
    <ul className="pw-list">
      {pending.map((p, i) => (
        <li key={`${p.type}-${i}`}>
          <b>{p.typeLabel}</b>
          {p.summary ? <small>{p.summary}</small> : null}
        </li>
      ))}
    </ul>
  );
}

// The table used inside one status block.
function StatusTable({ list }) {
  return (
    <table className="data-table gp-table">
      <thead>
        <tr>
          <th>Student</th>
          <th>Advisor</th>
          <th>Blocking step</th>
          <th>Requests awaiting action</th>
          <th>Last update</th>
        </tr>
      </thead>
      <tbody>
        {list.map((s) => (
          <tr key={s.id}>
            <td>
              {s.name || '—'}
              <small>{s.studentId || '—'}</small>
            </td>
            <td>{s.advisor?.name || '—'}</td>
            <td>{s.workflow.blockingStep || '—'}</td>
            <td>
              <PendingList pending={s.pending} />
            </td>
            <td>{formatDate(s.workflow.lastUpdate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Students of a group, split first by workflow STAGE and then by workflow status inside each stage.
// stageKeys (optional) are stages that are always shown, even when nobody is in them, so the
// Coordinator can see at a glance that e.g. nobody is in Approval. Within a stage, open statuses
// come first (in workflow order); completed statuses come last and start collapsed.
function StudentsByStatus({ students, statuses, stages, stageKeys = [] }) {
  const order = (s) => {
    const i = statuses.indexOf(s);
    return i === -1 ? statuses.length : i;
  };
  const isDone = (list) => list[0].workflow.state === 'completed';
  const present = new Set(students.map((s) => s.workflow.stage));
  const keys = stages.map((s) => s.key).filter((key) => stageKeys.includes(key) || present.has(key));
  if (!keys.length) return <p className="muted pw-empty">No students in this group.</p>;

  return keys.map((key) => {
    const inStage = students.filter((s) => s.workflow.stage === key);
    const byStatus = new Map();
    inStage.forEach((s) => {
      if (!byStatus.has(s.workflow.status)) byStatus.set(s.workflow.status, []);
      byStatus.get(s.workflow.status).push(s);
    });
    return (
      <div className="pw-stage" key={key}>
        <h3 className="pw-sub">
          {stageLabel(stages, key)} <em>· {inStage.length} student{inStage.length === 1 ? '' : 's'}</em>
        </h3>
        {!inStage.length && <p className="muted pw-empty">No students in this stage.</p>}
        {[...byStatus.entries()]
          .sort((a, b) => Number(isDone(a[1])) - Number(isDone(b[1])) || order(a[0]) - order(b[0]))
          .map(([status, list]) => {
            const done = isDone(list);
            return (
              <div className="pw-status-block" key={status}>
                <h4>
                  <span className={`pill pw-${list[0].workflow.state}`}>{status}</span>
                  <em>
                    {done ? 'Completed' : 'Open'} · {list.length}
                  </em>
                </h4>
                {done ? (
                  <details>
                    <summary>
                      Show {list.length} student{list.length === 1 ? '' : 's'}
                    </summary>
                    <StatusTable list={list} />
                  </details>
                ) : (
                  <StatusTable list={list} />
                )}
              </div>
            );
          })}
      </div>
    );
  });
}

function RequestsTable({ requests, showType = true }) {
  if (!requests.length) return <p className="muted pw-empty">Nothing is awaiting action here.</p>;
  return (
    <table className="data-table gp-table">
      <thead>
        <tr>
          {showType && <th>Request</th>}
          <th>Student</th>
          <th>Advisor</th>
          <th>Details</th>
          <th>Waiting for</th>
          <th>Since</th>
        </tr>
      </thead>
      <tbody>
        {requests.map((r) => (
          <tr key={r.key}>
            {showType && (
              <td>
                <b>{r.typeLabel}</b>
              </td>
            )}
            <td>
              {r.student.name || '—'}
              <small>{r.student.studentId || '—'}</small>
            </td>
            <td>
              {r.advisor?.name || '—'}
              <small>{r.advisor?.email || ''}</small>
            </td>
            <td>{r.summary || '—'}</td>
            <td>{r.awaitingFrom || (r.source === 'workflow' ? 'See blocking step' : '—')}</td>
            <td>{formatDate(r.since)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const EMPTY = {
  q: '',
  studentType: '',
  stage: '',
  status: '',
  advisor: '',
  requestType: '',
  blockedOnly: false,
  withRequests: false
};

export default function PendingWorkPage({ base, token }) {
  const enhanced = useEnhanced();
  const [openId, setOpenId] = useState(null); // row whose details are shown (enhanced lists)
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('overview');
  const [filters, setFilters] = useState(EMPTY);
  const latest = useRef(0);

  const url = `${base.replace(/\/$/, '')}/api/coordinator/pending-work`;

  async function load() {
    const ticket = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latest.current) return;
      if (!response.ok) {
        setData(null);
        setError(friendlyError(response.status, body.message));
      } else setData(body);
    } catch {
      if (ticket === latest.current) {
        setData(null);
        setError('We could not reach the server. Check your connection and try again.');
      }
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  useEffect(() => {
    load();
    return () => {
      latest.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { setOpenId(null); }, [view]);
  const setFilter = (key) => (event) =>
    setFilters((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  const advisors = useMemo(
    () => (data?.groups.advisor || []).filter((g) => g.advisor).map((g) => ({ id: g.key, name: g.advisor.name || g.advisor.email || g.key })),
    [data]
  );

  const students = useMemo(() => {
    if (!data) return [];
    const q = filters.q.trim().toLowerCase();
    return data.students.filter((s) => {
      if (q && ![s.name, s.studentId, s.email, s.advisor?.name].some((v) => String(v ?? '').toLowerCase().includes(q))) return false;
      if (filters.studentType && s.studentType !== filters.studentType) return false;
      if (filters.stage && s.workflow.stage !== filters.stage) return false;
      if (filters.status && s.workflow.status !== filters.status) return false;
      if (filters.advisor === 'none' ? s.advisor : filters.advisor && s.advisor?.id !== filters.advisor) return false;
      if (filters.blockedOnly && !s.workflow.blockingStep) return false;
      if (filters.withRequests && !s.pending.length) return false;
      if (filters.requestType && !s.pending.some((p) => p.type === filters.requestType)) return false;
      return true;
    });
  }, [data, filters]);

  const requests = useMemo(() => {
    if (!data) return [];
    const q = filters.q.trim().toLowerCase();
    return data.requests.filter((r) => {
      if (q && ![r.student.name, r.student.studentId, r.advisor?.name, r.summary].some((v) => String(v ?? '').toLowerCase().includes(q))) return false;
      if (filters.studentType && r.student.studentType !== filters.studentType) return false;
      if (filters.requestType && r.type !== filters.requestType) return false;
      if (filters.advisor === 'none' ? r.advisor : filters.advisor && r.advisor?.id !== filters.advisor) return false;
      return true;
    });
  }, [data, filters]);

  const stages = data?.stages || [];
  const t = data?.totals;
  const requestTypes = data?.groups.requestType || [];
  const openSwaps = data?.requests.filter((r) => r.type === 'group-swap').length || 0;
  const stageCounts = ADVISING_STAGES.map((stage) => ({ ...stage, count: (data?.students || []).filter((student) =>
    student.studentType === 'advising' && student.workflow.status === stage.status).length }));
  const coordinatorRequests = data?.requests.filter((r) => r.awaitingFrom === 'Coordinator').length || 0;
  const showRequests = (requestType = '') => { setFilters({ ...EMPTY, requestType }); setView('requests'); };
  const showStage = (status) => { setFilters({ ...EMPTY, studentType: 'advising', status }); setView('students'); };

  return (
    <section className={`feature-view gp-page pw-page${enhanced ? ' eh eh-page' : ''}`}>
      {enhanced ? <PageHead title="Pending-work dashboard" intro="See where students are in their workflow and what needs attention next." actions={<span className="eh-head-actions"><small>{data ? `Updated ${new Date(data.generatedAt).toLocaleTimeString('en-GB')}` : ''}</small><button type="button" className="secondary-button" disabled={busy} onClick={load}>{busy ? 'Refreshing…' : 'Refresh'}</button></span>}/> : <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Pending-work dashboard</div>
          <h1>Pending-work dashboard</h1>
          <p className="pw-intro">See where students are in their workflow and what needs attention next.</p>
        </div>
      </div>}

      {!enhanced && <div className="pw-toolbar">
        <span className="muted">{data ? `Updated ${new Date(data.generatedAt).toLocaleTimeString('en-GB')}` : ''}</span>
        <button type="button" className="secondary-button" disabled={busy} onClick={load}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>}

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>We couldn’t complete that request</b>
            <p>{error}</p>
          </div>
        </div>
      )}

      {busy && !data && (
        <Loading rows={4} label="Loading the dashboard…"><div className="gp-loading">
          <span className="transcript-spinner" /> Loading the dashboard…
        </div></Loading>
      )}

      {data && (
        <>
          <nav className={enhanced ? 'asb-tabs' : 'pw-tabs'} aria-label="Dashboard views">
            {VIEWS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={view === key} className={view === key ? (enhanced ? 'is-active' : 'active') : ''} onClick={() => { setFilters(EMPTY); setView(key); }}>
                {label}
              </button>
            ))}
          </nav>

          {view === 'overview' && (
            <div className="pw-overview">
              <section className="pw-overview-section" aria-labelledby="pw-attention-title">
                <div className="pw-section-heading"><div><span className="pw-eyebrow">START HERE</span><h2 id="pw-attention-title">What needs attention?</h2><p>Open a list to see the students, details, and who is expected to act.</p></div></div>
                <div className="pw-quick-grid">
                  <button type="button" className="pw-quick-card pw-quick-primary" onClick={() => showRequests()}><span className="pw-card-icon" aria-hidden="true">↗</span><span><b>{t.awaitingRequests}</b><strong>Requests awaiting action</strong><small>Across {t.studentsWithRequests} students · {coordinatorRequests} waiting for a coordinator</small></span><span className="pw-card-link">View requests →</span></button>
                  <button type="button" className="pw-quick-card" onClick={() => showRequests('group-swap')}><span className="pw-card-icon" aria-hidden="true">⇄</span><span><b>{openSwaps}</b><strong>Open group swaps</strong><small>Normal students looking for a match</small></span><span className="pw-card-link">View open swaps →</span></button>
                  <button type="button" className="pw-quick-card" onClick={() => setView('completedSwaps')}><span className="pw-card-icon" aria-hidden="true">✓</span><span><b>{data.completedSwaps?.length || 0}</b><strong>Completed group swaps</strong><small>See the students and groups involved</small></span><span className="pw-card-link">View completed swaps →</span></button>
                  <button type="button" className="pw-quick-card" onClick={() => { setFilters(EMPTY); setView('students'); }}><span className="pw-card-icon" aria-hidden="true">◎</span><span><b>{t.students}</b><strong>Students</strong><small>{t.advising} advising · {t.normal} normal</small></span><span className="pw-card-link">Find a student →</span></button>
                </div>
              </section>

              <section className="pw-overview-section" aria-labelledby="pw-stages-title">
                <div className="pw-section-heading"><div><span className="pw-eyebrow">ADVISING STUDENTS</span><h2 id="pw-stages-title">Where are students now?</h2><p>Select a stage to see the students currently shown in it.</p></div><span className="pw-total-label">{t.advising} advising students</span></div>
                <div className="pw-stage-grid">{stageCounts.map((stage) => (
                  <button type="button" className="pw-stage-card" key={stage.status} onClick={() => showStage(stage.status)} aria-label={`${stage.label}: ${stage.count} students. View students.`}>
                    <span className="pw-stage-top"><strong>{stage.label}</strong><b>{stage.count}</b></span><small>{stage.description}</small><span className="pw-stage-link">View students →</span>
                  </button>
                ))}</div>
                <p className="pw-stage-note">Each student has one latest displayed status. Their other open requests are listed separately and may still need attention.</p>
              </section>

              <section className="pw-overview-section pw-explore" aria-labelledby="pw-explore-title">
                <div><span className="pw-eyebrow">EXPLORE</span><h2 id="pw-explore-title">Browse your way</h2><p>Group students or requests to see patterns and workloads.</p></div>
                <div className="pw-explore-links"><button type="button" onClick={() => setView('studentType')}>By student type <span>→</span></button><button type="button" onClick={() => setView('requestType')}>By request type <span>→</span></button><button type="button" onClick={() => setView('advisor')}>By advisor <span>→</span></button></div>
              </section>
            </div>
          )}

          {view !== 'overview' && <div className="pw-view-heading"><div><h2>{VIEW_DESCRIPTIONS[view]?.[0]}</h2><p>{VIEW_DESCRIPTIONS[view]?.[1]}</p></div><button type="button" className="pw-back-link" onClick={() => setView('overview')}>← Back to overview</button></div>}

          {(view === 'students' || view === 'requests') && (
            <div className={enhanced ? 'eh-search' : 'gp-form pw-filters sb-host'}>
              <SearchBar value={filters.q} onChange={value => setFilters(current => ({ ...current, q: value }))} placeholder="Student name, ID, email or advisor" ariaLabel="Search pending work" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'q' && value).length}>
              <label className="form-field">
                <span>Student type</span>
                <select data-native-select value={filters.studentType} onChange={setFilter('studentType')}>
                  <option value="">All</option>
                  <option value="advising">Advising</option>
                  <option value="normal">Normal</option>
                </select>
              </label>
              <label className="form-field">
                <span>Advisor</span>
                <select data-native-select value={filters.advisor} onChange={setFilter('advisor')}>
                  <option value="">All advisors</option>
                  {advisors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value="none">No advisor</option>
                </select>
              </label>
              <label className="form-field">
                <span>Request type</span>
                <select data-native-select value={filters.requestType} onChange={setFilter('requestType')}>
                  <option value="">All</option>
                  {requestTypes.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Stage</span>
                <select data-native-select value={filters.stage} onChange={setFilter('stage')}>
                  <option value="">All stages</option>
                  {stages.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Workflow status</span>
                <select data-native-select value={filters.status} onChange={setFilter('status')}>
                  <option value="">All statuses</option>
                  {data.statuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pw-check">
                <input type="checkbox" checked={filters.blockedOnly} onChange={setFilter('blockedOnly')} /> Blocked only
              </label>
              <label className="pw-check">
                <input type="checkbox" checked={filters.withRequests} onChange={setFilter('withRequests')} /> With requests only
              </label>
              <ClearButton className="secondary-button" disabled={!Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY)}>Clear</ClearButton>
              </SearchBar>
</div>
)}

          {!enhanced && <div className="pw-tabs" role="tablist">
            {VIEWS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} onClick={() => setView(key)}>
                {label}
              </button>
            ))}
          </div>}

          {view === 'students' && enhanced && <Directory label="Students" head={filters.status ? `Students: ${filters.status}` : 'Students'} note={`${students.length} of ${data.students.length}`} loading={false} empty="No students match these filters. Try another stage or reset the filters."
            columns={['Student', 'Student ID', 'Type', 'Advisor', 'Stage', 'Workflow status']} template="minmax(220px, 1.4fr) minmax(110px, .7fr) minmax(90px, .5fr) minmax(170px, 1fr) minmax(110px, .7fr) minmax(170px, .9fr)"
            rows={students.map(s => ({ id: s.id, student: s, name: s.name || '—', sub: s.studentId || '—', cells: [s.studentId || '—', s.studentType === 'advising' ? 'Advising' : s.studentType === 'normal' ? 'Normal' : '—', <>{s.advisor?.name || '—'}<small>{s.advisor?.email || ''}</small></>, stageLabel(stages, s.workflow.stage)], badge: [s.workflow.status, scheduleStatusTone(s.workflow.status)] }))}
            selectedId={openId} onSelect={row => setOpenId(openId === row.id ? null : row.id)} detailLabel="Student details"
            detail={(() => { const s = students.find(item => item.id === openId); return s && <>
              <DetailHead name={s.name || '—'} kicker="STUDENT DETAILS" sub={[s.studentId, s.email].filter(Boolean).join(' · ')} onClose={() => setOpenId(null)}/>
              <div className="admin-directory-content">
                <DetailSection title="Workflow" fields={[['Type', s.studentType === 'advising' ? 'Advising' : s.studentType === 'normal' ? 'Normal' : '—'], ['Stage', stageLabel(stages, s.workflow.stage)], ['Workflow status', s.workflow.status], ['Blocking step', s.workflow.blockingStep], ['Last update', formatDate(s.workflow.lastUpdate)], ['Advisor', s.advisor?.name]]}>{STATUS_HELP[s.workflow.status] && <p className="eh-note">{STATUS_HELP[s.workflow.status]}</p>}</DetailSection>
                <DetailSection title="Requests awaiting action"><PendingList pending={s.pending}/></DetailSection>
              </div>
            </>; })()}/>}
          {view === 'students' && !enhanced &&
            (students.length ? (
              <>
                <div className="gp-summary">
                  <b>{filters.status ? `Students: ${filters.status}` : 'Students'}</b>
                  <span>
                    {students.length} of {data.students.length}
                  </span>
                </div>
                <div className="data-table-wrap">
                  <table className="data-table gp-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Type</th>
                        <th>Advisor</th>
                        <th>Stage</th>
                        <th>Workflow status</th>
                        <th>Blocking step</th>
                        <th>Requests awaiting action</th>
                        <th>Last update</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => (
                        <tr key={s.id}>
                          <td>
                            {s.name || '—'}
                            <small>{s.studentId || '—'}</small>
                          </td>
                          <td>{s.studentType === 'advising' ? 'Advising' : s.studentType === 'normal' ? 'Normal' : '—'}</td>
                          <td>
                            {s.advisor?.name || '—'}
                            <small>{s.advisor?.email || ''}</small>
                          </td>
                          <td>{stageLabel(stages, s.workflow.stage)}</td>
                          <td>
                            <span className={`pill pw-${s.workflow.state}`}>{s.workflow.status}</span>
                            {STATUS_HELP[s.workflow.status] && <small className="pw-status-explanation">{STATUS_HELP[s.workflow.status]}</small>}
                          </td>
                          <td>{s.workflow.blockingStep || '—'}</td>
                          <td>
                            <PendingList pending={s.pending} />
                          </td>
                          <td>{formatDate(s.workflow.lastUpdate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="gp-empty">No students match these filters. Try another stage or reset the filters.</div>
            ))}

          {view === 'requests' && enhanced && <Directory label="Requests awaiting action" head="Awaiting action" note={`${requests.length} of ${data.requests.length}`} loading={false} empty="No requests match these filters. Try another request type or reset the filters."
            columns={['Student', 'Request', 'Advisor', 'Waiting for', 'Since']} template="minmax(220px, 1.3fr) minmax(130px, .8fr) minmax(180px, 1.1fr) minmax(130px, .8fr) minmax(110px, .6fr)"
            rows={requests.map(q => ({ id: q.key, name: q.student.name || '—', sub: `${q.student.studentId || '—'} · ${q.typeLabel}`, cells: [q.typeLabel, <>{q.advisor?.name || '—'}<small>{q.advisor?.email || ''}</small></>, q.awaitingFrom || (q.source === 'workflow' ? 'See blocking step' : '—'), formatDate(q.since)] }))}
            selectedId={openId} onSelect={row => setOpenId(openId === row.id ? null : row.id)} detailLabel="Request details"
            detail={(() => { const q = requests.find(item => item.key === openId); return q && <>
              <DetailHead name={q.student.name || '—'} kicker="REQUEST AWAITING ACTION" sub={q.student.studentId || '—'} onClose={() => setOpenId(null)}/>
              <div className="admin-directory-content"><DetailSection title={q.typeLabel} fields={[['Details', q.summary], ['Waiting for', q.awaitingFrom || (q.source === 'workflow' ? 'See blocking step' : '—')], ['Since', formatDate(q.since)], ['Advisor', q.advisor?.name], ['Advisor email', q.advisor?.email]]}/></div>
            </>; })()}/>}
          {view === 'requests' && !enhanced &&
            (requests.length ? (
              <>
                <div className="gp-summary">
                  <b>Awaiting action</b>
                  <span>
                    {requests.length} of {data.requests.length}
                  </span>
                </div>
                <div className="data-table-wrap">
                  <RequestsTable requests={requests} />
                </div>
              </>
            ) : (
              <div className="gp-empty">No requests match these filters. Try another request type or reset the filters.</div>
            ))}

          {view === 'completedSwaps' && enhanced && <Directory label="Completed group swaps" head={`${data.completedSwaps?.length || 0} completed ${data.completedSwaps?.length === 1 ? 'swap' : 'swaps'}`} empty="No completed group swaps." columns={['Requester', 'Swapped with', 'Groups', 'Term', 'Completed']}
            rows={(data.completedSwaps || []).map(swap => { const requester = data.students.find(s => s.id === swap.requester), partner = data.students.find(s => s.id === swap.completedBy); return { id: swap.id, name: requester?.name || '—', sub: requester?.studentId || '', cells: [<>{partner?.name || '—'}<small>{partner?.studentId || ''}</small></>, `${swap.currentGroup || '—'} ↔ ${swap.completedFromGroup || '—'}`, [swap.season, swap.academicYear].filter(Boolean).join(' ') || '—', formatDate(swap.completedAt)] }; })}/>}
          {view === 'completedSwaps' && !enhanced && (
            <div className="data-table-wrap">
              {data.completedSwaps?.length ? (
                <table className="data-table gp-table">
                  <thead><tr><th>Requester</th><th>Swapped with</th><th>Groups</th><th>Term</th><th>Completed</th></tr></thead>
                  <tbody>{data.completedSwaps.map((swap) => {
                    const requester = data.students.find((s) => s.id === swap.requester);
                    const partner = data.students.find((s) => s.id === swap.completedBy);
                    return <tr key={swap.id}>
                      <td>{requester?.name || '—'}<small>{requester?.studentId || ''}</small></td>
                      <td>{partner?.name || '—'}<small>{partner?.studentId || ''}</small></td>
                      <td>{swap.currentGroup || '—'} ↔ {swap.completedFromGroup || '—'}</td>
                      <td>{[swap.season, swap.academicYear].filter(Boolean).join(' ') || '—'}</td>
                      <td>{formatDate(swap.completedAt)}</td>
                    </tr>;
                  })}</tbody>
                </table>
              ) : <div className="gp-empty">No completed group swaps.</div>}
            </div>
          )}

          {view === 'studentType' &&
            data.groups.studentType.map((g) => (
              <Group
                key={g.key}
                defaultOpen
                title={g.label}
                subtitle={`${g.students} students · ${g.open} open · ${g.completed} completed · ${g.blocked} blocked`}
                stats={<StatusChips items={g.byStage} />}
              >
                <StudentsByStatus students={data.students.filter((s) => s.studentType === g.key)} statuses={data.statuses} stages={stages} stageKeys={g.stages} />
              </Group>
            ))}

          {view === 'requestType' &&
            data.groups.requestType.map((g) => (
              <Group
                key={g.key}
                title={g.label}
                subtitle={`${g.count} request${g.count === 1 ? '' : 's'} · ${g.students} student${g.students === 1 ? '' : 's'} · waiting for ${
                  g.awaitingFrom || 'workflow status (shown from the blocking step)'
                }`}
              >
                <RequestsTable requests={data.requests.filter((r) => r.type === g.key)} showType={false} />
              </Group>
            ))}

          {view === 'advisor' &&
            data.groups.advisor.map((g) => {
              const key = g.key === 'none' ? null : g.key;
              return (
                <Group
                  key={g.key}
                  title={g.advisor ? g.advisor.name || g.advisor.email || 'Advisor' : 'No advisor assigned'}
                  subtitle={`${g.students} students · ${g.open} open · ${g.completed} completed · ${g.awaitingRequests} awaiting action`}
                  stats={<StatusChips items={g.byRequestType} />}
                >
                  <h4 className="pw-sub">Requests awaiting action</h4>
                  <RequestsTable requests={data.requests.filter((r) => (r.advisor?.id ?? null) === key)} />
                  <h4 className="pw-sub">Students</h4>
                  <StudentsByStatus students={data.students.filter((s) => (s.advisor?.id ?? null) === key)} statuses={data.statuses} stages={stages} />
                </Group>
              );
            })}
        </>
      )}
    </section>
  );
}

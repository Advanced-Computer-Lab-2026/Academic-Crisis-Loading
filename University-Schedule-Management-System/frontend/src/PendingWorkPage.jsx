import SearchBar from './SearchBar.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';

// Req 122: the Coordinator's pending-work dashboard (read-only).
// Totals, then five views: students, requests awaiting action, and the groups by student type,
// request type and Advisor. Each group opens to show the actual students and requests.
// Statuses and stages come from the server (derived from logged workflow actions).
const VIEWS = [
  ['students', 'Students'],
  ['requests', 'Awaiting action'],
  ['studentType', 'By student type'],
  ['requestType', 'By request type'],
  ['advisor', 'By advisor']
];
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
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('students');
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

  const t = data?.totals;
  const requestTypes = data?.groups.requestType || [];
  const stages = data?.stages || [];

  return (
    <section className="feature-view gp-page pw-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Pending-work dashboard</div>
          <h1>Pending-work dashboard</h1>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <div className="pw-toolbar">
        <span className="muted">{data ? `Updated ${new Date(data.generatedAt).toLocaleTimeString('en-GB')}` : ''}</span>
        <button type="button" className="secondary-button" disabled={busy} onClick={load}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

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
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading the dashboard…
        </div>
      )}

      {data && (
        <>
          <div className="pw-stats">
            <div>
              <span>Students</span>
              <b>{t.students}</b>
              <small>
                {t.advising} advising · {t.normal} normal
              </small>
            </div>
            <div>
              <span>Open</span>
              <b>{t.open}</b>
              <small>work still in progress</small>
            </div>
            <div>
              <span>Completed</span>
              <b>{t.completed}</b>
              <small>nothing pending</small>
            </div>
            <div>
              <span>Blocked</span>
              <b>{t.blocked}</b>
              <small>have a blocking step</small>
            </div>
            <div>
              <span>Awaiting action</span>
              <b>{t.awaitingRequests}</b>
              <small>{t.studentsWithRequests} students</small>
            </div>
          </div>

          <div className="gp-form pw-filters sb-host">
            <SearchBar
              value={filters.q}
              onChange={(value) => setFilter('q')({ target: { value } })}
              ariaLabel="Search pending work"
              placeholder="Student name, ID, email or advisor"
              activeCount={Object.entries(filters).filter(([key, value]) => key !== 'q' && value).length}
            >
              <label className="form-field">
                <span>Student type</span>
                <select value={filters.studentType} onChange={setFilter('studentType')}>
                  <option value="">All</option>
                  <option value="advising">Advising</option>
                  <option value="normal">Normal</option>
                </select>
              </label>
              <label className="form-field">
                <span>Advisor</span>
                <select value={filters.advisor} onChange={setFilter('advisor')}>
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
                <select value={filters.requestType} onChange={setFilter('requestType')}>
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
                <select value={filters.stage} onChange={setFilter('stage')}>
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
                <select value={filters.status} onChange={setFilter('status')}>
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
              <div className="gp-actions">
                <button type="button" className="secondary-button" onClick={() => setFilters(EMPTY)}>
                  Reset
                </button>
              </div>
            </SearchBar>
          </div>

          <div className="pw-tabs" role="tablist">
            {VIEWS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} onClick={() => setView(key)}>
                {label}
              </button>
            ))}
          </div>

          {view === 'students' &&
            (students.length ? (
              <>
                <div className="gp-summary">
                  <b>Students</b>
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
              <div className="gp-empty">No students match these filters.</div>
            ))}

          {view === 'requests' &&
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
              <div className="gp-empty">Nothing is awaiting action.</div>
            ))}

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
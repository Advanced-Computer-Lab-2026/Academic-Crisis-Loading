import SearchBar from './SearchBar.jsx';
import { DetailHead, DetailSection, Directory, Loading, PageHead, initialsOf, useEnhanced } from './Enhanced.jsx';
import './pending-work-dashboard.css';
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

const daysAgo = (value) => {
  if (!value) return '';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  if (Number.isNaN(days) || days < 0) return '';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
};
const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

function Person({ name, sub, tone = 'violet' }) {
  return (
    <div className="pw-person">
      <span className={`pw-avatar tone-${tone}`} aria-hidden="true">
        {initials(name)}
      </span>
      <div>
        <b>{name || '—'}</b>
        {sub ? <small>{sub}</small> : null}
      </div>
    </div>
  );
}

function Blocking({ step }) {
  if (!step) return <span className="muted">—</span>;
  return (
    <span className="pw-block">
      <i aria-hidden="true">!</i>
      {step}
    </span>
  );
}

function DateCell({ value }) {
  return (
    <div className="pw-date">
      <b>{formatDate(value)}</b>
      <small>{daysAgo(value)}</small>
    </div>
  );
}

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
        <span className={`pw-chip tone-${toneFor(item.status ?? item.key)}`} key={item.status ?? item.key}>
          {item.status ?? item.label} <b>{item.count}</b>
        </span>
      ))}
    </div>
  );
}

function Group({ title, subtitle, stats, children, defaultOpen = false, tone = 'violet' }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`pw-group tone-${tone}`}>
      <button type="button" className="pw-group-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <div>
          <b>{title}</b>
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
        <div className="pw-group-stats">{stats}</div>
        <span className="pw-group-toggle">
          {open ? 'Hide' : 'Show'}
          <i className="pw-chevron" aria-hidden="true" />
        </span>
      </button>
      {open && <div className="pw-group-body">{children}</div>}
    </section>
  );
}

function PendingList({ pending, brief = false }) {
  if (!pending.length) return <span className="muted">—</span>;
  return (
    <ul className="pw-list">
      {pending.map((p, i) => (
        <li key={`${p.type}-${i}`}>
          <span className={`pw-req-tag tone-${toneFor(p.type)}`}>{p.typeLabel}</span>
          {p.summary && !brief ? <small>{p.summary}</small> : null}
        </li>
      ))}
    </ul>
  );
}

// Colour language of the dashboard: every stage, request type and advisor gets a stable colour.
const TONES = ['violet', 'blue', 'teal', 'amber', 'orange', 'green'];
const toneFor = (key) => {
  let h = 0;
  for (const c of String(key ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
};
const stageTone = (stages, key) => {
  const i = stages.findIndex((st) => st.key === key);
  return i < 0 ? 'violet' : TONES[i % TONES.length];
};
const ageTone = (value) => {
  const days = value ? Math.floor((Date.now() - new Date(value).getTime()) / 86400000) : 0;
  return days > 30 ? 'is-old' : days > 14 ? 'is-aging' : '';
};

const NORMAL_STATUSES = ['Schedule Assigned', 'Swap Request Open', 'Swap Completed', 'Swap Withdrawn', 'Swap Expired'];
const ADVISING_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened'
];

// Where one student is on their own workflow: finished statuses, the current one, and what is still ahead.
function Stepper({ student }) {
  const statuses = student.studentType === 'advising' ? ADVISING_STATUSES : NORMAL_STATUSES;
  const at = statuses.indexOf(student.workflow.status);
  return (
    <ol className="pw-stepper">
      {statuses.map((label, i) => (
        <li key={label} className={i < at ? 'is-done' : i === at ? 'is-current' : ''}>
          <span>{i < at ? '✓' : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

const TYPE_LABEL = { advising: 'Advising', normal: 'Normal' };
// Badge colour of a student: red when something blocks them, green when done, amber while work is open.
const toneOf = (s) => (s.workflow.blockingStep ? 'red' : s.workflow.state === 'completed' ? 'green' : 'amber');
// One small size for every text cell of the tables, like the Student directory.
const CELL_TEXT = { fontSize: '.75rem', fontWeight: 500, color: 'var(--md-on-surface-v)' };
const cellText = (value) => <span style={CELL_TEXT}>{value}</span>;
const personName = (name, studentId) => (
  <>
    <span style={{ fontSize: '.82rem' }}>{name || '—'}</span>
    <small style={{ display: 'block', marginTop: 2, fontSize: '.7rem', fontWeight: 500, opacity: 0.7 }}>{studentId || '—'}</small>
  </>
);
const dateCell = (value) => (
  <span style={CELL_TEXT}>
    {formatDate(value)}
    {value ? <small className={`pw-age ${ageTone(value)}`} style={{ display: 'block', marginTop: 2, fontSize: '.7rem' }}>{daysAgo(value)}</small> : null}
  </span>
);
const advisorCell = (advisor) =>
  advisor?.name ? (
    <span style={CELL_TEXT}>
      {advisor.name}
      {advisor.email ? <small style={{ display: 'block', marginTop: 2, fontSize: '.7rem' }}>{advisor.email}</small> : null}
    </span>
  ) : (
    <span style={CELL_TEXT}>—</span>
  );

const STUDENT_COLUMNS = ['Student', 'Advisor', 'Type', 'Blocking step', 'Requests awaiting action', 'Workflow'];
const STUDENT_TEMPLATE =
  'minmax(200px, 1.4fr) minmax(170px, 1.1fr) minmax(90px, .6fr) minmax(150px, 1fr) minmax(180px, 1.1fr) minmax(130px, .8fr)';
const COMPACT_COLUMNS = ['Student', 'Advisor', 'Type', 'Blocking step', 'Requests awaiting action', 'Workflow'];
const COMPACT_TEMPLATE = 'minmax(190px, 1.3fr) minmax(160px, 1fr) minmax(90px, .6fr) minmax(130px, .9fr) minmax(180px, 1.1fr) minmax(125px, .8fr)';

function studentRow(s, stages, compact = false) {
  const blocking = <Blocking step={s.workflow.blockingStep} />;
  const pending = <PendingList pending={s.pending} brief />;
  const typeLabel = cellText(TYPE_LABEL[s.studentType] || s.studentType || '—');
  return {
    id: s.id,
    mark: initialsOf(s.name),
    name: personName(s.name, s.studentId),
    label: `Show details of ${s.name || 'student'}`,
    cells: compact
      ? [advisorCell(s.advisor), typeLabel, blocking, pending]
      : [
          advisorCell(s.advisor),
          typeLabel,
          blocking,
          pending
        ],
    badge: [s.workflow.status, toneOf(s)]
  };
}

// The table used inside one status block.
function StatusTable({ list }) {
  const enhanced = useEnhanced();
  if (enhanced)
    return (
      <Directory
        className="pw-directory"
        label="Students in this status"
        head={`${list.length} student${list.length === 1 ? '' : 's'}`}
        columns={COMPACT_COLUMNS}
        template={COMPACT_TEMPLATE}
        rows={list.map((s) => studentRow(s, [], true))}
        empty="No students."
      />
    );
  return (
    <table className="data-table gp-table pw-table">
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
              <Person name={s.name} sub={s.studentId} />
            </td>
            <td>{s.advisor?.name || <span className="muted">—</span>}</td>
            <td>
              <Blocking step={s.workflow.blockingStep} />
            </td>
            <td>
              <PendingList pending={s.pending} />
            </td>
            <td>
              <DateCell value={s.workflow.lastUpdate} />
            </td>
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
          <i className={`pw-dot tone-${stageTone(stages, key)}`} aria-hidden="true" />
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
  const enhanced = useEnhanced();
  if (!requests.length) return <p className="muted pw-empty">Nothing is awaiting action here.</p>;
  if (enhanced)
    return (
      <Directory
        className="pw-directory"
        label="Requests awaiting action"
        head={`${requests.length} request${requests.length === 1 ? '' : 's'}`}
        columns={showType ? ['Student', 'Request', 'Advisor', 'Details', 'Waiting for', 'Since'] : ['Student', 'Advisor', 'Details', 'Waiting for', 'Since']}
        template={
          showType
            ? 'minmax(170px, 1fr) minmax(230px, 1.3fr) minmax(190px, 1fr) minmax(170px, 1fr) minmax(130px, .8fr) minmax(110px, .7fr)'
            : 'minmax(200px, 1.3fr) minmax(160px, 1fr) minmax(200px, 1.3fr) minmax(130px, .8fr) minmax(105px, .7fr)'
        }
        rows={requests.map((r) => ({
          id: r.key,
          mark: initialsOf(r.student.name),
          name: personName(r.student.name, r.student.studentId),
          cells: [
            ...(showType ? [<span className={`pw-req-tag tone-${toneFor(r.type)}`}>{r.typeLabel}</span>] : []),
            advisorCell(r.advisor),
            cellText(r.summary || '—'),
            cellText(r.awaitingFrom || (r.source === 'workflow' ? 'See blocking step' : '—')),
            dateCell(r.since)
          ]
        }))}
        empty="Nothing is awaiting action here."
      />
    );
  return (
    <table className="data-table gp-table pw-table">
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
                <span className={`pw-req-tag tone-${toneFor(r.type)}`}>{r.typeLabel}</span>
              </td>
            )}
            <td>
              <Person name={r.student.name} sub={r.student.studentId} />
            </td>
            <td>
              {r.advisor?.name ? (
                <div className="pw-person-text">
                  <b>{r.advisor.name}</b>
                  <small>{r.advisor.email || ''}</small>
                </div>
              ) : (
                <span className="muted">—</span>
              )}
            </td>
            <td className="pw-details">{r.summary || '—'}</td>
            <td>
              {r.awaitingFrom || r.source === 'workflow' ? (
                <span className="pw-wait">{r.awaitingFrom || 'See blocking step'}</span>
              ) : (
                <span className="muted">—</span>
              )}
            </td>
            <td>
              <DateCell value={r.since} />
            </td>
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
  const [activeStat, setActiveStat] = useState('');
  const [filters, setFilters] = useState(EMPTY);
  const [openId, setOpenId] = useState(null);
  const enhanced = useEnhanced();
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
  const selectStatistic = (key) => {
    setActiveStat(key);
    setFilters(EMPTY);
    setOpenId(null);
    setView(key === 'awaiting' ? 'requests' : 'students');
  };
  const selectView = (key) => {
    setActiveStat('');
    setView(key);
  };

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
      if (activeStat === 'open' && s.workflow.state === 'completed') return false;
      if (activeStat === 'completed' && s.workflow.state !== 'completed') return false;
      if (activeStat === 'blocked' && !s.workflow.blockingStep) return false;
      return true;
    });
  }, [activeStat, data, filters]);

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
  const statisticItems = t ? [
    { key: 'students', label: 'Students', value: t.students, tone: 'violet', note: `${t.advising} advising · ${t.normal} normal` },
    { key: 'open', label: 'Open', value: t.open, tone: 'blue', note: 'work still in progress' },
    {
      key: 'completed',
      label: 'Completed',
      value: t.completed,
      tone: 'green',
      note: 'nothing pending',
      width: t.students ? Math.round((t.completed / t.students) * 100) : 0
    },
    { key: 'blocked', label: 'Blocked', value: t.blocked, tone: 'amber', note: 'have a blocking step' },
    { key: 'awaiting', label: 'Awaiting action', value: t.awaitingRequests, tone: 'red', note: `${t.studentsWithRequests} students` }
  ] : [];
  const tabCount = (key) => {
    if (!data) return null;
    if (key === 'students') return students.length;
    if (key === 'requests') return requests.length;
    if (key === 'studentType') return data.groups.studentType.length;
    if (key === 'requestType') return data.groups.requestType.length;
    if (key === 'advisor') return data.groups.advisor.length;
    return null;
  };
  const requestTypes = data?.groups.requestType || [];
  const stages = data?.stages || [];

  const filterBar = data ? (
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
                <button type="button" className="secondary-button" onClick={() => { setFilters(EMPTY); setActiveStat(''); }}>
                  Reset
                </button>
              </div>
            </SearchBar>
  ) : null;

  if (enhanced) {
    const chosen = students.find((s) => s.id === openId);
    return (
      <section className="eh-page eh pw-page pw-eh">
        <PageHead
          title="Pending Work Dashboard"
          intro={data ? `Updated ${new Date(data.generatedAt).toLocaleTimeString('en-GB')}` : ''}
          actions={
            <button type="button" className="secondary-button" disabled={busy} onClick={load}>
              {busy ? 'Refreshing…' : 'Refresh'}
            </button>
          }
        />

        {error && (
          <div className="eh-state" role="alert">
            <p>We couldn’t complete that request. {error}</p>
            <button type="button" className="secondary-button" onClick={load}>
              Try again
            </button>
          </div>
        )}

        {busy && !data && <Loading rows={6} label="Loading the dashboard…" />}

        {data && (
          <>
            <div className="pw-oneline">
              {statisticItems.map((stat) => (
                <button
                  type="button"
                  className={`pw-ol-item is-${stat.tone} is-link${activeStat === stat.key ? ' is-selected' : ''}`}
                  key={stat.key}
                  aria-pressed={activeStat === stat.key}
                  onClick={() => selectStatistic(stat.key)}
                >
                  <span>{stat.label}</span>
                  <b>{stat.value}</b>
                  <i style={{ '--w': `${t?.students ? Math.min(100, Math.round((stat.value / t.students) * 100)) : 0}%` }} />
                </button>
              ))}
            </div>

            {filterBar}

            <div className="asb-tabs" role="tablist">
              {VIEWS.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'is-active' : ''} onClick={() => selectView(key)}>
                  {label}
                </button>
              ))}
            </div>

            {view === 'students' && (
              <Directory
                label="Students"
                head={`${students.length} of ${data.students.length} students`}
                note="Select a student to see the workflow and the requests waiting on them"
                columns={STUDENT_COLUMNS}
                template={STUDENT_TEMPLATE}
                empty="No students match these filters."
                rows={students.map((s) => studentRow(s, stages))}
                selectedId={openId}
                onSelect={(row) => setOpenId((current) => (current === row.id ? null : row.id))}
                detailLabel="Student pending work"
                detail={
                  chosen && (
                    <>
                      <DetailHead
                        name={chosen.name || '—'}
                        kicker="STUDENT"
                        sub={[chosen.studentId, chosen.email].filter(Boolean).join(' · ')}
                        onClose={() => setOpenId(null)}
                        closeLabel="Close student details"
                      />
                      <div className="admin-directory-content">
                        <DetailSection title="Progress">
                          <Stepper student={chosen} />
                        </DetailSection>
                        <DetailSection
                          title="Workflow"
                          fields={[
                            ['Stage', stageLabel(stages, chosen.workflow.stage)],
                            ['Status', chosen.workflow.status],
                            ['Blocking step', chosen.workflow.blockingStep],
                            ['Last update', formatDate(chosen.workflow.lastUpdate)]
                          ]}
                        />
                        <DetailSection
                          title="Student"
                          fields={[
                            ['Type', TYPE_LABEL[chosen.studentType]],
                            ['Advisor', chosen.advisor?.name],
                            ['Advisor email', chosen.advisor?.email]
                          ]}
                        />
                        <DetailSection title="Requests awaiting action" aside={chosen.pending.length ? String(chosen.pending.length) : undefined}>
                          {chosen.pending.length ? <PendingList pending={chosen.pending} /> : <p className="muted">Nothing is awaiting action for this student.</p>}
                        </DetailSection>
                      </div>
                    </>
                  )
                }
              />
            )}

            {view === 'requests' && <RequestsTable requests={requests} />}

            {view === 'studentType' &&
              data.groups.studentType.map((g) => (
                <Group
                  key={g.key}
                  tone={g.key === 'advising' ? 'blue' : g.key === 'normal' ? 'teal' : toneFor(g.key)}
                  title={g.label}
                  subtitle={`${g.students} students · ${g.open} open · ${g.completed} completed · ${g.blocked} blocked`}
                  stats={<StatusChips items={g.byStage} />}
                >
                  <StudentsByStatus students={data.students.filter((x) => x.studentType === g.key)} statuses={data.statuses} stages={stages} stageKeys={g.stages} />
                </Group>
              ))}

            {view === 'requestType' &&
              data.groups.requestType.map((g) => (
                <Group
                  key={g.key}
                  tone={toneFor(g.key)}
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
                    tone={toneFor(g.key)}
                    title={g.advisor ? g.advisor.name || g.advisor.email || 'Advisor' : 'No advisor assigned'}
                    subtitle={`${g.students} students · ${g.open} open · ${g.completed} completed · ${g.awaitingRequests} awaiting action`}
                    stats={<StatusChips items={g.byRequestType} />}
                  >
                    <h4 className="pw-sub">Requests awaiting action</h4>
                    <RequestsTable requests={data.requests.filter((r) => (r.advisor?.id ?? null) === key)} />
                    <h4 className="pw-sub">Students</h4>
                    <StudentsByStatus students={data.students.filter((x) => (x.advisor?.id ?? null) === key)} statuses={data.statuses} stages={stages} />
                  </Group>
                );
              })}
          </>
        )}
      </section>
    );
  }

  return (
    <section className="feature-view gp-page pw-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Pending Work Dashboard</div>
          <h1>Pending Work Dashboard</h1>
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
            {statisticItems.map((stat) => (
              <button
                type="button"
                className={`pw-stat tone-${stat.tone}${activeStat === stat.key ? ' is-selected' : ''}`}
                key={stat.key}
                aria-pressed={activeStat === stat.key}
                onClick={() => selectStatistic(stat.key)}
              >
                <span>{stat.label}</span>
                <b>{stat.value}</b>
                <small>{stat.note}</small>
                {stat.key === 'completed' && <div className="pw-meter" aria-hidden="true"><i style={{ width: `${stat.width}%` }} /></div>}
              </button>
            ))}
          </div>

          <div className="gp-form pw-filters sb-host">
            {filterBar}
          </div>

          <div className="pw-tabs" role="tablist">
            {VIEWS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} onClick={() => setView(key)}>
                {label}
                {tabCount(key) != null && <em>{tabCount(key)}</em>}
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
                <div className="data-table-wrap pw-table-wrap">
                  <table className="data-table gp-table pw-table">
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
                            <Person name={s.name} sub={s.studentId} tone={s.studentType === 'advising' ? 'blue' : 'violet'} />
                          </td>
                          <td>
                            {s.studentType === 'advising' || s.studentType === 'normal' ? (
                              <span className={`pw-type type-${s.studentType}`}>{s.studentType === 'advising' ? 'Advising' : 'Normal'}</span>
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                          <td>
                            {s.advisor?.name ? (
                              <div className="pw-person-text">
                                <b>{s.advisor.name}</b>
                                <small>{s.advisor.email || ''}</small>
                              </div>
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                          <td>
                            <span className="pw-stage-tag">{stageLabel(stages, s.workflow.stage)}</span>
                          </td>
                          <td>
                            <span className={`pill pw-${s.workflow.state}`}>{s.workflow.status}</span>
                          </td>
                          <td>
                            <Blocking step={s.workflow.blockingStep} />
                          </td>
                          <td>
                            <PendingList pending={s.pending} />
                          </td>
                          <td>
                            <DateCell value={s.workflow.lastUpdate} />
                          </td>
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
                <div className="data-table-wrap pw-table-wrap">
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
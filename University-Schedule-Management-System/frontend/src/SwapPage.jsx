import {useCallback, useEffect, useState} from 'react';

const TABS = [
  {id: 'groups', label: 'Eligible groups'},
  {id: 'request', label: 'Request a swap'},
  {id: 'open', label: 'Open requests'},
  {id: 'mine', label: 'My requests'},
];

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium', timeStyle: 'short'}).format(d);
};

// "Sat 09:00–10:30 · Room B2" for every meeting of one activity
const slotText = (list) =>
  (list || []).length
    ? list.map((m) => [m.day, m.startTime && m.endTime ? `${m.startTime}–${m.endTime}` : m.startTime, m.room].filter(Boolean).join(' · '))
    : [];

const groupOf = (list) => {
  const g = (list || []).find((m) => m.groupNumber !== undefined && m.groupNumber !== null);
  return g ? `G${g.groupNumber}` : '';
};

async function api(base, token, path, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(options.body ? {'Content-Type': 'application/json'} : {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || data.error || `Request failed (${response.status})`);
  return data;
}

function ScheduleTable({courses}) {
  if (!courses?.length) return null;
  const cell = (value) => {
    const list = Array.isArray(value) ? value : value ? [value] : []; // a group gives one session, your schedule gives a list
    const lines = slotText(list);
    if (!lines.length) return <span className="swap-muted">—</span>;
    return (
      <>
        <b className="swap-group-tag">{groupOf(list)}</b>
        {lines.map((l) => <div key={l}>{l}</div>)}
      </>
    );
  };
  return (
    <div className="swap-table-wrap">
      <table className="swap-table">
        <thead>
          <tr><th>Course</th><th>Lecture</th><th>Tutorial</th><th>Lab</th></tr>
        </thead>
        <tbody>
          {courses.map((c) => (
            <tr key={c.code}>
              <td><b>{c.code}</b><div className="swap-muted">{c.name}</div></td>
              <td>{cell(c.lecture)}</td>
              <td>{cell(c.tutorial)}</td>
              <td>{cell(c.lab)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Status = ({value}) => <span className={`swap-status swap-status-${String(value).toLowerCase()}`}>{value}</span>;
const Note = ({kind = 'error', children}) => (
  <div className={`swap-note swap-note-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
);

export default function SwapPage({base, token, user}) {
  const [tab, setTab] = useState('groups');
  const [workflow, setWorkflow] = useState('');
  const [schedule, setSchedule] = useState(null); // my-schedule payload
  const [scheduleError, setScheduleError] = useState('');
  const [open, setOpen] = useState({requests: [], message: ''});
  const [openError, setOpenError] = useState('');
  const [groups, setGroups] = useState({list: [], message: '', error: ''});
  const [mine, setMine] = useState([]);
  const [mineError, setMineError] = useState('');
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const [flash, setFlash] = useState(null); // {kind, text}

  const load = useCallback(async () => {
    setLoading(true);
    // Each part loads on its own so one failure (e.g. deadline passed) does not hide the rest.
    const userRef = user?.studentId || user?.email || user?.id || '';
    const [sch, opn, min, prof, grp] = await Promise.allSettled([
      api(base, token, '/api/schedule-swap/my-schedule'),
      api(base, token, '/api/schedule-swap/requests/open'),
      api(base, token, '/api/schedule-swap/requests/mine'),
      api(base, token, '/api/auth/profile'),
      api(base, token, `/api/schedule-swap/groups?userId=${encodeURIComponent(userRef)}`),
    ]);
    if (sch.status === 'fulfilled') { setSchedule(sch.value); setScheduleError(''); }
    else { setSchedule(null); setScheduleError(sch.reason.message); }
    if (opn.status === 'fulfilled') { setOpen({requests: opn.value.requests || [], message: opn.value.message || ''}); setOpenError(''); }
    else { setOpen({requests: [], message: ''}); setOpenError(opn.reason.message); }
    if (min.status === 'fulfilled') { setMine(min.value.requests || []); setMineError(''); }
    else { setMine([]); setMineError(min.reason.message); }
    if (grp.status === 'fulfilled') setGroups({list: grp.value.groups || [], message: grp.value.message || '', error: ''});
    else setGroups({list: [], message: '', error: grp.reason.message});
    if (prof.status === 'fulfilled') setWorkflow(prof.value.workflowStatus || '');
    setLoading(false);
  }, [base, token, user]);

  useEffect(() => { load(); }, [load]);

  const activeRequest = mine.find((r) => r.role === 'requester' && r.status === 'Open') || null;

  async function run(key, work, okText) {
    setBusy(key);
    setFlash(null);
    try {
      await work();
      setFlash({kind: 'success', text: okText});
      setPicked([]);
    } catch (err) {
      setFlash({kind: 'error', text: err.message});
    } finally {
      setBusy('');
      await load(); // the server has already moved the workflow; show it
    }
  }

  const submit = () =>
    run('submit', () => api(base, token, '/api/schedule-swap/requests', {method: 'POST', body: JSON.stringify({desiredGroups: picked})}),
      'Swap request submitted. Your workflow status is now “Swap Request Open”.');
  const withdraw = (id) =>
    run(`w${id}`, () => api(base, token, `/api/schedule-swap/requests/${id}/withdraw`, {method: 'PATCH'}),
      'Swap request withdrawn.');
  const complete = (r) => {
    if (!window.confirm(`Swap into group ${r.currentGroup}? Your whole schedule will be exchanged and this cannot be undone.`)) return;
    return run(`c${r.id}`, () => api(base, token, `/api/schedule-swap/requests/${r.id}/complete`, {method: 'POST'}),
      'Swap completed. You are now in the new group and your schedule was updated.');
  };

  const toggle = (g) => setPicked((old) => (old.includes(g) ? old.filter((x) => x !== g) : [...old, g]));

  return (
    <section className="swap-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Schedule swap</div>
          <h1>Schedule swap</h1>
          <p>Ask to move to another group, or take over a classmate’s request. The whole schedule moves together.</p>
        </div>
        <div className="swap-head-side">
          {workflow && <div className="swap-workflow"><span>Workflow status</span><b>{workflow}</b></div>}
        </div>
      </div>

      <div className="swap-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`swap-tab ${tab === t.id ? 'is-active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'open' && open.requests.length > 0 && <i className="swap-count">{open.requests.length}</i>}
          </button>
        ))}
      </div>

      {flash && <Note kind={flash.kind}>{flash.text}</Note>}
      {loading && !schedule && !mine.length && <div className="swap-empty">Loading…</div>}

      {/* ---------------- tab 1: request ---------------- */}
      {tab === 'request' && (
        <div className="swap-panel">
          {scheduleError && <Note>{scheduleError}</Note>}
          {schedule && (
            <>
              <div className="swap-facts">
                <div><span>Current group</span><b>{schedule.currentGroup}</b></div>
                <div><span>Term</span><b>{schedule.term} {schedule.academicYear}</b></div>
                <div><span>Swap deadline</span><b>{fmtDate(schedule.swapDeadline)}</b></div>
              </div>
              <h2>Your current schedule</h2>
              <p className="swap-muted">Filled in from your processed schedule. You can’t edit it.</p>
              <ScheduleTable courses={schedule.courses} />

              {activeRequest ? (
                <div className="swap-card">
                  <h2>You have an open request</h2>
                  <p>You asked to move from group <b>{activeRequest.currentGroup}</b> to
                    {' '}<b>{(activeRequest.desiredGroups || []).join(', ')}</b>. You can have only one open request at a time.</p>
                  <button type="button" className="swap-btn swap-btn-danger" disabled={busy === `w${activeRequest.id}`}
                    onClick={() => withdraw(activeRequest.id)}>Withdraw this request</button>
                </div>
              ) : (
                <div className="swap-card">
                  <h2>Choose your desired groups</h2>
                  {schedule.eligibleGroups.length ? (
                    <>
                      <p className="swap-muted">Tick one or more groups that have exactly the same subjects as you.</p>
                      <div className="swap-choices">
                        {schedule.eligibleGroups.map((g) => (
                          <label key={g} className={`swap-choice ${picked.includes(g) ? 'is-picked' : ''}`}>
                            <input type="checkbox" checked={picked.includes(g)} onChange={() => toggle(g)} /> Group {g}
                          </label>
                        ))}
                      </div>
                      <button type="button" className="swap-btn swap-btn-primary" disabled={!picked.length || busy === 'submit'} onClick={submit}>
                        Submit swap request{picked.length ? ` (${picked.length})` : ''}
                      </button>
                    </>
                  ) : (
                    <p className="swap-muted">No other group has exactly your subjects, so there is nobody to swap with.</p>
                  )}
                </div>
              )}

              {!activeRequest && [...picked].sort((x, y) => Number(x) - Number(y)).map((g) => {
                const info = groups.list.find((x) => String(x.groupNumber) === String(g));
                return (
                  <div key={g} className="swap-card">
                    <header>
                      <div>
                        <h2>Group {g} schedule</h2>
                        <p className="swap-muted">
                          {info ? [info.major, info.semester ? `Semester ${info.semester}` : ''].filter(Boolean).join(' · ') : 'This is how your week would look in this group.'}
                        </p>
                      </div>
                      <button type="button" className="swap-btn" onClick={() => toggle(g)}>Remove</button>
                    </header>
                    {info
                      ? <ScheduleTable courses={info.courses} />
                      : <p className="swap-muted">{groups.error || 'The schedule of this group is not available right now.'}</p>}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* ---------------- tab: eligible destination groups ---------------- */}
      {tab === 'groups' && (
        <div className="swap-panel">
          <p className="swap-muted">Groups that have exactly the same registered subjects as you. The swap deadline applies.</p>
          {groups.error && <Note>{groups.error}</Note>}
          {!groups.error && !groups.list.length && <div className="swap-empty">{groups.message || 'No eligible groups to swap to.'}</div>}
          {groups.list.map((g) => {
            const asList = (s) => (s ? [s] : []);
            const courses = (g.courses || []).map((c) => ({...c, lecture: asList(c.lecture), tutorial: asList(c.tutorial), lab: asList(c.lab)}));
            const canPick = !activeRequest && schedule?.eligibleGroups?.includes(String(g.groupNumber));
            return (
              <article key={g.groupNumber} className="swap-card">
                <header>
                  <div>
                    <h2>Group {g.groupNumber}</h2>
                    <p className="swap-muted">{[g.major, g.semester ? `Semester ${g.semester}` : ''].filter(Boolean).join(' · ')}</p>
                  </div>
                  {canPick && (
                    <button type="button" className="swap-btn swap-btn-primary"
                      onClick={() => { setPicked([String(g.groupNumber)]); setTab('request'); }}>Choose this group</button>
                  )}
                </header>
                <ScheduleTable courses={courses} />
              </article>
            );
          })}
        </div>
      )}

      {/* ---------------- tab 2: open requests ---------------- */}
      {tab === 'open' && (
        <div className="swap-panel">
          {openError && <Note>{openError}</Note>}
          {!openError && !open.requests.length && <div className="swap-empty">{open.message || 'There are no open swap requests you can complete.'}</div>}
          {open.requests.map((r) => (
            <article key={r.id} className="swap-card">
              <header>
                <div>
                  <h2>Move into group {r.currentGroup}</h2>
                  <p className="swap-muted">The requester wants {(r.desiredGroups || []).join(', ')} · submitted {fmtDate(r.submittedAt)}. Their identity stays private.</p>
                </div>
                <button type="button" className="swap-btn swap-btn-primary" disabled={busy === `c${r.id}`} onClick={() => complete(r)}>
                  Complete swap
                </button>
              </header>
              <ScheduleTable courses={r.schedule} />
            </article>
          ))}
        </div>
      )}

      {/* ---------------- tab 3: my requests ---------------- */}
      {tab === 'mine' && (
        <div className="swap-panel">
          {mineError && <Note>{mineError}</Note>}
          {!mineError && !mine.length && <div className="swap-empty">You have no swap requests.</div>}
          {mine.map((r) => (
            <article key={`${r.id}-${r.role}`} className="swap-card">
              <header>
                <div>
                  <h2>
                    {r.role === 'completer' ? 'Request you completed' : 'Request you submitted'} <Status value={r.status} />
                  </h2>
                  <p className="swap-muted">
                    {r.term} {r.academicYear} · group {r.currentGroup}
                    {r.role === 'requester' && r.desiredGroups?.length ? ` → wanted ${r.desiredGroups.join(', ')}` : ''}
                    {r.newGroup ? ` · now in group ${r.newGroup}` : ''}
                  </p>
                  <p className="swap-muted">
                    {r.submittedAt ? `Submitted ${fmtDate(r.submittedAt)}` : ''}
                    {r.completedAt ? ` · Completed ${fmtDate(r.completedAt)}` : ''}
                    {r.withdrawnAt ? ` · Withdrawn ${fmtDate(r.withdrawnAt)}` : ''}
                    {r.expiredAt ? ` · Expired ${fmtDate(r.expiredAt)}` : ''}
                  </p>
                </div>
                {r.role === 'requester' && r.status === 'Open' && (
                  <button type="button" className="swap-btn swap-btn-danger" disabled={busy === `w${r.id}`} onClick={() => withdraw(r.id)}>Withdraw</button>
                )}
              </header>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
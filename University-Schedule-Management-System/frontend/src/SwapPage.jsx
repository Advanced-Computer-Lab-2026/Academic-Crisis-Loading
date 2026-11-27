import {useCallback, useEffect, useId, useRef, useState} from 'react';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import './schedule-swap.css';

const TABS = [
  {id: 'groups', label: 'Find a group'},
  {id: 'open', label: 'Open requests'},
  {id: 'mine', label: 'My requests'},
];

const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium', timeStyle: 'short'}).format(d);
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

const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const asSessions = value => Array.isArray(value) ? value : value ? [value] : [];

function SwapTimetable({courses, label = 'Weekly timetable'}) {
  if (!courses?.length) return <p className="swap-muted">No assigned sessions.</p>;
  const week = WEEK_DAYS.map(day => ({day, sessions: []}));
  courses.forEach(course => {
    ['lecture', 'tutorial', 'lab'].forEach(type => {
      asSessions(course[type]).forEach(meeting => {
        const dayName = String(meeting.day || 'Unassigned day').trim();
        let day = week.find(item => item.day.toLowerCase() === dayName.toLowerCase());
        if (!day) {
          day = {day: dayName, sessions: []};
          week.push(day);
        }
        day.sessions.push({...meeting, type, courseCode: course.code, courseName: course.name});
      });
    });
  });
  week.forEach(day => day.sessions.sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || ''))));
  return <WeeklyTimetable week={week} label={label} showTimeHint={false} />;
}

function ScheduleDropdown({title, courses, label}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();

  return <section className="swap-schedule-dropdown">
    <button type="button" className="swap-schedule-toggle" aria-expanded={expanded} aria-controls={contentId}
      onClick={() => setExpanded(value => !value)}>
      <span>{title}</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <div id={contentId} className="swap-schedule-content" hidden={!expanded}>
      {expanded && <>
        <SwapTimetable courses={courses} label={label} />
      </>}
    </div>
  </section>;
}

function GroupScheduleDialog({group, onClose, canChoose, busy, onChoose, selected}) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    dialog.querySelector('button')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  function keepFocus(event) {
    if (event.key !== 'Tab') return;
    const controls = dialogRef.current.querySelectorAll('button:not(:disabled), [tabindex="0"]');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return <dialog ref={dialogRef} className="swap-schedule-dialog" aria-labelledby={titleId}
    onKeyDown={keepFocus} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="swap-schedule-header">
      <div>
        <span>Schedule swap</span>
        <h2 id={titleId}>{group.isCurrent ? 'Your current schedule' : `Group ${group.groupNumber} schedule`}</h2>
        <p>{[group.isCurrent ? `Group ${group.groupNumber}` : group.major, group.semester ? `Semester ${group.semester}` : '', group.term, group.academicYear].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" className="swap-schedule-close" aria-label="Close group schedule" onClick={onClose}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </header>
    <div className="swap-schedule-body">
      <SwapTimetable courses={group.courses} label={`Group ${group.groupNumber} weekly timetable`} />
    </div>
    {canChoose && <footer className="swap-schedule-actions">
      <button type="button" className="swap-btn swap-btn-primary" disabled={busy} onClick={() => onChoose(group.groupNumber)}>{selected ? 'Remove this group' : 'Choose this group'}</button>
    </footer>}
  </dialog>;
}

const Status = ({value}) => <span className={`swap-status swap-status-${String(value).toLowerCase()}`}>{value}</span>;
const Note = ({kind = 'error', children}) => (
  <div className={`swap-note swap-note-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
);

export default function SwapPage({base, token, user, embedded = false}) {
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
  const [confirmation, setConfirmation] = useState(null);
  const [viewingGroup, setViewingGroup] = useState(null);
  const busyRef = useRef(false);
  const dismissFlash = useCallback(() => setFlash(null), []);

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
  const hasOpenRequest = Boolean(activeRequest || schedule?.activeRequestId);
  const canChooseGroup = groupNumber => !hasOpenRequest && schedule?.eligibleGroups?.some(value => String(value) === String(groupNumber));

  async function run(key, work, okText) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    setFlash(null);
    try {
      await work();
      setPicked([]);
      await load();
      if (key === 'submit') setTab('mine');
      setFlash({kind: 'success', text: okText});
    } catch (err) {
      setFlash({kind: 'error', text: err.message});
    } finally {
      busyRef.current = false;
      setBusy('');
    }
  }

  function ask(message, execute) {
    if (busyRef.current || loading) return;
    setFlash(null);
    setConfirmation({message, execute});
  }

  function confirmAction() {
    const action = confirmation;
    setConfirmation(null);
    action?.execute();
  }

  const submit = () => {
    if (!picked.length) return;
    const desiredGroups = [...picked];
    ask(
      `Are you sure you want to submit a swap request from group ${schedule.currentGroup} to ${desiredGroups.length === 1 ? 'group' : 'groups'} ${desiredGroups.join(', ')}?`,
      () => run('submit', () => api(base, token, '/api/schedule-swap/requests', {method: 'POST', body: JSON.stringify({desiredGroups})}),
        'Swap request submitted successfully.')
    );
  };

  const withdraw = id => ask(
    'Are you sure you want to withdraw this swap request?',
    () => run(`w${id}`, () => api(base, token, `/api/schedule-swap/requests/${id}/withdraw`, {method: 'PATCH'}),
      'Swap request withdrawn successfully.')
  );

  const complete = request => ask(
    `Are you sure you want to complete this swap and move into group ${request.currentGroup}? Your whole schedule will be exchanged and this cannot be undone.`,
    () => run(`c${request.id}`, () => api(base, token, `/api/schedule-swap/requests/${request.id}/complete`, {method: 'POST'}),
      `Swap completed successfully. Your schedule is now assigned to group ${request.currentGroup}.`)
  );

  function toggle(group) {
    const value = String(group);
    const removing = picked.includes(value);
    ask(
      removing
        ? `Are you sure you want to remove group ${value} from your desired groups?`
        : `Are you sure you want to add group ${value} to your desired groups?`,
      () => {
        setPicked(current => removing ? current.filter(item => item !== value) : [...new Set([...current, value])]);
        setFlash({kind: 'success', text: `Group ${value} ${removing ? 'removed from' : 'added to'} your desired groups.`});
      }
    );
  }

  function chooseGroup(group) {
    const value = String(group);
    const removing = picked.includes(value);
    ask(
      removing ? `Are you sure you want to remove group ${value} from your desired groups?` : `Are you sure you want to add group ${value} to your desired groups?`,
      () => {
        setPicked(current => removing ? current.filter(item => item !== value) : [...new Set([...current, value])]);
        setViewingGroup(null);
        setFlash({kind: 'success', text: `Group ${value} ${removing ? 'removed from' : 'added to'} your desired groups.`});
      }
    );
  }

  const eligibleGroups = (schedule?.eligibleGroups || []).map(group => {
    const details = groups.list.find(item => String(item.groupNumber) === String(group));
    const summary = schedule?.eligibleGroupDetails?.find(item => String(item.groupNumber) === String(group));
    return details || summary || {groupNumber: group};
  });

  function selectAllGroups() {
    ask('Are you sure you want to select all eligible groups?', () => {
      setPicked(eligibleGroups.map(group => String(group.groupNumber)));
      setFlash({kind: 'success', text: 'All eligible groups selected.'});
    });
  }

  function clearSelection() {
    ask('Are you sure you want to clear your selected groups?', () => {
      setPicked([]);
      setFlash({kind: 'success', text: 'Selected groups cleared.'});
    });
  }

  return (
    <section className="swap-page">
      {!embedded && <div className="feature-view-head"><div><div className="breadcrumb">University services <span>›</span> Schedule swap</div><h1>Schedule swap</h1></div></div>}

      {(workflow || schedule?.swapDeadline) && <section className="swap-workflow-banner" aria-label="Swap workflow status">
        {workflow && <div className="swap-workflow-summary"><span className="swap-workflow-icon" aria-hidden="true">{workflow.toLowerCase().includes('complete') ? '✓' : 'i'}</span><div><span>Workflow status</span><b>{workflow}</b></div></div>}
        {schedule?.swapDeadline && <span className="swap-deadline">Swap deadline: {fmtDate(schedule.swapDeadline)}</span>}
      </section>}

      <div className="swap-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`swap-tab ${tab === t.id ? 'is-active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'groups' && !loading && <i className="swap-count">{schedule ? eligibleGroups.length : groups.list.length}</i>}
            {t.id === 'open' && <i className="swap-count">{open.requests.length}</i>}
            {t.id === 'mine' && <i className="swap-count">{mine.length}</i>}
          </button>
        ))}
      </div>

      {flash?.kind === 'success' && <LoginSuccessToast message={flash.text} onDismiss={dismissFlash} dismissLabel="Dismiss swap notification" topLayer />}
      {flash?.kind === 'error' && <ErrorDialog message={flash.text} onClose={dismissFlash} />}
      {busy && <div className="swap-action-progress" role="status">{busy === 'submit' ? 'Submitting swap request…' : busy.startsWith('w') ? 'Withdrawing swap request…' : 'Completing schedule swap…'}</div>}
      {loading && !schedule && !mine.length && <ListSkeleton label="Loading…" />}

      {/* ---------------- tab: eligible destination groups ---------------- */}
      {tab === 'groups' && (
        <div className="swap-panel swap-find-panel">
          {scheduleError && <Note>{scheduleError}</Note>}
          {groups.error && groups.error !== scheduleError && <Note>{groups.error}</Note>}
          {schedule && <>
            <div className="swap-current-banner">
              <span className="swap-current-group" aria-hidden="true">{schedule.currentGroup}</span>
              <div><small>You are in</small><h2>Group {schedule.currentGroup}</h2></div>
              <button type="button" className="swap-btn swap-current-view" aria-haspopup="dialog" onClick={() => setViewingGroup({groupNumber: schedule.currentGroup, courses: schedule.courses, term: schedule.term, academicYear: schedule.academicYear, isCurrent: true})}>View my schedule <span aria-hidden="true">↗</span></button>
            </div>

            {hasOpenRequest ? <div className="swap-card swap-existing-request">
              <h2>You have an open request</h2>
              <div className="swap-open-request-row"><p>{activeRequest ? <>You asked to move from group <b>{activeRequest.currentGroup}</b> to <b>{(activeRequest.desiredGroups || []).join(', ')}</b>. </> : null}You can have only one open request at a time.</p>
                {activeRequest ? <button type="button" className="swap-btn swap-btn-danger" disabled={Boolean(busy) || loading} onClick={() => withdraw(activeRequest.id)}>Withdraw this request</button> : <button type="button" className="swap-btn" onClick={() => setTab('mine')}>View my requests</button>}</div>
            </div> : null}

            <div className="swap-find-heading"><div><h2>Groups you can move to</h2><p>Choose one or more eligible groups.</p></div>
              {!hasOpenRequest && eligibleGroups.length > 1 && <button type="button" className="swap-select-all" disabled={Boolean(busy) || loading || picked.length === eligibleGroups.length} onClick={selectAllGroups}>Select all</button>}
            </div>
            {!loading && !eligibleGroups.length && <div className="swap-empty">{groups.message || 'No other group has exactly your subjects, so there is nobody to swap with.'}</div>}
            <div className="swap-group-grid">{eligibleGroups.map(g => {
              const value = String(g.groupNumber);
              const selected = picked.includes(value);
              const detailsAvailable = groups.list.some(item => String(item.groupNumber) === value);
              return <article key={value} className={`swap-group-card${selected ? ' is-selected' : ''}`}>
                <label className="swap-group-select">
                  <span className="swap-group-badge" aria-hidden="true">{value}</span>
                  <span className="swap-group-copy"><b>Group {value}</b><small>{[g.major, g.semester ? `Semester ${g.semester}` : ''].filter(Boolean).join(' · ')}</small></span>
                  <input type="checkbox" checked={selected} disabled={hasOpenRequest || Boolean(busy) || loading} onChange={() => toggle(value)} aria-label={`Select group ${value}`} />
                </label>
                <div className="swap-group-card-footer"><button type="button" className="swap-btn" aria-haspopup="dialog" disabled={!detailsAvailable} onClick={() => setViewingGroup(g)}>View schedule <span aria-hidden="true">↗</span></button><span>{selected ? 'Selected' : hasOpenRequest ? '' : 'Select group'}</span></div>
              </article>;
            })}</div>
            {!hasOpenRequest && eligibleGroups.length > 0 && <div className="swap-selection-bar">
              <div className="swap-selection-summary"><span>Your swap</span><b>{schedule.currentGroup}</b><span aria-hidden="true">→</span>{picked.length ? picked.map(group => <b key={group} className="is-selected">{group}</b>) : <span>No groups selected</span>}</div>
              <div className="swap-selection-actions"><button type="button" className="swap-select-all" disabled={!picked.length || Boolean(busy) || loading} onClick={clearSelection}>Clear</button><button type="button" className="swap-btn swap-btn-primary" disabled={!picked.length || Boolean(busy) || loading} onClick={submit}>Submit swap request</button></div>
            </div>}
          </>}
          {!schedule && groups.list.length > 0 && <div className="swap-group-grid">{groups.list.map(group => <article key={group.groupNumber} className="swap-group-card">
            <div className="swap-group-select"><span className="swap-group-badge" aria-hidden="true">{group.groupNumber}</span><span className="swap-group-copy"><b>Group {group.groupNumber}</b><small>{[group.major, group.semester ? `Semester ${group.semester}` : ''].filter(Boolean).join(' · ')}</small></span></div>
            <div className="swap-group-card-footer"><button type="button" className="swap-btn" aria-haspopup="dialog" onClick={() => setViewingGroup(group)}>View schedule <span aria-hidden="true">↗</span></button></div>
          </article>)}</div>}
        </div>
      )}

      {/* ---------------- tab 2: open requests ---------------- */}
      {tab === 'open' && (
        <div className="swap-panel">
          {openError && <Note>{openError}</Note>}
          {!loading && !openError && !open.requests.length && <div className="swap-open-empty" role="status">
            <span className="swap-open-empty-icon" aria-hidden="true"><svg width="48" height="48" viewBox="0 0 48 48" fill="none"><rect x="8" y="7" width="17" height="19" rx="5" fill="currentColor"/><rect x="25" y="15" width="17" height="19" rx="5" fill="currentColor" opacity=".4"/><path d="M17 38h18m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
            <h2>There are no open swap requests you can complete</h2>
            <p>When an eligible student requests {schedule?.currentGroup ? `group ${schedule.currentGroup}` : 'your group'}, their request will appear here.</p>
          </div>}
          {open.requests.map((r) => (
            <article key={r.id} className="swap-card">
              <header>
                <div>
                  <h2>Move into group {r.currentGroup}</h2>
                  <p className="swap-muted">The requester wants {(r.desiredGroups || []).join(', ')} · submitted {fmtDate(r.submittedAt)}. Their identity stays private.</p>
                </div>
                <button type="button" className="swap-btn swap-btn-primary" disabled={Boolean(busy) || loading} onClick={() => complete(r)}>
                  Complete swap
                </button>
              </header>
              <ScheduleDropdown title={`View group ${r.currentGroup} schedule`} courses={r.schedule} label={`Group ${r.currentGroup} weekly timetable`} />
            </article>
          ))}
        </div>
      )}

      {/* ---------------- tab 3: my requests ---------------- */}
      {tab === 'mine' && (
        <div className="swap-panel">
          {mineError && <Note>{mineError}</Note>}
          {!loading && !mineError && !mine.length && <div className="swap-empty">You have no swap requests.</div>}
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
                    {/* An expired request stores its end date as withdrawnAt: label it by its status. */}
                    {r.status === 'Expired'
                      ? (r.expiredAt || r.withdrawnAt ? ` · Expired ${fmtDate(r.expiredAt || r.withdrawnAt)}` : '')
                      : r.withdrawnAt ? ` · Withdrawn ${fmtDate(r.withdrawnAt)}` : ''}
                  </p>
                </div>
                {r.role === 'requester' && r.status === 'Open' && (
                  <button type="button" className="swap-btn swap-btn-danger" disabled={Boolean(busy) || loading} onClick={() => withdraw(r.id)}>Withdraw</button>
                )}
              </header>
            </article>
          ))}
        </div>
      )}
      {viewingGroup && <GroupScheduleDialog key={viewingGroup.groupNumber} group={viewingGroup}
        canChoose={!viewingGroup.isCurrent && canChooseGroup(viewingGroup.groupNumber)} busy={Boolean(busy) || loading}
        selected={picked.includes(String(viewingGroup.groupNumber))} onChoose={chooseGroup} onClose={() => setViewingGroup(null)} />}
      {confirmation && <AccountStatusConfirmation
        message={confirmation.message}
        onConfirm={confirmAction}
        onCancel={() => setConfirmation(null)}
        dismissLabel="Close swap confirmation"
        className="swap-confirmation"
      />}
    </section>
  );
}

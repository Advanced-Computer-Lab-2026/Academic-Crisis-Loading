import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestLeave, setLeaveGuard } from './leaveGuard.js';
import { createPortal } from 'react-dom';
import { Directory, PageHead } from './Enhanced.jsx';
import SearchBar from './SearchBar.jsx';
import BulkScheduleAssistant from './BulkScheduleAssistant.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import './schedule-planner.css';

/*
 * Schedule planner (advisor): a guided way to build an advising student's schedule.
 * Same backend as the Schedule builder (/api/advising-schedules); only the interface is new.
 *   Courses  -> Req 63 (mandatory first), 70 eligible courses, 71 add, 72 remove, 73 credit hours
 *   Slots    -> Req 75 groups with seats, 76 assign, 77 change, 78 remove
 *   Review   -> Req 79 validation, 80 ready for review, 81 process, 82 reopen with a reason
 *   Save     -> Req 74 save an incomplete draft and continue later
 */
const API = '/api/advising-schedules';
const AGENT_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGENT_URL) || 'http://localhost:5174';
const enc = encodeURIComponent;
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['lecture', 'tutorial', 'lab'];
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const nameOf = s => s?.fullName || s?.name || 'Student';
const scheduleStatusLabel = (status, message = '') => {
  const value = String(status || '');
  if (/ready/i.test(value) || /\bready for (?:student )?review\b/i.test(message)) return 'Ready for review';
  if (/process/i.test(value) || /\bprocessed\b/i.test(message)) return 'Processed';
  return 'Draft';
};
const when = v => (v ? new Date(v).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const day = v => (v ? new Date(v).toLocaleDateString([], { dateStyle: 'medium' }) : '—');
const STEPS = [['courses', 'Courses', 'Choose what the student takes'], ['slots', 'Slots', 'Pick a group for every class'], ['review', 'Review & publish', 'Check, then share with the student']];
// Which step fixes a validation issue.
const STEP_FOR_ISSUE = { MISSING_SLOT: 'slots', CAPACITY_EXCEEDED: 'slots', TIMETABLE_CLASH: 'slots' };

const PATHS = {
  back: 'M19 12H5m0 0 7 7m-7-7 7-7', plus: 'M12 5v14M5 12h14', check: 'm5 12.5 4.5 4.5L19 7.5', x: 'm6 6 12 12M18 6 6 18',
  search: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6zM16 16l4.5 4.5', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  alert: 'M12 3 2 20h20zM12 10v4M12 17h.01', lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3', star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4', seat: 'M7 13V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v7M5 13h14v4H5zM7 17v3M17 17v3',
  send: 'M4 12 20 4l-6 16-3-7zM11 13l9-9', undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01', arrow: 'M5 12h14M13 6l6 6-6 6', chevron: 'm6 9 6 6 6-6'
};
const Icon = ({ name, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;

async function request(base, token, method, path, body) {
  const response = await fetch(`${String(base || '').replace(/\/$/, '')}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = Error(data.message || data.error || 'Request failed');
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

// A confirmation with a clear action name, and an optional reason field (reopen).
function PlannerDialog({ dialog, busy, onCancel }) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; el?.showModal(); return () => el?.open && el.close(); }, []);
  const reasonError = dialog.reason && reason.trim().length < 3 ? 'Give a reason of at least 3 characters.' : '';
  return createPortal(<dialog ref={ref} className="sp-dialog" aria-labelledby="sp-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }}>
    <form method="dialog" onSubmit={e => { e.preventDefault(); setTouched(true); if (reasonError || busy) return; dialog.onConfirm(reason.trim()); }}>
      <span className={`sp-dialog-icon is-${dialog.tone || 'violet'}`}><Icon name={dialog.icon || 'info'} size={22} /></span>
      <h2 id="sp-dialog-title">{dialog.title}</h2>
      <p>{dialog.message}</p>
      {dialog.reason && <label className="sp-field"><span>Reason <i>required</i></span>
        <textarea rows={3} maxLength={500} autoFocus value={reason} onChange={e => setReason(e.target.value)} placeholder={dialog.reasonPlaceholder} aria-invalid={Boolean(touched && reasonError)} />
        {touched && reasonError ? <small className="sp-field-error" role="alert">{reasonError}</small> : <small>{reason.length} / 500 · the student is told this reason</small>}
      </label>}
      <div className="sp-dialog-actions">
        <button type="button" className="sp-btn is-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className={`sp-btn ${dialog.tone === 'red' ? 'is-danger' : 'is-primary'}`} disabled={busy}>{busy ? 'Working…' : dialog.confirm}</button>
      </div>
    </form>
  </dialog>, document.body);
}

// Asked when leaving a schedule with unsaved changes: Save, Discard (undo them) or Cancel / ×.
function LeaveDialog({ changes, failed, busy, onSave, onDiscard, onCancel, onLeaveAnyway }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; el?.showModal(); return () => el?.open && el.close(); }, []);
  const kept = changes.filter(c => c.irreversible);
  const shown = changes.slice(-6).reverse();
  return createPortal(<dialog ref={ref} className="sp-dialog sp-leave" aria-labelledby="sp-leave-title" onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }}>
    <div className="sp-leave-body">
      <button type="button" className="sp-icon-btn sp-leave-x" aria-label="Close and stay on this page" disabled={busy} onClick={onCancel}><Icon name="x" /></button>
      <span className="sp-dialog-icon"><Icon name="save" size={22} /></span>
      <h2 id="sp-leave-title">{failed ? 'Some changes could not be undone' : 'Do you want to save changes?'}</h2>
      {failed ? <>
        <p>These changes are still in the schedule:</p>
        <ul className="sp-leave-list is-failed">{failed.map(f => <li key={f}>{f}</li>)}</ul>
        <p>You can stay and fix them, or leave the schedule as it is now.</p>
      </> : <>
        <p>You made {changes.length} change{changes.length === 1 ? '' : 's'} since the draft was last saved.</p>
        <ul className="sp-leave-list">{shown.map((c, i) => <li key={i}>{c.label}</li>)}{changes.length > shown.length && <li className="is-more">and {changes.length - shown.length} more</li>}</ul>
        {kept.length > 0 && <p className="sp-note is-warn"><Icon name="info" size={16} />Discard can’t undo {kept.map(c => c.label.charAt(0).toLowerCase() + c.label.slice(1)).join('; ')}. {kept.length === 1 ? 'It stays' : 'They stay'} in the schedule.</p>}
      </>}
      <div className="sp-dialog-actions">
        <button type="button" className="sp-btn is-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        {failed ? <button type="button" className="sp-btn is-danger-outline" disabled={busy} onClick={onLeaveAnyway}>Leave anyway</button>
          : <button type="button" className="sp-btn is-danger-outline" disabled={busy} onClick={onDiscard}>{busy ? 'Working…' : 'Discard'}</button>}
        <button type="button" className="sp-btn is-primary" autoFocus disabled={busy} onClick={onSave}><Icon name="save" />{busy ? 'Working…' : 'Save'}</button>
      </div>
    </div>
  </dialog>, document.body);
}

function HoursMeter({ hours, compact = false }) {
  if (!hours) return null;
  const total = hours.totalAllowedHours || 0;
  const selected = hours.selectedHours || 0;
  const pct = total ? Math.min(100, (selected / total) * 100) : 0;
  const mandatoryPct = total ? Math.min(100, ((hours.mandatoryHours || 0) / total) * 100) : 0;
  const over = hours.overLimitBy > 0;
  return <div className={`sp-hours${compact ? ' is-compact' : ''}${over ? ' is-over' : ''}`} aria-label={`${selected} of ${total} credit hours selected`}>
    <div className="sp-hours-top"><span><b>{selected}</b> / {total} credit hours</span><small>{over ? `${hours.overLimitBy} h over the limit` : `${hours.remainingHours} h left`}</small></div>
    <div className="sp-hours-bar" aria-hidden="true"><i className="is-mandatory" style={{ width: `${mandatoryPct}%` }} /><i style={{ width: `${Math.max(0, pct - mandatoryPct)}%`, left: `${mandatoryPct}%` }} /></div>
    {!compact && <div className="sp-hours-legend">
      <span><i className="is-mandatory" />Mandatory {hours.mandatoryHours || 0} h</span>
      <span><i />Extra {hours.nonMandatoryHours || 0} h</span>
      <span>Allowed {hours.allowedHours} h{hours.extraHoursApproved ? ` + ${hours.extraHoursApproved} h extra` : ''}</span>
    </div>}
  </div>;
}

function Preferences({ prefs }) {
  const [open, setOpen] = useState(false);
  if (!prefs) return null;
  const p = prefs.preferences || {};
  const rows = [
    ['Preferred days', (p.preferredDays || []).map(x => x.day)],
    ['Avoided days', (p.avoidedDays || []).map(x => x.day)],
    ['Days off wanted', (p.desiredDaysOff || []).map(x => x.day)],
    ['Preferred times', (p.preferredTimeRanges || []).map(x => `${x.day} ${x.start}–${x.end}`)],
    ['Avoided times', (p.avoidedTimeRanges || []).map(x => `${x.day} ${x.start}–${x.end}`)],
    ['Preferred groups', (p.preferredGroups || []).map(x => `${x.courseCode ? `${x.courseCode} ` : ''}group ${x.group}`)]
  ].filter(([, v]) => v.length);
  return <section className={`sp-prefs${open ? ' is-open' : ''}`}>
    <button type="button" className="sp-prefs-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)} disabled={!prefs.hasSubmitted}>
      <Icon name="heart" /><span><b>Student’s preferences</b><small>{prefs.hasSubmitted ? 'Satisfy them when you can; academic rules come first.' : 'The student has not submitted any preferences.'}</small></span>
      {prefs.hasSubmitted && (p.updatedAt || p.submittedAt) && <span className="sp-prefs-updated" title="When the student last submitted or updated these preferences"><Icon name="clock" size={14} />Last updated {new Date(p.updatedAt || p.submittedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>}
      {prefs.hasSubmitted && <Icon name="chevron" />}
    </button>
    {open && <div className="sp-prefs-body">
      {rows.length ? <dl>{rows.map(([label, values]) => <div key={label}><dt>{label}</dt><dd>{values.map(v => <span key={v}>{v}</span>)}</dd></div>)}</dl> : <p>No specific days, times or groups were given.</p>}
      {p.note && <blockquote>{p.note}</blockquote>}
    </div>}
  </section>;
}

function WeekPreview({ courses }) {
  const byDay = Object.fromEntries(DAYS.map(d => [d, []]));
  for (const c of courses || []) for (const type of TYPES) for (const m of c.meetings?.[type] || []) {
    if (byDay[m.day]) byDay[m.day].push({ ...m, type, code: c.courseCode });
  }
  for (const d of DAYS) byDay[d].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  const total = DAYS.reduce((n, d) => n + byDay[d].length, 0);
  return <section className="sp-week" aria-label="Week preview">
    <header><h3>Week preview</h3><small>{total ? `${total} class${total === 1 ? '' : 'es'} placed` : 'Assigned classes appear here'}</small></header>
    <div className="sp-week-grid">{DAYS.map(d => <div key={d} className={byDay[d].length ? '' : 'is-free'}>
      <b>{d.slice(0, 3)}</b>
      {byDay[d].length ? byDay[d].map((m, i) => <span key={i} className={`sp-week-item is-${m.type}`} title={`${m.code} ${m.type} · ${m.startTime}–${m.endTime}${m.room ? ` · ${m.room}` : ''}`}>
        <em>{m.startTime}</em>{m.code}<small>{cap(m.type)}</small>
      </span>) : <small className="sp-week-free">Free</small>}
    </div>)}</div>
  </section>;
}

// role: an Advisor plans their own advisees; a Coordinator plans any advising student. initialStudent: open this student (id) straight away.
export default function SchedulePlannerPage({ base, token, onOpenSchedule, role = 'advisor', initialStudent = '' }) {
  const coordinator = role === 'coordinator';
  const people = coordinator ? { one: 'student', many: 'advising students', list: 'Advising students', none: 'There are no advising students.' } : { one: 'advisee', many: 'advisees', list: 'Your advisees', none: 'You have no assigned advisees.' };
  const api = useCallback((method, path, body) => request(base, token, method, path, body), [base, token]);

  // ---- notices ----
  const [toast, setToast] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorList, setErrorList] = useState([]);
  const toastTimer = useRef(null);
  const notify = message => { window.clearTimeout(toastTimer.current); setToast({ message, stamp: Date.now() }); toastTimer.current = window.setTimeout(() => setToast(null), 5000); };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // ---- students and their schedules ----
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsError, setStudentsError] = useState('');
  const [query, setQuery] = useState('');
  const [student, setStudent] = useState(null);
  const [drafts, setDrafts] = useState(null);
  const [terms, setTerms] = useState(null);
  const [termsError, setTermsError] = useState('');
  const [bulkTermId, setBulkTermId] = useState('');
  const [bulkSourceStatus, setBulkSourceStatus] = useState('any');
  const [bulkTargetStatus, setBulkTargetStatus] = useState('draft');
  const [newTerm, setNewTerm] = useState('');
  const [bulkJob, setBulkJob] = useState(null);
  const [bulkError, setBulkError] = useState('');
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkControlBusy, setBulkControlBusy] = useState(false);
  const bulkTimer = useRef(null);
  useEffect(() => () => clearTimeout(bulkTimer.current), []);

  // ---- the schedule being planned ----
  const [draft, setDraft] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [step, setStep] = useState('courses');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(null);

  // ---- unsaved changes ----
  // The server keeps every change at once, so "unsaved" means: changed since the last Save draft
  // or publish action. Each change is logged with how to undo it, so Discard can reverse it.
  const [changes, setChanges] = useState([]); // [{ label, undo?: () => Promise, irreversible?: true }]
  const [leave, setLeave] = useState(null);   // { proceed, failed?: [labels] }
  const record = entry => { if (entry) setChanges(list => [...list, entry]); };
  const settle = () => setChanges([]);
  const dirty = changes.length > 0;

  // While there are unsaved changes, leaving through the app asks first; closing the tab asks the browser.
  useEffect(() => {
    if (!draft || !dirty) { setLeaveGuard(null); return undefined; }
    setLeaveGuard(proceed => setLeave({ proceed }));
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => { setLeaveGuard(null); window.removeEventListener('beforeunload', warn); };
  }, [draft, dirty]);

  async function saveAndLeave() {
    setBusy(true);
    try {
      await api('POST', `${API}/students/${enc(student.id)}/save?draftId=${enc(draft.id)}`);
      const proceed = leave.proceed;
      settle(); setLeave(null); notify('Draft saved.');
      proceed();
    } catch (e) { setLeave(null); setErrorMessage(e.message); }
    finally { setBusy(false); }
  }

  // Undoes the logged changes, newest first. What cannot be undone is reported before leaving.
  async function discardAndLeave() {
    setBusy(true);
    const failed = [];
    for (const change of [...changes].reverse()) {
      if (change.irreversible || !change.undo) continue;
      try { await change.undo(); } catch (e) { failed.push(`${change.label}: ${e.message}`); }
    }
    setBusy(false);
    if (failed.length) { setLeave(current => ({ ...current, failed })); return; }
    const proceed = leave.proceed;
    settle(); setLeave(null); notify('Changes discarded.');
    proceed();
  }
  function leaveAnyway() { const proceed = leave.proceed; settle(); setLeave(null); proceed(); }

  const loadStudents = useCallback(async () => {
    setStudentsLoading(true); setStudentsError('');
    try { const data = await api('GET', coordinator ? '/api/advisors/students' : '/api/advisors/students?advisor=me'); setStudents(data.students || []); }
    catch (e) { setStudentsError(e.message); }
    finally { setStudentsLoading(false); }
  }, [api, coordinator]);
  useEffect(() => { loadStudents(); }, [loadStudents]);
  const loadTerms = useCallback(async () => {
    setTermsError('');
    try { const data = await api('GET', '/api/terms'); setTerms(data.terms || []); }
    catch (error) { setTerms([]); setTermsError(error.message); }
  }, [api]);
  useEffect(() => { loadTerms(); }, [loadTerms]);
  const bulkTerms = useMemo(() => (terms || [])
    .filter(term => !term.termEnd || new Date(term.termEnd) >= new Date())
    .sort((a, b) => new Date(a.termStart || 0) - new Date(b.termStart || 0)), [terms]);
  useEffect(() => {
    if (!bulkTerms.length) return;
    if (!bulkTerms.some(term => String(term.id || term._id) === bulkTermId)) {
      setBulkTermId(String(bulkTerms[0].id || bulkTerms[0]._id));
    }
  }, [bulkTerms, bulkTermId]);
  const selectedBulkTerm = bulkTerms.find(term => String(term.id || term._id) === bulkTermId);

  const scheduleMessage = (message, schedule = draft) =>
    `${nameOf(student)} · ${scheduleStatusLabel(schedule?.status || schedule?.phase, message)}: ${message}`;

  const pollBulkJob = useCallback(async jobId => {
    try {
      const response = await fetch(`${AGENT_URL}/agent/jobs/${jobId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || 'Lost the connection to the schedule assistant.');
      setBulkJob(data);
      if (data.done) {
        setBulkRunning(false);
        return;
      }
      bulkTimer.current = setTimeout(() => pollBulkJob(jobId), 1500);
    } catch (error) {
      setBulkRunning(false);
      setBulkError(error.message);
    }
  }, [token]);

  const startBulkJob = useCallback(async (list, targetTerm = selectedBulkTerm, targetStatus = bulkTargetStatus, sourceStatus = bulkSourceStatus) => {
    if (!targetTerm) {
      setBulkError('Choose an available academic term before building schedules.');
      return;
    }
    setBulkError('');
    setBulkRunning(true);
    setBulkJob(null);
    try {
      const response = await fetch(`${AGENT_URL}/agent/build-students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          students: list,
          term: { season: targetTerm.season, academicYear: targetTerm.academicYear },
          sourceStatus,
          targetStatus
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || 'The assistant could not start.');
      notify(list.length === 1 ? `Building ${list[0].name || 'the'} schedule.` : `Building schedules for ${list.length} students.`);
      pollBulkJob(data.jobId);
    } catch (error) {
      setBulkRunning(false);
      setBulkError(error.message === 'Failed to fetch'
        ? 'The assistant is not running. Start it with: cd agent && node --env-file=../server/.env server.mjs'
        : error.message);
    }
  }, [bulkSourceStatus, bulkTargetStatus, pollBulkJob, selectedBulkTerm, token]);

  const controlBulkJob = useCallback(async action => {
    if (!bulkJob?.id) return;
    setBulkControlBusy(true);
    setBulkError('');
    clearTimeout(bulkTimer.current);
    try {
      const response = await fetch(`${AGENT_URL}/agent/jobs/${bulkJob.id}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || `Could not ${action} the build.`);
      if (action === 'pause') setBulkJob(current => ({ ...current, paused: true }));
      if (action === 'resume') setBulkJob(current => ({ ...current, paused: false }));
      if (action === 'cancel') setBulkJob(current => ({ ...current, cancelRequested: true, paused: false }));
      notify(action === 'pause' ? 'Schedule build paused.' : action === 'resume' ? 'Schedule build resumed.' : 'Schedule build canceled. Schedules in progress finish first.');
      pollBulkJob(bulkJob.id);
    } catch (error) {
      setBulkError(error.message);
    } finally {
      setBulkControlBusy(false);
    }
  }, [bulkJob, pollBulkJob, token]);

  const confirmBulkJob = useCallback(async action => {
    if (!bulkJob?.id) return;
    setBulkControlBusy(true);
    setBulkError('');
    try {
      const response = await fetch(`${AGENT_URL}/agent/jobs/${bulkJob.id}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || 'Could not confirm the build changes.');
      if (data.results) setBulkJob(current => ({ ...current, results: data.results }));
      const results = data.results || bulkJob.results || [];
      const scheduleScope = results.length === 1
        ? `${nameOf(results[0])}'s schedule`
        : `All ${results.length} students' schedules`;
      if (action === 'keep-drafts') {
        notify(results.length === 1
          ? `${scheduleScope} was kept as a Draft.`
          : `${scheduleScope} were kept as Drafts.`);
      } else if (action === 'accept') {
        const statusCounts = [
          [results.filter(result => result.state === 'ready').length, 'Ready for review'],
          [results.filter(result => result.state === 'processed').length, 'Processed'],
          [results.filter(result => result.state === 'built').length, 'Draft']
        ].filter(([count]) => count > 0);
        const attentionCount = results.filter(result => !['ready', 'processed', 'built'].includes(result.state)).length;
        if (attentionCount) statusCounts.push([attentionCount, 'need attention']);
        if (results.length === 1) {
          const label = statusCounts[0]?.[1];
          notify(label === 'need attention'
            ? `${scheduleScope} needs attention.`
            : `${scheduleScope} is ${label || 'unchanged'}.`);
        } else if (statusCounts.length === 1 && statusCounts[0][1] !== 'need attention') {
          notify(`${scheduleScope} are ${statusCounts[0][1] === 'Draft' ? 'in Draft' : statusCounts[0][1]}.`);
        } else {
          const summary = statusCounts.map(([count, label]) => `${count} ${label === 'Draft' ? 'in Draft' : label}`).join(', ');
          notify(`${scheduleScope}: ${summary || 'no schedules were updated'}.`);
        }
      }
      pollBulkJob(bulkJob.id);
      loadStudents();
    } catch (error) {
      setBulkError(error.message);
    } finally {
      setBulkControlBusy(false);
    }
  }, [bulkJob, loadStudents, pollBulkJob, token]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter(s => !q || `${nameOf(s)} ${s.studentId} ${s.studentEmail || s.email || ''} ${s.major || ''}`.toLowerCase().includes(q));
  }, [students, query]);

  const opened = useRef('');
  useEffect(() => {
    if (!initialStudent || opened.current === String(initialStudent) || !students.length) return;
    const match = students.find(s => [s.id, s._id, s.studentId].map(String).includes(String(initialStudent)));
    if (match) { opened.current = String(initialStudent); pickStudent(match); }
  }, [initialStudent, students]); // eslint-disable-line react-hooks/exhaustive-deps

  async function pickStudent(s) {
    if (student?.id === s.id) { setStudent(null); setDrafts(null); return; }
    setStudent(s); setDrafts(null); setNewTerm('');
    try { const data = await api('GET', `${API}/students/${enc(s.id)}/drafts`); setDrafts(data.drafts || []); }
    catch (e) { setDrafts([]); setErrorMessage(e.message); }
  }

  // Every call on an open schedule names it, so it always acts on the one on screen.
  const on = path => `${API}/students/${enc(student.id)}${path}${path.includes('?') ? '&' : '?'}draftId=${enc(draft.id)}`;

  async function openDraft(id) {
    setBusy(true);
    try {
      const data = await api('GET', `${API}/students/${enc(student.id)}?draftId=${enc(id)}`);
      setDraft(data.draft); setPrefs({ preferences: data.preferences, hasSubmitted: data.hasSubmitted }); settle();
      // Shared or processed schedules open on Review & publish; drafts open on Courses.
      setStep(data.draft.phase === 'draft' ? 'courses' : 'review');
    } catch (e) { setErrorMessage(e.message); }
    finally { setBusy(false); }
  }

  // The schedule can change in another tab or by another staff member (e.g. sent back to draft):
  // reload it whenever this window regains focus, so the page never stays locked on an old status.
  const draftId = draft?.id, studentId = student?.id;
  useEffect(() => {
    if (!draftId || !studentId) return undefined;
    let stale = false;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const data = await api('GET', `${API}/students/${enc(studentId)}?draftId=${enc(draftId)}`);
        if (stale || !data?.draft) return;
        setDraft(current => current && current.id === data.draft.id && (current.status !== data.draft.status || current.updatedAt !== data.draft.updatedAt) ? data.draft : current);
      } catch { /* keep what is on screen */ }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { stale = true; window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, studentId]);

  function askCreateSchedule() {
    const term = (terms || []).find(t => String(t.id || t._id) === String(newTerm));
    const termName = term ? `${term.season} ${term.academicYear}` : 'this term';
    setDialog({
      title: `Start a ${termName} schedule for ${nameOf(student)}?`, icon: 'plus', confirm: 'Yes, start schedule',
      message: 'A new draft is created. The student sees nothing until you share it. A started schedule cannot be deleted.',
      onConfirm: async () => { setDialog(null); await createSchedule(); }
    });
  }

  async function createSchedule() {
    if (!newTerm) return;
    setBusy(true);
    try {
      const data = await api('POST', `${API}/students/${enc(student.id)}`, { termId: newTerm });
      setDraft(data.draft); setPrefs({ preferences: data.preferences, hasSubmitted: data.hasSubmitted }); setStep('courses');
      // A new schedule counts as an unsaved change; there is no way to delete it, so Discard keeps it.
      setChanges([{ label: `Started the ${data.draft.term} ${data.draft.academicYear} schedule`, irreversible: true }]);
      notify(scheduleMessage(`Schedule started for ${data.draft.term} ${data.draft.academicYear}.`, data.draft));
      loadStudents();
    } catch (e) {
      if (e.status === 409 && e.data?.draftId) { notify('A schedule already exists for that term. It is open now.'); await openDraft(e.data.draftId); }
      else setErrorMessage(e.message);
    } finally { setBusy(false); }
  }

  // "All schedules of …" also asks first when there are unsaved changes.
  const closeDraft = () => requestLeave(closeDraftNow);
  function closeDraftNow() {
    setDraft(null); setPrefs(null); settle();
    if (student) api('GET', `${API}/students/${enc(student.id)}/drafts`).then(d => setDrafts(d.drafts || [])).catch(() => {});
    loadStudents();
  }

  // Runs a change; the response carries the updated schedule.
  // after: how to undo it ({ label, undo } / { label, irreversible }, or a function of the response),
  //        or 'settle' for Save draft and publish actions, which leave nothing unsaved.
  async function run(fn, message, after) {
    setBusy(true);
    try {
      const data = await fn();
      if (data?.draft) setDraft(data.draft);
      if (after === 'settle') settle();
      else if (after) record(typeof after === 'function' ? after(data) : after);
      if (message) notify(scheduleMessage(typeof message === 'function' ? message(data) : message, data?.draft || draft));
      return data;
    } catch (e) {
      // The message is a short headline; the reasons come once, as a list under it.
      const reasons = [...(e.data?.issues || []), ...(e.data?.errors || [])].map(x => x?.message || String(x)).filter(x => x && x !== e.message);
      setErrorList([...new Set(reasons)]);
      setErrorMessage(e.message);
      return null;
    } finally { setBusy(false); }
  }

  const editable = draft?.phase === 'draft';
  const studentRows = shown.map(s => ({ id: s.id, student: s, name: nameOf(s), sub: `${s.studentId || '—'} · ${s.major || '—'}`, cells: [s.studentId || '—', s.major || '—', s.advisingReason || '—'], badge: [s.scheduleStatus || 'Not started', scheduleStatusTone(s.scheduleStatus)] }));
  const takenTerms = new Set((drafts || []).map(d => `${d.term}|${String(d.academicYear).replace('/', '-')}`));
  // Terms that have not ended and have no schedule yet, earliest first.
  const today = new Date();
  const openTerms = (terms || [])
    .filter(t => !takenTerms.has(`${t.season}|${String(t.academicYear).replace('/', '-')}`) && (!t.termEnd || new Date(t.termEnd) >= today))
    .sort((a, b) => new Date(a.termStart || 0) - new Date(b.termStart || 0));

  const loadStudentDrafts = useCallback(id => api('GET', `${API}/students/${enc(id)}/drafts`).then(d => d.drafts || []), [api]);
  const bulkAssistant = <BulkScheduleAssistant
    students={students.map(s => ({ id: s.id, name: nameOf(s) }))}
    terms={bulkTerms}
    selectedTermId={bulkTermId}
    onTermChange={setBulkTermId}
    sourceStatus={bulkSourceStatus}
    onSourceStatusChange={setBulkSourceStatus}
    targetStatus={bulkTargetStatus}
    onTargetStatusChange={setBulkTargetStatus}
    termsError={termsError}
    onRetryTerms={loadTerms}
    job={bulkJob}
    error={bulkError}
    running={bulkRunning}
    controlBusy={bulkControlBusy}
    canStart={Boolean(selectedBulkTerm)}
    onStart={startBulkJob}
    onControl={controlBulkJob}
    onConfirm={confirmBulkJob}
    loadDrafts={loadStudentDrafts}
  />;

  // ---------------- picking a student and a term ----------------
  if (!draft) return <section className="eh-page sp-page">
    <PageHead title="Schedule builder" />
    {bulkAssistant}
    <SearchBar value={query} onChange={setQuery} ariaLabel={`Search ${coordinator ? 'advising students' : 'your advisees'}`} placeholder="Search by student name, ID, email or major" />
    <Directory className="sp-directory" label={people.list} head={`${shown.length} ${shown.length === 1 ? people.one : people.many}`} note="Choose a student to plan their schedule" loading={studentsLoading} loadingLabel={`Loading ${coordinator ? people.many : 'your advisees'}…`} error={studentsError} onRetry={loadStudents}
      empty={query ? `No ${people.many} match “${query}”.` : people.none}
      columns={['Student', 'Student ID', 'Major', 'Advising reason', 'Schedule status']}
      rows={studentRows} selectedId={student?.id} onSelect={row => pickStudent(row.student)} detailLabel="Schedules of the student"
      detail={student && <div className="sp-terms">
        <header className="sp-terms-head">
          <span className="sp-avatar" aria-hidden="true">{nameOf(student).split(/\s+/).slice(0, 2).map(w => w[0]).join('')}</span>
          <div><span className="sp-kicker">SCHEDULES</span><h2>{nameOf(student)}</h2><p>{student.studentId} · {student.major || '—'}{student.advisingReason ? ` · ${student.advisingReason}` : ''}</p></div>
          <button type="button" className="sp-icon-btn" aria-label="Close" onClick={() => { setStudent(null); setDrafts(null); }}><Icon name="x" /></button>
        </header>
        {drafts === null ? <p className="sp-muted" role="status">Loading schedules…</p> : <>
          <h3 className="sp-section-title">Existing schedules <span>{drafts.length}</span></h3>
          {drafts.length ? <ul className="sp-draft-list">{drafts.map(d => <li key={d.id}>
            <button type="button" className="sp-draft" onClick={() => openDraft(d.id)} disabled={busy}>
              <span className="sp-draft-term"><b>{d.term}</b><small>{d.academicYear}</small></span>
              <span className="sp-draft-meta"><span className={`admin-directory-badge ${scheduleStatusTone(d.status)}`}>{d.status}</span><small>{d.courseCount} {d.courseCount === 1 ? 'course' : 'courses'} · {d.lastSavedAt ? `saved ${day(d.lastSavedAt)}` : `updated ${day(d.updatedAt)}`}</small></span>
              <span className="sp-draft-open">Open <Icon name="arrow" size={16} /></span>
            </button>
          </li>)}</ul> : <p className="sp-empty-line">No schedule yet. Start one below.</p>}
          <h3 className="sp-section-title">Start a new schedule</h3>
          <div className="sp-new">
            {terms === null ? <p className="sp-muted">Loading terms…</p> : openTerms.length ? <>
              <div className="sp-term-options" role="radiogroup" aria-label="Term">{openTerms.map(t => <label key={t.id} className={`sp-term-option${newTerm === t.id ? ' is-on' : ''}`}>
                <input type="radio" name="sp-term" value={t.id} checked={newTerm === t.id} onChange={() => setNewTerm(t.id)} />
                <b>{t.season} {t.academicYear}</b><small>{t.advisingDeadline ? `Advising deadline ${day(t.advisingDeadline)}` : 'No advising deadline set'}</small>
              </label>)}</div>
              <button type="button" className="sp-btn is-primary" disabled={!newTerm || busy} onClick={askCreateSchedule}><Icon name="plus" />{busy ? 'Starting…' : 'Start schedule'}</button>
            </> : <p className="sp-empty-line">Every current or upcoming term already has a schedule for this student.</p>}
          </div>
        </>}
      </div>} />
    {dialog && <PlannerDialog dialog={dialog} busy={busy} onCancel={() => setDialog(null)} />}
    {errorMessage && <ErrorDialog message={errorMessage} onClose={() => { setErrorMessage(''); setErrorList([]); }}>{errorList.length > 0 && <ul>{errorList.map((item, i) => <li key={i}>{item}</li>)}</ul>}</ErrorDialog>}
    {toast && createPortal(<LoginSuccessToast key={toast.stamp} topLayer message={toast.message} dismissLabel="Dismiss message" onDismiss={() => setToast(null)} />, document.body)}
  </section>;

  // ---------------- planning one schedule ----------------
  const missingSlots = draft.courses.filter(c => c.missingTypes.length).length;
  return <section className="eh-page sp-page sp-workspace">
    {(bulkRunning || bulkJob?.awaitingAcceptance) && bulkAssistant}
    <div className="sp-top-row"><button type="button" className="sp-back" onClick={closeDraft} disabled={busy}><Icon name="back" size={16} />All schedules of {nameOf(student)}</button></div>
    <header className="sp-bar">
      <div className="sp-bar-who">
        <span className="sp-avatar" aria-hidden="true">{nameOf(student).split(/\s+/).slice(0, 2).map(w => w[0]).join('')}</span>
        <div><span className="sp-kicker">{draft.term.toUpperCase()} {draft.academicYear}</span><h2>{nameOf(student)}</h2>
          <p><span className={`admin-directory-badge ${scheduleStatusTone(draft.status)}`}>{draft.status}</span><small>{draft.lastSavedAt ? `Saved ${when(draft.lastSavedAt)}` : 'Not saved yet'} · changes are kept as you go</small></p></div>
      </div>
      <HoursMeter hours={draft.creditHours} compact />
      {editable && <button type="button" className="sp-btn is-secondary" disabled={busy} onClick={() => run(() => api('POST', on('/save')), d => d?.complete ? 'Draft saved. It is complete and ready for review.' : `Draft saved. ${d?.outstandingIssues ?? 0} issue${d?.outstandingIssues === 1 ? '' : 's'} left to resolve.`, 'settle')}><Icon name="save" />Save draft</button>}
    </header>

    <Preferences prefs={prefs} />

    {!editable && <div className={`sp-lock is-${draft.phase}`} role="status"><Icon name="lock" />
      <div><b>{draft.phase === 'processed' ? 'This schedule is processed and final.' : 'This schedule is with the student for review.'}</b>
        <small>{draft.phase === 'processed' ? 'Reopen it with a reason (in Review & publish) to make changes.' : 'It can no longer be edited. Process it when the student’s change requests are settled.'}</small>
        {onOpenSchedule && <small className="sp-lock-link">Click <button type="button" onClick={() => onOpenSchedule(student.studentId || student.id)}>here</button> to view this student’s most updated schedule.</small>}</div></div>}

    <nav className="sp-steps" aria-label="Planning steps">{STEPS.map(([key, title, hint], i) => {
      const done = key === 'courses' ? draft.courses.length > 0 : key === 'slots' ? draft.courses.length > 0 && missingSlots === 0 : draft.phase !== 'draft';
      return <button type="button" key={key} className={`sp-step${step === key ? ' is-current' : ''}${done ? ' is-done' : ''}`} aria-current={step === key ? 'step' : undefined} onClick={() => setStep(key)}>
        <span className="sp-step-mark">{done ? <Icon name="check" size={16} /> : i + 1}</span>
        <span><b>{title}</b><small>{key === 'slots' && draft.courses.length ? (missingSlots ? `${missingSlots} course${missingSlots === 1 ? ' needs' : 's need'} slots` : 'Every class has a group') : hint}</small></span>
      </button>;
    })}</nav>

    <div className="sp-stage" key={step}>
      {step === 'courses' && <CoursesStep api={api} on={on} draft={draft} editable={editable} busy={busy} run={run} setDialog={setDialog} onNext={() => setStep('slots')} />}
      {step === 'slots' && <SlotsStep api={api} on={on} draft={draft} editable={editable} busy={busy} run={run} setDialog={setDialog} onNext={() => setStep('review')} goCourses={() => setStep('courses')} prefs={prefs} />}
      {step === 'review' && <ReviewStep api={api} on={on} draft={draft} busy={busy} run={run} setDialog={setDialog} goTo={setStep} />}
    </div>

    {dialog && <PlannerDialog dialog={dialog} busy={busy} onCancel={() => setDialog(null)} />}
    {leave && <LeaveDialog changes={changes} failed={leave.failed} busy={busy} onSave={saveAndLeave} onDiscard={discardAndLeave} onCancel={() => setLeave(null)} onLeaveAnyway={leaveAnyway} />}
    {errorMessage && <ErrorDialog message={errorMessage} onClose={() => { setErrorMessage(''); setErrorList([]); }}>{errorList.length > 0 && <ul>{errorList.map((item, i) => <li key={i}>{item}</li>)}</ul>}</ErrorDialog>}
    {toast && createPortal(<LoginSuccessToast key={toast.stamp} topLayer message={toast.message} dismissLabel="Dismiss message" onDismiss={() => setToast(null)} />, document.body)}
  </section>;
}

// ---------------- Step 1: courses (Req 63, 70-73) ----------------
function CoursesStep({ api, on, draft, editable, busy, run, setDialog, onNext }) {
  const [mandatory, setMandatory] = useState(null);
  const [eligible, setEligible] = useState(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [showBlocked, setShowBlocked] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([api('GET', on('/mandatory-courses')), api('GET', on('/eligible-courses'))])
      .then(([m, e]) => { if (live) { setMandatory(m); setEligible(e); } })
      .catch(() => { if (live) { setMandatory({ mandatoryCourses: [] }); setEligible({ courses: [], notEligible: [] }); } });
    return () => { live = false; };
  // Reload after every change to the schedule.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.updatedAt, draft.id]);

  const hours = draft.creditHours;
  const pendingMandatory = (mandatory?.mandatoryCourses || []).filter(c => !c.selected);
  const selectable = pendingMandatory.filter(c => c.offeredInTerm);
  const mustAddMandatoryFirst = selectable.length > 0;
  const types = [...new Set((eligible?.courses || []).map(c => c.courseType).filter(Boolean))].sort();
  const q = search.trim().toLowerCase();
  const list = (eligible?.courses || []).filter(c => (!type || c.courseType === type) && (!q || `${c.code} ${c.name}`.toLowerCase().includes(q)));
  const blocked = (eligible?.notEligible || []).filter(c => !q || `${c.code} ${c.name}`.toLowerCase().includes(q));

  // Each change says how Discard can undo it. Mandatory courses can only leave through a Coordinator-approved removal.
  const addMandatory = codes => run(() => api('POST', on('/mandatory-courses'), codes === 'all' ? { all: true } : { courseCodes: codes }),
    d => `${d?.added?.length || 0} mandatory course${d?.added?.length === 1 ? '' : 's'} added.${d?.skipped?.length ? ` ${d.skipped.length} could not be added yet.` : ''}`,
    d => d?.added?.length ? { label: `Added mandatory ${d.added.join(', ')}`, irreversible: true } : null);
  const addCourse = c => {
    const path = on(`/courses/${enc(c.code)}`);
    return run(() => api('POST', on('/courses'), { courseCode: c.code }), `${c.code} added to the schedule.`,
      { label: `Added ${c.code}`, undo: () => api('DELETE', path) });
  };
  const removeCourse = c => setDialog({
    title: `Remove ${c.courseCode}?`, icon: 'x', tone: 'red', confirm: 'Remove course',
    message: `${c.courseCode} ${c.courseName} will be removed and any seats it holds will be released.`,
    onConfirm: async () => {
      // Undo: add the course back, then its groups.
      const addPath = on('/courses'), slotPath = on(`/courses/${enc(c.courseCode)}/slots`);
      const groups = Object.fromEntries(TYPES.filter(t => c.groups?.[t] != null).map(t => [`${t}Group`, c.groups[t]]));
      await run(() => api('DELETE', on(`/courses/${enc(c.courseCode)}`)), `${c.courseCode} removed.`, {
        label: `Removed ${c.courseCode}`,
        undo: async () => { await api('POST', addPath, { courseCode: c.courseCode }); if (Object.keys(groups).length) await api('PUT', slotPath, groups); }
      });
      setDialog(null);
    }
  });

  // Right column: what is already in the schedule. It stretches to the height of the course lists beside it.
  const inSchedule = <section className="sp-panel sp-in-schedule" aria-labelledby="sp-in-title">
    <header className="sp-panel-head"><h3 id="sp-in-title">In this schedule <span>{draft.courses.length}</span></h3></header>
    <HoursMeter hours={hours} />
    {draft.courses.length ? <ul className="sp-course-list">{draft.courses.map(c => <li key={c.courseCode} className="sp-course">
      <span className="sp-code">{c.courseCode}</span>
      <span className="sp-course-copy"><b>{c.courseName}</b><small>{c.creditHours} h{c.isMandatory ? ' · mandatory' : ''}</small></span>
      {c.isMandatory ? <span className="sp-tag is-mandatory" title="Mandatory courses can only be removed through an approved removal request">Mandatory</span>
        : editable && <button type="button" className="sp-icon-btn is-danger" aria-label={`Remove ${c.courseCode}`} title="Remove" disabled={busy} onClick={() => removeCourse(c)}><Icon name="x" size={16} /></button>}
    </li>)}</ul> : <div className="sp-empty"><Icon name="book" size={22} /><b>No courses yet</b><small>Start with the mandatory courses, then add eligible ones.</small></div>}
    {draft.courses.some(c => /bachelor\s*project/i.test(c.courseName || '')) && <p className="sp-note is-warn"><Icon name="info" size={16} />
      With the bachelor project in this schedule, at most 4 other courses can be added (2 core and 2 humanities), and they count as extra hours.
      {editable ? ' If the project is not taken this term, remove it here to unlock the other courses.' : ''}</p>}
    {draft.courses.length > 0 && <button type="button" className="sp-btn is-primary sp-next" onClick={onNext}>Continue to slots<Icon name="arrow" size={16} /></button>}
  </section>;

  return <div className="sp-two is-courses">
    <div className="sp-col">
      {mandatory === null ? <section className="sp-panel"><p className="sp-muted" role="status">Loading courses…</p></section> : <>
        {pendingMandatory.length > 0 && <section className="sp-panel sp-mandatory" aria-labelledby="sp-mand-title">
          <header className="sp-panel-head">
            <div><h3 id="sp-mand-title"><Icon name="star" />Mandatory first <span>{pendingMandatory.length}</span></h3><small>Failed and unattended courses are added before anything else and use the allowance first.</small></div>
            {editable && selectable.length > 1 && <button type="button" className="sp-btn is-primary is-small" disabled={busy} onClick={() => addMandatory('all')}><Icon name="plus" size={16} />Add all {selectable.length}</button>}
          </header>
          <ul className="sp-pick-list">{pendingMandatory.map(c => <li key={c.code} className={c.offeredInTerm ? '' : 'is-off'}>
            <span className="sp-code">{c.code}</span>
            <span className="sp-course-copy"><b>{c.name}</b><small>{c.creditHours} h · {c.reason}</small></span>
            {c.offeredInTerm ? editable && <button type="button" className="sp-btn is-secondary is-small" disabled={busy} onClick={() => addMandatory([c.code])}><Icon name="plus" size={16} />Add</button>
              : <span className="sp-tag is-warn" title="This course has no published offering in this term, so it cannot be scheduled yet">Not offered this term</span>}
          </li>)}</ul>
        </section>}

        <section className="sp-panel" aria-labelledby="sp-elig-title">
          <header className="sp-panel-head"><div><h3 id="sp-elig-title">Eligible courses <span>{eligible?.courses?.length || 0}</span></h3><small>Offered this term, prerequisites met and not completed.</small></div></header>
          {mustAddMandatoryFirst && editable && <p className="sp-note is-warn"><Icon name="info" size={16} />Add the mandatory courses above first; other courses unlock after that.</p>}
          {hours?.mandatoryConsumesAllHours && <p className="sp-note is-warn"><Icon name="info" size={16} />The mandatory courses use the whole allowance. More courses need approved extra hours{hours.canReceiveExtraHours ? '' : ', which this student cannot receive'}.</p>}
          <div className="sp-filter">
            <label className="sp-search"><Icon name="search" size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search code or name" aria-label="Search eligible courses" /></label>
            {types.length > 1 && <div className="sp-chips" role="group" aria-label="Course type">{['', ...types].map(t => <button type="button" key={t || 'all'} aria-pressed={type === t} onClick={() => setType(t)}>{t ? cap(t) : 'All'}</button>)}</div>}
          </div>
          {list.length ? <ul className="sp-pick-list">{list.map(c => {
            const fits = (hours?.selectedHours || 0) + (c.creditHours || 0) <= (hours?.totalAllowedHours || 0);
            const why = mustAddMandatoryFirst ? 'Add the mandatory courses first' : !fits ? `Needs ${c.creditHours} h; only ${hours?.remainingHours ?? 0} h left` : '';
            return <li key={c.code}>
              <span className="sp-code">{c.code}</span>
              <span className="sp-course-copy"><b>{c.name}</b><small>{c.creditHours} h{c.courseType ? ` · ${cap(c.courseType)}` : ''}{c.recommendedSemester ? ` · semester ${c.recommendedSemester}` : ''}{c.prerequisites?.length ? ` · after ${c.prerequisites.join(', ')}` : ''}</small></span>
              {editable && (why ? <span className="sp-tag is-muted" title={why}>{!fits ? 'Over limit' : 'Locked'}</span>
                : <button type="button" className="sp-btn is-secondary is-small" disabled={busy} onClick={() => addCourse(c)}><Icon name="plus" size={16} />Add</button>)}
            </li>;
          })}</ul> : <p className="sp-empty-line">{eligible?.courses?.length ? 'No eligible course matches your search.' : 'No other course is eligible this term.'}</p>}
          {blocked.length > 0 && <div className="sp-blocked">
            <button type="button" className="sp-link" aria-expanded={showBlocked} onClick={() => setShowBlocked(v => !v)}>{showBlocked ? 'Hide' : 'Show'} {blocked.length} course{blocked.length === 1 ? '' : 's'} that can’t be taken, and why</button>
            {showBlocked && <ul>{blocked.map(c => <li key={c.code}><b>{c.code}</b> {c.name}<small>{c.reasons.join('; ')}</small></li>)}</ul>}
          </div>}
        </section>
      </>}
    </div>
    {inSchedule}
  </div>;
}

// How a group fits the student's submitted preferences (Req 58): reasons it is recommended or to avoid.
// Every group stays selectable; preferences never override the academic rules.
const minutes = t => { const [h, m] = String(t || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : NaN; };
const overlapsRange = (m, r) => (!r.day || r.day === 'Any day' || r.day === m.day)
  && minutes(m.startTime) < minutes(r.end) && minutes(r.start) < minutes(m.endTime);
function preferenceMarks(prefs, courseCode, group) {
  const p = prefs?.hasSubmitted ? prefs.preferences || {} : null;
  const good = new Set(), bad = new Set();
  if (!p) return { good: [], bad: [] };
  for (const m of group.meetings) {
    if ((p.preferredDays || []).some(x => x.day === m.day)) good.add(`${m.day} is a preferred day`);
    if ((p.avoidedDays || []).some(x => x.day === m.day)) bad.add(`${m.day} is an avoided day`);
    if ((p.desiredDaysOff || []).some(x => x.day === m.day)) bad.add(`${m.day} is a wanted day off`);
    for (const r of p.preferredTimeRanges || []) if (overlapsRange(m, r)) good.add(`overlaps the preferred time ${r.day && r.day !== 'Any day' ? `${r.day} ` : ''}${r.start}–${r.end}`);
    for (const r of p.avoidedTimeRanges || []) if (overlapsRange(m, r)) bad.add(`overlaps the avoided time ${r.day && r.day !== 'Any day' ? `${r.day} ` : ''}${r.start}–${r.end}`);
  }
  const number = value => String(value ?? '').replace(/\D/g, '');
  if ((p.preferredGroups || []).some(x => (!x.courseCode || String(x.courseCode).replace(/\s/g, '').toUpperCase() === String(courseCode).replace(/\s/g, '').toUpperCase()) && number(x.group) && number(x.group) === String(group.groupNumber))) good.add(`group ${group.groupNumber} is a preferred group`);
  // A group that both matches and conflicts with the preferences is neither recommended nor to avoid.
  if (good.size && bad.size) return { good: [], bad: [] };
  return { good: [...good], bad: [...bad] };
}

// "CSEN 701 tutorial group 3 (Saturday 10:00-11:30) overlaps CSEN 701 lecture group 1 (Saturday 10:00-11:30)"
//   -> "Clashes with CSEN 701 lecture group 1". The full text stays in the tooltip.
function clashSummary(clashes) {
  const others = [...new Set(clashes.map(text => (String(text).match(/overlaps\s+(.+?)(?:\s*\(|$)/i) || [])[1]).filter(Boolean))];
  if (!others.length) return 'Clashes with another class';
  return `Clashes with ${others.slice(0, 2).join(' and ')}${others.length > 2 ? ` and ${others.length - 2} more` : ''}`;
}

// ---------------- Step 2: slots (Req 75-78) ----------------
function SlotsStep({ api, on, draft, editable, busy, run, setDialog, onNext, goCourses, prefs }) {
  const firstOpen = draft.courses.find(c => c.missingTypes.length) || draft.courses[0];
  const [code, setCode] = useState(firstOpen?.courseCode || '');
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState('');
  const course = draft.courses.find(c => c.courseCode === code);

  useEffect(() => {
    if (!code) return undefined;
    let live = true;
    setSlots(null); setError('');
    api('GET', on(`/courses/${enc(code)}/slots`)).then(d => live && setSlots(d)).catch(e => live && setError(e.message));
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, draft.updatedAt]);

  if (!draft.courses.length) return <div className="sp-panel sp-empty is-wide"><Icon name="book" size={24} /><b>Add courses first</b><small>Slots are picked for the courses in the schedule.</small><button type="button" className="sp-btn is-primary" onClick={goCourses}>Go to courses</button></div>;

  // Each slot change records its reverse for Discard: assign <-> remove, switch <-> switch back.
  const slotPath = on(`/courses/${enc(code)}/slots`);
  const apply = (type, group, current) => {
    const field = `${type}Group`;
    if (current == null) {
      const removePath = on(`/courses/${enc(code)}/slots/${type}`);
      return run(() => api('PUT', slotPath, { [field]: group }), `${code} ${type} group ${group} assigned.`,
        { label: `Assigned ${code} ${type} group ${group}`, undo: () => api('DELETE', removePath) });
    }
    return run(() => api('PATCH', slotPath, { [field]: group }), `${code} ${type} moved to group ${group}.`,
      { label: `Moved ${code} ${type} to group ${group}`, undo: () => api('PATCH', slotPath, { [field]: current }) });
  };
  const remove = (type, current) => setDialog({
    title: `Remove the ${type} group?`, icon: 'x', tone: 'red', confirm: `Remove ${type}`,
    message: `${code} will have no ${type} group and its seat will be released. You can pick another group afterwards.`,
    onConfirm: async () => {
      await run(() => api('DELETE', on(`/courses/${enc(code)}/slots/${type}`)), `${code} ${type} removed.`,
        { label: `Removed ${code} ${type} group ${current}`, undo: () => api('PUT', slotPath, { [`${type}Group`]: current }) });
      setDialog(null);
    }
  });
  const nextOpen = draft.courses.find(c => c.courseCode !== code && c.missingTypes.length);

  return <div className="sp-slots">
    <aside className="sp-rail" aria-label="Courses in the schedule">
      {draft.courses.map(c => {
        const done = !c.missingTypes.length;
        return <button type="button" key={c.courseCode} className={`sp-rail-item${c.courseCode === code ? ' is-current' : ''}${done ? ' is-done' : ''}`} aria-current={c.courseCode === code ? 'true' : undefined} onClick={() => setCode(c.courseCode)}>
          <span className="sp-rail-mark">{done ? <Icon name="check" size={14} /> : c.missingTypes.length}</span>
          <span><b>{c.courseCode}</b><small>{done ? 'All set' : `Needs ${c.missingTypes.join(', ')}`}</small></span>
        </button>;
      })}
    </aside>

    <section className="sp-panel sp-groups" aria-labelledby="sp-groups-title">
      <header className="sp-panel-head"><h3 id="sp-groups-title">{code}</h3></header>
      {error ? <p className="sp-note is-error">{error}</p> : !slots ? <p className="sp-muted" role="status">Loading groups…</p>
        : !(slots.requiredTypes || []).length ? <p className="sp-empty-line">This course has no lecture, tutorial or lab groups to pick.</p>
        : slots.requiredTypes.map(type => {
        const current = slots.assigned?.[type] ?? null;
        const groups = slots.groups?.[type] || [];
        return <div key={type} className="sp-type">
          <h4><span className={`sp-type-dot is-${type}`} />{cap(type)}{current != null ? <span className="sp-tag is-ok"><Icon name="check" size={14} />Group {current}</span> : <span className="sp-tag is-warn">Not picked</span>}</h4>
          <div className="sp-group-grid">{groups.map(g => {
            const max = Math.max(...g.meetings.map(m => m.maxCapacity || 0), 0);
            const left = g.remainingCapacity;
            const pct = max ? Math.max(0, Math.min(100, (left / max) * 100)) : 0;
            const clash = g.clashes?.length > 0;
            const parentBlock = !g.assigned && type === 'lecture'
              ? ['tutorial', 'lab'].flatMap(childType => {
                const child = slots.groups?.[childType]?.find(group => group.assigned);
                return child && String(child.parentGroup ?? '') !== String(g.groupNumber)
                  ? [`Remove ${childType} group ${child.groupNumber} first; it belongs to lecture group ${child.parentGroup ?? 'none'}`]
                  : [];
              }).join('; ')
              : !g.assigned && type !== 'lecture' && slots.groups?.lecture?.length && slots.assigned?.lecture != null &&
                String(g.parentGroup ?? '') !== String(slots.assigned.lecture)
                ? `Requires lecture group ${g.parentGroup ?? 'none'}; currently lecture group ${slots.assigned.lecture}`
                : '';
            const blockedWhy = g.full ? 'No seats left' : clash ? g.clashes.join('; ') : parentBlock;
            const marks = preferenceMarks(prefs, code, g);
            return <article key={g.groupNumber} className={`sp-group${g.assigned ? ' is-assigned' : ''}${blockedWhy && !g.assigned ? ' is-blocked' : ''}${marks.bad.length ? ' is-pref-bad' : marks.good.length ? ' is-pref-good' : ''}`}>
              <header className="sp-group-head">
                <b>Group {g.groupNumber}</b>
                {g.parentGroup != null && <small>Lecture group {g.parentGroup}</small>}
              </header>
              {/* Tags only; hovering a preference tag shows why. */}
              {(g.assigned || marks.good.length > 0 || marks.bad.length > 0) && <div className="sp-group-tags">
                {g.assigned && <span className="sp-tag is-ok"><Icon name="check" size={13} />Assigned</span>}
                {marks.good.length > 0 && <span className="sp-tag is-pref-good" title={marks.good.map(cap).join(' · ')}><Icon name="heart" size={13} />Recommended</span>}
                {marks.bad.length > 0 && <span className="sp-tag is-pref-bad" title={marks.bad.map(cap).join(' · ')}><Icon name="alert" size={13} />Avoid</span>}
              </div>}
              <ul className="sp-meetings">{g.meetings.map(m => <li key={m.slotId}><span>{String(m.day).slice(0, 3)}</span><b>{m.startTime}–{m.endTime}</b><small>{m.room || 'Room TBA'}</small></li>)}</ul>
              <div className={`sp-seats${left <= 0 ? ' is-full' : left <= Math.max(2, max * 0.15) ? ' is-low' : ''}`}>
                <span><Icon name="seat" size={15} />{left <= 0 ? 'Full' : `${left} seat${left === 1 ? '' : 's'} left`}</span>
                <i aria-hidden="true"><i style={{ width: `${pct}%` }} /></i>
              </div>
              {clash && !g.assigned && <p className="sp-clash" title={g.clashes.join('; ')}><Icon name="alert" size={14} />{clashSummary(g.clashes)}</p>}
              {parentBlock && !clash && !g.full && <p className="sp-clash"><Icon name="alert" size={14} />{parentBlock}</p>}
              {editable && <div className="sp-group-action">{g.assigned
                ? <button type="button" className="sp-btn is-ghost is-small is-danger-text" disabled={busy} onClick={() => remove(type, current)}>Remove</button>
                : <button type="button" className="sp-btn is-secondary is-small" disabled={busy || Boolean(blockedWhy)} title={blockedWhy || undefined} onClick={() => apply(type, g.groupNumber, current)}>{current == null ? 'Assign' : `Switch to group ${g.groupNumber}`}</button>}</div>}
            </article>;
          })}</div>
        </div>;
      })}
      <div className="sp-foot">
        {course?.missingTypes?.length > 0 && !nextOpen
          ? <span className="sp-todo-line"><Icon name="info" size={16} />Pick a {course.missingTypes.join(' and ')} group above to finish {code}.</span>
          : nextOpen ? <button type="button" className="sp-btn is-secondary" onClick={() => setCode(nextOpen.courseCode)}>Next course needing slots: {nextOpen.courseCode}<Icon name="arrow" size={16} /></button>
          : <span className="sp-ok-line"><Icon name="check" size={16} />Every course has its groups.</span>}
        <button type="button" className="sp-btn is-primary" onClick={onNext}>Continue to review<Icon name="arrow" size={16} /></button>
      </div>
    </section>

    <WeekPreview courses={draft.courses} />
  </div>;
}

// ---------------- Step 3: review & publish (Req 79-82) ----------------
function ReviewStep({ api, on, draft, busy, run, setDialog, goTo }) {
  const [check, setCheck] = useState(null);
  useEffect(() => {
    let live = true;
    setCheck(null);
    api('GET', on('/validation')).then(d => live && setCheck(d)).catch(e => live && setCheck({ error: e.message }));
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.updatedAt, draft.status]);

  const issues = check?.issues || [];
  const blocking = issues.filter(i => i.severity === 'blocking');
  const warnings = issues.filter(i => i.severity !== 'blocking');
  const phase = draft.phase;
  const stages = [['draft', 'Draft', 'Only you can see it'], ['ready', 'Ready for review', 'The student can view it'], ['processed', 'Processed', 'Final; the student can download it']];
  const reached = { draft: 0, ready: 1, processed: 2 }[phase] ?? 0;

  const markReady = () => setDialog({
    title: 'Share with the student for review?', icon: 'send', confirm: 'Mark ready for review',
    message: 'The student will see this schedule (read-only) and can request a slot change. You can’t edit it after this.',
    onConfirm: async () => { await run(() => api('POST', on('/ready')), 'The schedule is now visible to the student for review.', 'settle'); setDialog(null); }
  });
  const process = () => setDialog({
    title: 'Process this schedule?', icon: 'check', confirm: 'Process schedule',
    message: 'This finalizes the schedule. The student can view and download it, and can no longer request slot changes.',
    onConfirm: async () => { await run(() => api('POST', on('/process')), 'The schedule is processed.', 'settle'); setDialog(null); }
  });
  const backToDraft = () => setDialog({
    title: 'Send this schedule back to draft?', icon: 'undo', tone: 'red', confirm: 'Back to draft', reason: true, reasonPlaceholder: 'What needs to change?',
    message: 'It is hidden from the student and can be edited again. Mark it ready for review once it is fixed.',
    onConfirm: async reason => { await run(() => api('POST', on('/return-to-draft'), { reason }), 'The schedule is back in Draft.', 'settle'); setDialog(null); }
  });
  const reopen = () => setDialog({
    title: 'Reopen this schedule?', icon: 'undo', tone: 'red', confirm: 'Reopen schedule', reason: true, reasonPlaceholder: 'Why does the schedule need to change?',
    message: 'It goes back to Draft and is hidden from the student until it is completed and marked ready again.',
    onConfirm: async reason => { await run(() => api('POST', on('/reopen'), { reason }), 'The schedule is back in Draft.', 'settle'); setDialog(null); }
  });

  const passed = Boolean(check) && !check.error && blocking.length === 0;
  return <div className="sp-two is-review">
    <div className="sp-col">
    <section className="sp-panel" aria-labelledby="sp-check-title">
      <header className="sp-panel-head"><div><h3 id="sp-check-title">Checks</h3><small>Mandatory courses, slots, prerequisites, offerings, clashes, capacity and credit hours.</small></div></header>
      {!check ? <p className="sp-muted" role="status">Checking the schedule…</p> : check.error ? <p className="sp-note is-error">{check.error}</p>
        : !issues.length ? <div className="sp-pass"><Icon name="check" size={26} /><b>All checks passed</b><small>The schedule is complete and valid.</small></div>
        : <>
          <div className="sp-check-summary"><span className={blocking.length ? 'is-bad' : 'is-good'}><b>{blocking.length}</b> blocking</span><span className={warnings.length ? 'is-warn' : ''}><b>{warnings.length}</b> warning{warnings.length === 1 ? '' : 's'}</span></div>
          <ul className="sp-issues">{[...blocking, ...warnings].map((issue, i) => {
            const target = STEP_FOR_ISSUE[issue.code] || 'courses';
            return <li key={i} className={issue.severity === 'blocking' ? 'is-blocking' : 'is-warning'}>
              <Icon name="alert" size={16} />
              {/* The message usually starts with the course code, which is already shown in bold. */}
              <span>{issue.courseCode && <b>{issue.courseCode}</b>}{issue.courseCode && String(issue.message).startsWith(issue.courseCode) ? cap(String(issue.message).slice(issue.courseCode.length).trim()) : issue.message}</span>
              {phase === 'draft' && issue.severity === 'blocking' && <button type="button" className="sp-link" onClick={() => goTo(target)}>Fix in {target === 'slots' ? 'Slots' : 'Courses'}</button>}
            </li>;
          })}</ul>
        </>}
    </section>

    {/* The chosen slots are shown only once every check passes. */}
    {passed && <section className="sp-panel" aria-labelledby="sp-chosen-title">
      <header className="sp-panel-head"><div><h3 id="sp-chosen-title">Chosen slots</h3><small>What the student {phase === 'draft' ? 'will see' : 'sees'} for {draft.term} {draft.academicYear}.</small></div></header>
      <ul className="sp-chosen">{draft.courses.map(c => <li key={c.courseCode}>
        <div className="sp-chosen-head"><span className="sp-code">{c.courseCode}</span><b>{c.courseName}</b><small>{c.creditHours} h</small></div>
        <ul>{TYPES.filter(t => c.groups?.[t] != null).map(t => <li key={t}>
          <span className={`sp-type-dot is-${t}`} /><b>{cap(t)}</b><span className="sp-chosen-group">Group {c.groups[t]}</span>
          <span className="sp-chosen-times">{(c.meetings?.[t] || []).map((m, i) => <span key={i}>{String(m.day).slice(0, 3)} {m.startTime}–{m.endTime}{m.room ? ` · ${m.room}` : ''}</span>)}</span>
        </li>)}</ul>
      </li>)}</ul>
      <WeekPreview courses={draft.courses} />
    </section>}
    </div>

    <div className="sp-col">
      <section className="sp-panel" aria-labelledby="sp-life-title">
        <header className="sp-panel-head"><h3 id="sp-life-title">Publish</h3></header>
        <ol className="sp-life">{stages.map(([key, title, text], i) => <li key={key} className={i < reached ? 'is-done' : i === reached ? 'is-current' : ''}>
          <span>{i < reached ? <Icon name="check" size={14} /> : i + 1}</span><div><b>{title}</b><small>{text}</small></div>
        </li>)}</ol>
        <div className="sp-publish">
          {phase === 'draft' && <>
            <button type="button" className="sp-btn is-primary" disabled={busy || !check || Boolean(check.error) || blocking.length > 0} onClick={markReady}><Icon name="send" />Mark ready for review</button>
            {blocking.length > 0 && <small className="sp-why">Resolve the {blocking.length} blocking issue{blocking.length === 1 ? '' : 's'} first.</small>}
          </>}
          {phase === 'ready' && <>
            <button type="button" className="sp-btn is-primary" disabled={busy || blocking.length > 0} onClick={process}><Icon name="check" />Process schedule</button>
            <small className="sp-why">Processing is blocked while a slot-change request is pending or an approval or payment choice is unresolved.</small>
            <button type="button" className="sp-btn is-danger-outline" disabled={busy} onClick={backToDraft}><Icon name="undo" />Back to draft</button>
            {blocking.length > 0 && <small className="sp-why">The schedule can't be edited while it is Ready for review. Send it back to draft to fix the {blocking.length} blocking issue{blocking.length === 1 ? '' : 's'}.</small>}
          </>}
          {phase === 'processed' && <>
            <p className="sp-ok-line"><Icon name="check" size={16} />Processed {when(draft.processedAt)}</p>
            <button type="button" className="sp-btn is-danger-outline" disabled={busy} onClick={reopen}><Icon name="undo" />Reopen with a reason</button>
          </>}
          {draft.reopenReason && phase === 'draft' && <p className="sp-note"><Icon name="info" size={16} />Reopened: “{draft.reopenReason}”</p>}
        </div>
      </section>

      {draft.history?.length > 0 && <section className="sp-panel" aria-labelledby="sp-hist-title">
        <header className="sp-panel-head"><h3 id="sp-hist-title">History</h3></header>
        <ol className="sp-history">{draft.history.map((h, i) => <li key={i}><b>{h.action}</b><small>{[h.byName, h.byRole && cap(String(h.byRole).replace(/[-_]/g, ' ')), when(h.at)].filter(Boolean).join(' · ')}</small>{h.reason && <q>{h.reason}</q>}</li>)}</ol>
      </section>}
    </div>
  </div>;
}
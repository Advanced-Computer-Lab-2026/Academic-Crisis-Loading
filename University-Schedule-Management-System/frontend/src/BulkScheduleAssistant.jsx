import { useEffect, useState } from 'react';
import FinancialStatistics from './FinancialStatistics.jsx';
import AppConfirmDialog from './AppConfirmDialog.jsx';

const BADGE = { waiting: 'Waiting', working: 'Building', pending: 'Awaiting confirmation', ready: 'Ready for review', built: 'Draft built', processed: 'Processed', blocked: 'Blocked', skipped: 'Skipped', cancelled: 'Canceled', error: 'Failed' };
const logTime = value => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const STATUS_LABEL = { any: 'Any status', draft: 'Draft', ready: 'Ready for review', processed: 'Processed' };

const ICONS = { check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18', arrow: 'M5 12h14m-5-5l5 5-5 5', play: 'M8 5v14l11-7z', spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z', info: 'M12 8h.01M11 12h1v5h1M12 3a9 9 0 100 18 9 9 0 000-18z', users: 'M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM21 19v-1a4 4 0 00-3-3.9M15.5 3.2a3.5 3.5 0 010 6.6', chev: 'm6 9 6 6 6-6', clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', alert: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z', minus: 'M6 12h12', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19a2 2 0 012-2h13', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5' };
const Ic = ({ n, s = 16 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n]} /></svg>;

// ---- Turn the agent's raw log lines into readable activity (display only) ----
const STEP_OF = { add_all_mandatory_courses: 'courses', list_eligible_courses: 'courses', add_course: 'courses', remove_course: 'courses', ai_choose_courses: 'courses', assign_slot: 'groups', remove_slot: 'groups', ai_choose_groups: 'groups', get_course_slots: 'groups', validate_draft: 'check', save_draft: 'save', mark_ready: 'review', process_schedule: 'review' };
const typeName = t => (t ? t[0].toUpperCase() + t.slice(1) : '');
const typeShort = t => ({ lecture: 'Lec', tutorial: 'Tut', lab: 'Lab' }[t] || typeName(t));
const secs = ms => `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s`;
const ACT = {
  add_course: a => [`Added ${a.courseCode}`, `add ${a.courseCode}`],
  remove_course: a => [`Removed ${a.courseCode}`, `remove ${a.courseCode}`],
  assign_slot: a => [`${a.courseCode} · ${typeName(a.type)} → group ${a.group}`, `assign ${a.courseCode} ${a.type || ''} to group ${a.group}`],
  remove_slot: a => [`Released ${a.courseCode} ${typeName(a.type)}`, `release ${a.courseCode} ${a.type || ''}`],
  add_all_mandatory_courses: () => ['Added mandatory courses', 'add mandatory courses'],
  list_eligible_courses: () => ['Loaded eligible courses', 'load eligible courses'],
  get_draft: () => ['Loaded the draft', 'load the draft'],
  validate_draft: () => ['Checked for conflicts', 'check the schedule'],
  save_draft: () => ['Saved the draft', 'save the draft'],
  mark_ready: () => ['Sent for student review', 'send for review'],
  process_schedule: () => ['Processed the schedule', 'process the schedule'],
  ai_choose_courses: () => ['AI picked courses', 'pick courses'],
  ai_choose_groups: () => ['AI picked class groups', 'pick class groups'],
  ai_explain_blockers: () => ['AI explained the problems', 'explain the problems']
};
function describeLog(raw) {
  const m = String(raw || '').replace(/\s+/g, ' ').trim();
  const built = m.match(/^built in (\d+)ms(?: with (\d+) AI calls?)?/i);
  if (built) { const ai = +built[2] || 0; return { tone: 'done', text: `Finished in ${secs(+built[1])}${ai ? ` · ${ai} AI call${ai === 1 ? '' : 's'}` : ''}`, ms: +built[1] }; }
  if (/^asking the AI/i.test(m)) return { tone: 'ai', text: 'Asking the AI…' };
  const tool = (m.match(/^([a-z_]+)/) || [])[1] || '';
  let args = {};
  const j = m.match(/\{.*\}/);
  if (j) { try { args = JSON.parse(j[0]); } catch { /* keep raw */ } }
  const failed = /FAILED|failed|could not|error/i.test(m);
  const step = STEP_OF[tool];
  if (ACT[tool]) {
    const [doneText, action] = ACT[tool](args);
    if (failed) { const why = (m.match(/FAILED:?\s*(.*)$/i) || m.match(/^[a-z_]+:\s*(.*?)(?:\s*\(\d+ms\))?$/) || [])[1]; return { tone: 'fail', tool, args, step, text: `Couldn't ${action}${why ? ` — ${why}` : ''}` }; }
    const reason = (m.match(/\)\s*-\s*(.+)$/) || [])[1];
    return { tone: tool.startsWith('ai_') ? 'ai' : 'ok', tool, args, step, text: reason ? `${doneText} — ${reason}` : doneText };
  }
  const clean = m.replace(/\s*\(\d+ms\)/g, '').replace(/^\W+/, '');
  return { tone: failed ? 'fail' : 'info', text: clean ? clean[0].toUpperCase() + clean.slice(1) : '' };
}
function analyze(entries, stepKeys) {
  const courses = new Map(); const lines = []; let top = -1; let ms = null;
  for (const e of entries) {
    const d = describeLog(e.message);
    if (!d.text) continue;
    lines.push({ ...d, at: e.at });
    if (d.ms) ms = d.ms;
    const idx = stepKeys.indexOf(d.step);
    if (idx > top) top = idx;
    if (d.tone === 'fail') continue;
    const a = d.args || {};
    if (d.tool === 'add_course' && a.courseCode) { if (!courses.has(a.courseCode)) courses.set(a.courseCode, new Map()); }
    else if (d.tool === 'remove_course') courses.delete(a.courseCode);
    else if (d.tool === 'assign_slot' && a.courseCode) { if (!courses.has(a.courseCode)) courses.set(a.courseCode, new Map()); courses.get(a.courseCode).set(a.type, a.group); }
    else if (d.tool === 'remove_slot' && courses.has(a.courseCode)) courses.get(a.courseCode).delete(a.type);
  }
  return { courses: [...courses].map(([code, g]) => ({ code, groups: [...g] })), lines, top, ms };
}
const stepState = (i, top, state) => {
  if (['ready', 'built', 'processed'].includes(state)) return 'done';
  const cur = Math.max(top, 0);
  if (state === 'working') return i < cur ? 'done' : i === cur ? 'active' : 'idle';
  if (state === 'blocked' || state === 'error') return i < cur ? 'done' : i === cur ? 'fail' : 'idle';
  if (state === 'cancelled') return i <= top ? 'done' : 'idle';
  return 'idle';
};
const TONE = {
  built: ['var(--status-violet-bar, #8e6bd8)', 'check'], ready: ['var(--status-blue-bar, #5b7fe8)', 'check'], processed: ['var(--status-green-bar, #55a868)', 'check'],
  working: ['var(--md-primary)', 'spark'], pending: ['var(--status-amber-bar, #d9a93f)', 'clock'], waiting: ['var(--status-amber-bar, #d9a93f)', 'clock'],
  blocked: ['var(--status-red-bar, #d65c42)', 'alert'], error: ['var(--status-red-bar, #d65c42)', 'alert'], skipped: ['var(--md-outline, #98a2b8)', 'minus'], cancelled: ['var(--md-outline, #98a2b8)', 'minus']
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const hueOf = text => [...String(text || '?')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const initialsOf = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const firstLine = t => String(t || '').split('\n')[0];
// Keeps the batch report visible while the advisor opens individual schedules.
export default function BulkScheduleAssistant({ students, terms, selectedTermId, onTermChange, sourceStatus, onSourceStatusChange, targetStatus, onTargetStatusChange, termsError, onRetryTerms, job, error, running, controlBusy, canStart, onStart, onControl, onConfirm, loadDrafts }) {
  const [ask, setAsk] = useState(null);
  const [acceptHidden, setAcceptHidden] = useState(false);
  useEffect(() => { setAcceptHidden(false); }, [job?.id, job?.awaitingAcceptance]);
  const [selectedMetric, setSelectedMetric] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [studentChoice, setStudentChoice] = useState('all');
  useEffect(() => { if (selectedId != null) document.getElementById(`bsa-card-${selectedId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [selectedId]);
  const selectedStudentId = studentChoice.startsWith('student:') ? studentChoice.slice('student:'.length) : '';
  const selectedStudent = students.find(student => String(student.id) === selectedStudentId);
  const buildStudents = studentChoice === 'all' ? students : selectedStudent ? [selectedStudent] : [];
  // One student: the current status is that student's real status for the chosen term (not a choice).
  const selectedTerm = terms.find(t => String(t.id || t._id) === String(selectedTermId));
  const [studentStatus, setStudentStatus] = useState({ loading: false, phase: null, error: '' });
  useEffect(() => {
    if (!selectedStudentId) { setStudentStatus({ loading: false, phase: null, error: '' }); onSourceStatusChange?.('any'); return undefined; }
    if (!selectedTerm || !loadDrafts) return undefined;
    let stale = false;
    setStudentStatus({ loading: true, phase: null, error: '' });
    const year = value => String(value || '').replace('/', '-');
    Promise.resolve(loadDrafts(selectedStudentId)).then(drafts => {
      if (stale) return;
      const latest = (drafts || [])
        .filter(d => d.term === selectedTerm.season && year(d.academicYear) === year(selectedTerm.academicYear))
        .sort((x, y) => new Date(y.updatedAt || 0) - new Date(x.updatedAt || 0))[0];
      const phase = !latest ? null : latest.phase || (/process/i.test(String(latest.status)) ? 'processed' : /ready/i.test(String(latest.status)) ? 'ready' : 'draft');
      setStudentStatus({ loading: false, phase, error: '' });
      onSourceStatusChange?.(phase || 'any');
    }).catch(failure => { if (!stale) setStudentStatus({ loading: false, phase: null, error: failure.message || 'Could not load the status.' }); });
    return () => { stale = true; };
  }, [selectedStudentId, selectedTerm?.season, selectedTerm?.academicYear]); // eslint-disable-line react-hooks/exhaustive-deps
  const statusPending = Boolean(selectedStudentId) && (studentStatus.loading || Boolean(studentStatus.error));
  const results = job?.results || [];
  const finished = results.filter(r => !['waiting', 'working'].includes(r.state)).length;
  const retry = results.filter(r => ['blocked', 'error', 'cancelled'].includes(r.state)).map(r => ({ id: r.studentId, name: r.name }));
  const draftCount = results.filter(r => r.state === 'built').length;
  const readyCount = results.filter(r => r.state === 'ready').length;
  const processedCount = results.filter(r => r.state === 'processed').length;
  const blockedCount = results.filter(r => r.state === 'blocked' || r.state === 'error').length;
  const skippedCount = results.filter(r => r.state === 'skipped' || r.state === 'cancelled').length;
  const activeCount = results.filter(r => r.state === 'working' || r.state === 'pending').length;
  const waitingCount = results.filter(r => r.state === 'waiting').length;
  const okCount = draftCount + readyCount + processedCount;
  const statusNote = targetStatus === 'ready'
    ? 'Valid schedules will be saved and shared with students for review. Schedules with blockers stay as drafts.'
    : targetStatus === 'processed'
      ? 'Valid schedules will be finalized after confirmation. The server will block schedules with unresolved checks or approvals.'
      : 'Schedules end as drafts. Existing Ready or Processed schedules are returned to Draft and hidden from students.';
  const studentScopeNote = studentChoice === 'all'
    ? `All ${students.length} students are selected`
    : `${selectedStudent?.name || 'The selected student'} is selected`;
  const termLabel = selectedTerm ? `${selectedTerm.season} ${selectedTerm.academicYear}` : 'this term';
  const sourceNote = selectedStudentId
    ? studentStatus.loading ? `Checking ${selectedStudent?.name || 'the student'}'s ${termLabel} schedule…`
      : studentStatus.error ? `Could not read ${selectedStudent?.name || 'the student'}'s current status: ${studentStatus.error}`
        : studentStatus.phase ? `${selectedStudent?.name}'s ${termLabel} schedule is currently ${STATUS_LABEL[studentStatus.phase]}.`
          : `${selectedStudent?.name} has no ${termLabel} schedule yet; a new one is built.`
    : sourceStatus === 'any'
    ? `${studentScopeNote}; existing schedules are moved toward the target status.`
    : `${studentScopeNote}. Only schedules currently in ${STATUS_LABEL[sourceStatus]} for this term are changed.`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const startBuild = (list = buildStudents, term = undefined, status = targetStatus, source = sourceStatus) => {
    const termObj = term || terms.find(t => String(t.id || t._id) === String(selectedTermId));
    const termName = termObj ? `${termObj.season} ${termObj.academicYear}` : 'the selected term';
    const who = list.length === 1 ? (list[0].name || '1 student') : plural(list.length, 'student');
    const outcome = status === 'processed'
      ? { text: 'Valid schedules are finalized. Students can download them but cannot request changes.', tone: 'warn' }
      : status === 'ready'
        ? { text: 'Valid schedules are shared with students for review.' }
        : source === 'draft'
          ? { text: 'Schedules stay as drafts. Students see nothing.' }
          : { text: 'Shared or processed schedules go back to Draft and are hidden from students.', tone: 'warn' };
    setAsk({
      title: list.length === 1 ? `Are you sure you want to build ${who}'s schedule?` : `Are you sure you want to build schedules for ${who}?`,
      points: [
        { text: `${termName} · ${STATUS_LABEL[source]} → ${STATUS_LABEL[status]}` },
        outcome,
        { text: 'Schedules with blockers stay as drafts. You review the results before they apply.' }
      ],
      confirmLabel: 'Yes, build',
      onConfirm: () => { setAsk(null); return onStart?.(list, term, status, source); }
    });
  };
  const askPause = () => setAsk({
    title: 'Are you sure you want to pause the build?',
    points: [{ text: 'No new schedules start until you resume.' }, { text: 'Finished schedules are kept.' }],
    confirmLabel: 'Yes, pause',
    onConfirm: () => { setAsk(null); return onControl?.('pause'); }
  });
  const askResume = () => setAsk({
    title: 'Are you sure you want to resume the build?',
    points: [{ text: 'Waiting students start building again.' }, { text: 'You can pause or cancel at any time.' }],
    confirmLabel: 'Yes, resume',
    onConfirm: () => { setAsk(null); return onControl?.('resume'); }
  });
  const askCancel = () => setAsk({
    title: 'Are you sure you want to cancel the build?',
    points: [
      { text: 'Schedules being built now finish, then the build stops.' },
      { text: 'Students who have not started are skipped. You can retry them later.', tone: 'warn' }
    ],
    cancelLabel: 'Keep building',
    confirmLabel: 'Yes, cancel build',
    danger: true,
    onConfirm: () => { setAsk(null); return onControl?.('cancel'); }
  });

  const jobTarget = job?.targetStatus || targetStatus;
  const stepList = [['courses', 'Courses'], ['groups', 'Groups'], ['check', 'Check'], ['save', 'Save'], ...(jobTarget === 'draft' ? [] : [['review', jobTarget === 'processed' ? 'Process' : 'Send']])];
  const stepKeys = stepList.map(s => s[0]);
  const logs = (job?.logs || []).slice(-300);
  const forStudent = r => logs.filter(e => (e.studentId != null && String(e.studentId) === String(r.studentId)) || (e.studentId == null && e.name && e.name === r.name));
  const headline = job ? `${job.done ? job.cancelled ? 'Batch canceled' : 'Batch complete' : job.paused ? 'Build paused' : job.cancelRequested ? 'Canceling after current work' : 'Updating schedules'}` : '';
  const statisticItems = [
    { key: 'built', label: 'Draft built', value: draftCount, unit: 'students', color: 'var(--status-violet-bar)' },
    { key: 'ready', label: 'Ready for review', value: readyCount, unit: 'students', color: 'var(--status-blue-bar)' },
    { key: 'processed', label: 'Processed', value: processedCount, unit: 'students', color: 'var(--status-green-bar)' },
    { key: 'active', label: 'In progress', value: activeCount, unit: 'students', color: 'var(--md-primary)' },
    { key: 'attention', label: 'Need attention', value: blockedCount, unit: 'students', color: 'var(--status-red-bar)' },
    { key: 'skipped', label: 'Skipped', value: skippedCount, unit: 'students', color: 'var(--md-outline)' },
    { key: 'waiting', label: 'Waiting', value: waitingCount, unit: 'students', color: 'var(--status-amber-bar)' }
  ];
  const selectedStates = {
    built: ['built'],
    ready: ['ready'],
    processed: ['processed'],
    active: ['working', 'pending'],
    attention: ['blocked', 'error'],
    skipped: ['skipped', 'cancelled'],
    waiting: ['waiting']
  }[selectedMetric];
  const visibleResults = selectedStates ? results.filter(result => selectedStates.includes(result.state)) : results;
  const selectStatistic = key => setSelectedMetric(current => current === key ? '' : key);
  const statsSummary = [
    headline,
    `${finished}/${results.length} students`,
    job?.term ? `${job.term.season} ${job.term.academicYear}` : '',
    job?.sourceStatus && job.sourceStatus !== 'any' ? `From: ${STATUS_LABEL[job.sourceStatus]}` : '',
    job?.targetStatus ? `Target: ${STATUS_LABEL[job.targetStatus] || job.targetStatus}` : ''
  ].filter(Boolean).join(' · ');
  const buttonLabel = running ? 'Updating schedules…' : sourceStatus !== 'any'
    ? `${STATUS_LABEL[sourceStatus]} → ${STATUS_LABEL[targetStatus]} · ${buildStudents.length}`
    : targetStatus === 'ready' ? `Build & send for review · ${buildStudents.length}` : targetStatus === 'processed' ? `Build & process · ${buildStudents.length}` : job?.done ? 'Build again' : `Build drafts · ${buildStudents.length}`;

  return (
    <section className="bsa-box" aria-label="Schedule assistant" aria-busy={running}>
      <style>{`
.bsa-box{position:relative;margin:0 0 18px;padding:22px;border-radius:24px;background:var(--md-surface-c);border:1px solid var(--md-outline-v);display:grid;gap:18px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.05),0 12px 40px rgba(0,0,0,.06)}
.bsa-box::before{content:"";position:absolute;top:-140px;right:-100px;width:360px;height:360px;border-radius:50%;background:radial-gradient(circle,var(--md-primary-c),transparent 68%);opacity:.9;pointer-events:none}
.bsa-box>*{position:relative}
.bsa-header{display:flex;align-items:center;gap:16px}
.bsa-mark{display:grid;place-items:center;flex:none;width:54px;height:54px;border-radius:18px;background:linear-gradient(140deg,var(--md-primary),color-mix(in srgb,var(--md-primary) 55%,#b86bff));color:var(--md-on-primary);box-shadow:0 8px 20px color-mix(in srgb,var(--md-primary) 38%,transparent)}
.bsa-title{flex:1;min-width:0}
.bsa-kicker{display:block;color:var(--md-primary);font:800 .62rem/1.4 Manrope,sans-serif;letter-spacing:.16em;text-transform:uppercase}
.bsa-title h2{margin:2px 0;color:var(--md-on-surface);font:800 1.35rem/1.2 Manrope,sans-serif;letter-spacing:-.01em}
.bsa-title p{margin:0;color:var(--md-on-surface-v);font-size:.8rem;line-height:1.45}
.bsa-pill{display:inline-flex;align-items:center;gap:7px;flex:none;padding:8px 13px;border:1px solid var(--md-outline-v);border-radius:999px;background:var(--md-surface);color:var(--md-on-surface);font:700 .74rem Manrope,sans-serif;backdrop-filter:blur(6px)}
.bsa-pill svg{color:var(--md-primary)}
.bsa-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,2.1fr) auto;gap:14px;align-items:end;padding:14px;border:1px solid var(--md-outline-v);border-radius:18px;background:var(--md-surface)}
.bsa-flow{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:8px;align-items:end}
.bsa-flow-arrow{display:grid;place-items:center;width:30px;height:30px;margin-bottom:5px;border-radius:50%;background:var(--md-primary-c);color:var(--md-primary)}
.bsa-term{display:grid;gap:6px;min-width:0;color:var(--md-on-surface-v);font:800 .62rem Manrope,sans-serif;letter-spacing:.08em;text-transform:uppercase}
.bsa-term select{width:100%;padding:11px 12px;border:1px solid var(--md-outline-v);border-radius:12px;background:var(--md-surface-c);color:var(--md-on-surface);font:700 .8rem Manrope,sans-serif;text-transform:none;letter-spacing:0;transition:border-color .15s,box-shadow .15s}
.bsa-term select:hover:not(:disabled){border-color:var(--md-primary)}
.bsa-term select:focus-visible{outline:none;border-color:var(--md-primary);box-shadow:0 0 0 3px var(--md-primary-c)}
.bsa-term select:disabled{opacity:.6}
.bsa-status-fixed{display:flex;align-items:center;gap:9px;min-height:42px;box-sizing:border-box;padding:11px 12px;border:1px dashed var(--md-outline-v);border-radius:12px;background:var(--md-surface-ch,var(--md-surface-c));color:var(--md-on-surface);font:700 .8rem Manrope,sans-serif;text-transform:none;letter-spacing:0;cursor:default}
.bsa-status-fixed i{width:9px;height:9px;flex:none;border-radius:50%;background:var(--md-outline)}
.bsa-status-fixed.is-draft i{background:var(--status-violet-bar,#7C5CDB)}
.bsa-status-fixed.is-ready i{background:var(--status-blue-bar,#3B6FE0)}
.bsa-status-fixed.is-processed i{background:var(--status-green-bar,#15803D)}
.bsa-go{display:inline-flex;align-items:center;justify-content:center;gap:9px;padding:13px 22px;border:0;border-radius:14px;background:linear-gradient(135deg,var(--md-primary),color-mix(in srgb,var(--md-primary) 70%,#8f5bff));color:var(--md-on-primary);font:800 .8rem Manrope,sans-serif;white-space:nowrap;cursor:pointer;box-shadow:0 6px 18px color-mix(in srgb,var(--md-primary) 35%,transparent);transition:transform .16s ease,box-shadow .16s ease,filter .16s ease}
.bsa-go:hover:not(:disabled){transform:translateY(-2px);filter:brightness(1.06);box-shadow:0 10px 24px color-mix(in srgb,var(--md-primary) 42%,transparent)}
.bsa-go:focus-visible{outline:2px solid var(--md-primary);outline-offset:3px}
.bsa-go:disabled{opacity:.55;cursor:not-allowed;box-shadow:none}
.bsa-spin{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:bsa-spin .8s linear infinite}
@keyframes bsa-spin{to{transform:rotate(360deg)}}
.bsa-note{display:flex;gap:10px;align-items:flex-start;margin:0;padding:11px 14px;border-radius:14px;background:var(--md-surface-ch);color:var(--md-on-surface-v);font-size:.74rem;line-height:1.55}
.bsa-note svg{flex:none;margin-top:1px;color:var(--md-primary)}
.bsa-error-text{padding:11px 14px;border-radius:12px;background:var(--md-error-c);color:var(--md-on-error-c);font-size:.82rem}
.bsa-retry-terms{margin-left:8px;padding:3px 8px;border:1px solid currentColor;border-radius:7px;background:transparent;color:inherit;font:700 .72rem Manrope,sans-serif;cursor:pointer}
@keyframes bsa-pulse{50%{opacity:.55}}
.bsa-empty{margin:0;padding:18px;border:1px dashed var(--md-outline-v);border-radius:14px;color:var(--md-on-surface-v);font-size:.8rem;text-align:center}
.bsa-job-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.bsa-control{padding:9px 16px;border:1px solid var(--md-outline-v);border-radius:999px;background:var(--md-surface);color:var(--md-on-surface);font:700 .74rem Manrope,sans-serif;cursor:pointer;transition:background .15s}
.bsa-control:hover:not(:disabled){background:var(--md-surface-ch)}
.bsa-control:disabled{opacity:.55;cursor:not-allowed}
.bsa-control.is-danger{border-color:var(--md-error-c);color:var(--md-on-error-c);background:var(--md-error-c)}
.bsa-list-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.bsa-list-head h3{display:flex;align-items:center;gap:10px;margin:0;color:var(--md-on-surface);font:800 1.1rem Manrope,sans-serif}
.bsa-count{display:inline-grid;place-items:center;min-width:28px;height:28px;padding:0 9px;border-radius:99px;background:var(--md-primary-c);color:var(--md-primary);font:800 .76rem Manrope,sans-serif}
.bsa-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;border:0;border-radius:999px;background:var(--md-primary-c);color:var(--md-primary);font:800 .72rem Manrope,sans-serif;cursor:pointer}
.bsa-list{display:grid;grid-auto-flow:dense;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;margin:0;padding:0;list-style:none}
.bsa-card{position:relative;display:flex;flex-direction:column;border:1px solid color-mix(in srgb,var(--c) 30%,var(--md-outline-v));border-radius:22px;background:var(--md-surface);overflow:hidden;transition:transform .2s ease,box-shadow .2s ease}
.bsa-card::before{content:"";position:absolute;inset:0 0 auto 0;height:5px;z-index:2;background:linear-gradient(90deg,var(--c),color-mix(in srgb,var(--c) 45%,#fff))}
.bsa-card:hover{transform:translateY(-4px);box-shadow:0 16px 36px color-mix(in srgb,var(--c) 24%,transparent)}
.bsa-card.is-working::before{background-image:linear-gradient(90deg,var(--c),rgba(255,255,255,.75),var(--c));background-size:200% 100%;animation:bsa-slide 1.4s linear infinite}
@keyframes bsa-slide{to{background-position:-200% 0}}
.bsa-card.is-blocked,.bsa-card.is-error{box-shadow:0 0 0 3px color-mix(in srgb,var(--c) 16%,transparent)}
.bsa-card.is-skipped,.bsa-card.is-cancelled,.bsa-card.is-waiting{opacity:.84}
.bsa-hero{position:relative;display:flex;align-items:center;gap:13px;padding:22px 16px 14px;overflow:hidden;background:linear-gradient(135deg,color-mix(in srgb,var(--c) 22%,var(--md-surface)),color-mix(in srgb,var(--c) 5%,var(--md-surface)) 72%)}
.bsa-hero::after{content:"";position:absolute;right:-34px;top:-40px;width:130px;height:130px;border-radius:50%;background:color-mix(in srgb,var(--c) 14%,transparent)}
.bsa-avatar{position:relative;z-index:1;display:grid;place-items:center;flex:none;width:52px;height:52px;border-radius:50%;background:var(--md-primary-c);color:color-mix(in srgb,var(--md-primary) 82%,#000);font:800 .95rem Manrope,sans-serif;letter-spacing:.02em}
.bsa-card-id{position:relative;z-index:1;flex:1;min-width:0;display:grid;gap:3px}
.bsa-student{color:var(--md-on-surface);font:800 .95rem/1.25 Manrope,sans-serif;overflow-wrap:anywhere}
.bsa-sub{color:var(--md-on-surface-v);font:700 .68rem Manrope,sans-serif}
.bsa-badge{position:relative;z-index:1;display:inline-flex;align-items:center;gap:6px;flex:none;padding:6px 12px;border-radius:999px;background:color-mix(in srgb,var(--c) 86%,#000);color:#fff;font:800 .68rem Manrope,sans-serif;box-shadow:0 4px 12px color-mix(in srgb,var(--c) 40%,transparent)}
.bsa-badge.is-working svg{animation:bsa-pulse 1s ease-in-out infinite}
.bsa-card-body{display:grid;gap:12px;padding:14px 16px 16px}
.bsa-bubble{display:flex;gap:9px;align-items:flex-start;margin:0;padding:10px 12px;border-radius:4px 14px 14px 14px;background:color-mix(in srgb,var(--c) 11%,var(--md-surface-c));color:var(--md-on-surface);font-size:.78rem;line-height:1.5;font-weight:600}
.bsa-bubble svg{flex:none;margin-top:2px;color:var(--c)}
.bsa-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px}
.bsa-tile{display:grid;justify-items:start;gap:3px;padding:10px;border-radius:14px;background:color-mix(in srgb,var(--t) 12%,var(--md-surface-c));color:var(--md-on-surface-v);font:700 .64rem Manrope,sans-serif}
.bsa-tile svg{box-sizing:content-box;padding:4px;border-radius:8px;background:color-mix(in srgb,var(--t) 22%,transparent);color:color-mix(in srgb,var(--t) 80%,var(--md-on-surface))}
.bsa-tile b{color:var(--md-on-surface);font:800 1.15rem/1.1 Manrope,sans-serif;font-variant-numeric:tabular-nums}
.bsa-tl{display:grid;margin:0;padding:0;list-style:none}
.bsa-tl-item{position:relative;display:flex;gap:12px;padding-bottom:16px}
.bsa-tl-item:last-child{padding-bottom:0}
.bsa-tl-item::before{content:"";position:absolute;left:12px;top:26px;bottom:-2px;width:2px;background:var(--md-outline-v)}
.bsa-tl-item:last-child::before{display:none}
.bsa-tl-item.done::before{background:var(--status-green-bar,#55a868)}
.bsa-tl-dot{position:relative;z-index:1;display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--md-outline-v);background:var(--md-surface);color:#fff}
.bsa-tl-item.done .bsa-tl-dot{border-color:var(--status-green-bar,#55a868);background:var(--status-green-bar,#55a868)}
.bsa-tl-item.fail .bsa-tl-dot{border-color:var(--status-red-bar,#d65c42);background:var(--status-red-bar,#d65c42)}
.bsa-tl-item.active .bsa-tl-dot{border-color:var(--md-primary);box-shadow:0 0 0 4px var(--md-primary-c)}
.bsa-tl-item.active .bsa-tl-dot::after{content:"";width:8px;height:8px;border-radius:50%;background:var(--md-primary);animation:bsa-pulse 1.1s ease-in-out infinite}
.bsa-tl-item.result .bsa-tl-dot{border-color:var(--c);background:var(--c);box-shadow:0 0 0 4px color-mix(in srgb,var(--c) 18%,transparent)}
.bsa-tl-item>div{display:grid;gap:1px;min-width:0;padding-top:2px}
.bsa-tl-item b{color:var(--md-on-surface);font:800 .84rem Manrope,sans-serif}
.bsa-tl-item small{color:var(--md-on-surface-v);font-size:.75rem;line-height:1.45}
.bsa-tl-item.idle b,.bsa-tl-item.idle small{opacity:.55}
.bsa-tl-item.result b{color:color-mix(in srgb,var(--c) 75%,var(--md-on-surface));font-size:.9rem}
.bsa-courses{display:flex;flex-wrap:wrap;gap:7px}
.bsa-course{display:inline-flex;align-items:center;gap:7px;padding:5px 6px 5px 10px;border-radius:11px;border-left:4px solid var(--ch);background:color-mix(in srgb,var(--ch) 11%,var(--md-surface-c));color:var(--md-on-surface);font:800 .7rem Manrope,sans-serif}
.bsa-course em{display:inline-flex;gap:3px;font-style:normal}
.bsa-course.is-bare{padding-right:10px}
.bsa-tag{--t:var(--md-primary);padding:2px 7px;border-radius:7px;background:color-mix(in srgb,var(--t) 20%,var(--md-surface-c));color:color-mix(in srgb,var(--t) 75%,var(--md-on-surface));font:800 .6rem Manrope,sans-serif}
.bsa-tag.lecture{--t:#8e6bd8}.bsa-tag.tutorial{--t:#3f8cf0}.bsa-tag.lab{--t:#2fa56a}
.bsa-why{display:grid;gap:7px;margin:0;padding:0;list-style:none}
.bsa-why li{display:grid;gap:2px;padding:10px 12px;border-radius:13px;border-left:4px solid var(--status-red-bar,#d65c42);background:color-mix(in srgb,var(--status-red-bar,#d65c42) 13%,var(--md-surface-c));color:var(--md-on-surface);font-size:.74rem;line-height:1.45}
.bsa-why li b{font:800 .78rem Manrope,sans-serif}
.bsa-why li span{color:var(--md-on-surface-v)}
.bsa-why li em{font-style:normal;font-weight:700}
.bsa-why li em::before{content:"Fix · ";font-weight:800;color:var(--status-red-bar,#d65c42)}
.bsa-head{display:flex;flex-direction:column;flex:1;width:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.bsa-head:focus-visible{outline:3px solid var(--c);outline-offset:-3px;border-radius:22px}
.bsa-hero{width:100%;box-sizing:border-box}
.bsa-peek{display:flex;flex-direction:column;gap:10px;flex:1;padding:12px 16px 14px}
.bsa-peek-text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0;color:var(--md-on-surface-v);font-size:.76rem;line-height:1.5}
.bsa-minis{display:flex;flex-wrap:wrap;gap:6px}
.bsa-mini{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:99px;background:color-mix(in srgb,var(--t) 15%,var(--md-surface-c));color:color-mix(in srgb,var(--t) 78%,var(--md-on-surface));font:800 .66rem Manrope,sans-serif}
.bsa-open-hint{display:inline-flex;align-items:center;gap:5px;margin-top:auto;color:color-mix(in srgb,var(--c) 80%,var(--md-on-surface));font:800 .7rem Manrope,sans-serif}
.bsa-open-hint svg{transition:transform .2s}
.bsa-card:hover .bsa-open-hint svg{transform:translateY(2px)}
.bsa-chev{display:none;place-items:center;position:relative;z-index:1;flex:none;width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.28);color:#fff}
.bsa-card.is-open{grid-column:1/-1;box-shadow:0 18px 44px color-mix(in srgb,var(--c) 26%,transparent)}
.bsa-card.is-open:hover{transform:none}
.bsa-card.is-open .bsa-hero{padding:26px 22px 20px;background:linear-gradient(120deg,var(--c),color-mix(in srgb,var(--c) 58%,#000))}
.bsa-card.is-open .bsa-hero::after{background:rgba(255,255,255,.14)}
.bsa-card.is-open .bsa-avatar{width:66px;height:66px;font-size:1.2rem;box-shadow:0 6px 16px rgba(0,0,0,.22)}
.bsa-card.is-open .bsa-student{color:#fff;font-size:1.25rem;text-shadow:0 1px 3px rgba(0,0,0,.25)}
.bsa-card.is-open .bsa-sub{color:rgba(255,255,255,.88)}
.bsa-card.is-open .bsa-badge{background:#fff;color:color-mix(in srgb,var(--c) 82%,#000);box-shadow:0 6px 16px rgba(0,0,0,.2)}
.bsa-card.is-open .bsa-chev{display:grid}
.bsa-card.is-open .bsa-chev svg{transform:rotate(180deg)}
.bsa-card.is-open .bsa-card-body{gap:18px;padding:20px 22px 22px}
.bsa-cols{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:20px;align-items:start}
.bsa-col{display:grid;gap:14px;min-width:0;align-content:start}
.bsa-h{margin:0 0 8px;color:var(--md-on-surface-v);font:800 .64rem Manrope,sans-serif;letter-spacing:.12em;text-transform:uppercase}
.bsa-ainote{display:flex;gap:9px;padding:10px 12px;border-radius:14px;background:linear-gradient(135deg,color-mix(in srgb,var(--md-primary) 14%,var(--md-surface-c)),color-mix(in srgb,#b86bff 14%,var(--md-surface-c)));color:var(--md-on-surface);font-size:.76rem;line-height:1.5}
.bsa-ainote svg{flex:none;margin-top:2px;color:var(--md-primary)}
.bsa-ainote b{display:block;margin-bottom:2px;color:var(--md-primary);font:800 .62rem Manrope,sans-serif;letter-spacing:.12em;text-transform:uppercase}
.bsa-allclear{display:flex;align-items:center;gap:8px;padding:11px 13px;border-radius:13px;background:color-mix(in srgb,var(--status-green-bar,#55a868) 15%,var(--md-surface-c));color:var(--md-on-surface);font-size:.78rem;font-weight:700}
.bsa-allclear svg{color:var(--status-green-bar,#55a868)}
@media(max-width:900px){.bsa-cols{grid-template-columns:1fr}}
.bsa-more{border-top:1px dashed var(--md-outline-v);padding-top:9px}
.bsa-more summary{display:flex;align-items:center;gap:7px;color:var(--md-on-surface-v);font:700 .7rem Manrope,sans-serif;cursor:pointer;list-style:none}
.bsa-more summary::-webkit-details-marker{display:none}
.bsa-more summary svg{transition:transform .2s}
.bsa-more[open] summary svg{transform:rotate(180deg)}
.bsa-more summary span{margin-left:auto;font-weight:600;opacity:.8}
.bsa-feed{display:grid;gap:3px;max-height:220px;overflow:auto;margin:9px 0 0;padding:0 4px 0 0;list-style:none}
.bsa-feed li{display:grid;grid-template-columns:auto auto 1fr;gap:8px;align-items:baseline;padding:3px 6px;border-radius:8px;color:var(--md-on-surface-v);font-size:.72rem;line-height:1.5}
.bsa-feed li:hover{background:var(--md-surface-ch)}
.bsa-feed time{color:var(--md-outline);font:600 .66rem ui-monospace,Menlo,monospace;font-variant-numeric:tabular-nums}
.bsa-feed .t{display:grid;place-items:center;width:15px;height:15px;border-radius:50%;background:var(--md-surface-ch);color:var(--md-on-surface-v);align-self:center}
.bsa-feed .ok .t,.bsa-feed .done .t{background:var(--md-success-c);color:var(--md-on-success-c)}
.bsa-feed .ai .t{background:var(--md-primary-c);color:var(--md-primary)}
.bsa-feed .fail{color:var(--md-on-error-c)}.bsa-feed .fail .t{background:var(--md-error-c);color:var(--md-on-error-c)}
.bsa-feed .who{color:var(--md-primary);font-weight:800}
.bsa-all{padding:12px 14px;border:1px solid var(--md-outline-v);border-radius:16px;background:var(--md-surface)}
.bsa-all summary{font-size:.76rem;color:var(--md-on-surface)}
.bsa-all .bsa-feed li{grid-template-columns:auto auto auto 1fr}
.bsa-retry{justify-self:start}
@media(max-width:900px){.bsa-controls{grid-template-columns:1fr}.bsa-go{width:100%}}
@media(max-width:560px){.bsa-box{padding:16px;border-radius:20px}.bsa-flow{grid-template-columns:1fr}.bsa-flow-arrow{display:none}.bsa-list{grid-template-columns:1fr}.bsa-pill{display:none}}
@media(prefers-reduced-motion:reduce){.bsa-box *,.bsa-box *::before,.bsa-box *::after{animation:none!important;transition:none!important}}
      `}</style>
      <header className="bsa-header">
        <span className="bsa-mark" aria-hidden="true"><Ic n="spark" s={26} /></span>
        <div className="bsa-title">
          <span className="bsa-kicker">Schedule assistant</span>
          <h2>Build schedules</h2>
          <p>Choose an academic term and students for the schedule build.</p>
        </div>
        <span className="bsa-pill"><Ic n="users" s={15} />{studentChoice === 'all' ? `All ${students.length} students` : `${selectedStudent?.name || '1 student'} selected`}</span>
      </header>
      <div className="bsa-controls">
        <label className="bsa-term">
          <span>Academic term</span>
          <select aria-label="Academic term for bulk schedules" value={selectedTermId} disabled={running || job?.awaitingAcceptance || !terms.length} onChange={event => onTermChange?.(event.target.value)}>
            {!terms.length && <option value="">{termsError ? 'Terms unavailable' : 'No upcoming terms'}</option>}
            {terms.map(term => {
              const id = String(term.id || term._id);
              return <option key={id} value={id}>{term.season} {term.academicYear}</option>;
            })}
          </select>
        </label>
        <label className="bsa-term">
          <span>Build for</span>
          <select aria-label="Students to build schedules for" value={studentChoice} disabled={running || job?.awaitingAcceptance || !students.length} onChange={event => setStudentChoice(event.target.value)}>
            <option value="all">All students ({students.length})</option>
            {students.map(student => <option key={String(student.id)} value={`student:${String(student.id)}`}>{student.name || student.id}</option>)}
          </select>
        </label>
        <div className="bsa-flow">
          {selectedStudentId ? <div className="bsa-term">
            <span>Current status</span>
            <output className={`bsa-status-fixed is-${studentStatus.phase || 'none'}`} aria-label={`Current status of ${selectedStudent?.name || 'the student'}`}>
              <i aria-hidden="true" />{studentStatus.loading ? 'Checking…' : studentStatus.error ? 'Unavailable' : studentStatus.phase ? STATUS_LABEL[studentStatus.phase] : 'No schedule yet'}
            </output>
          </div> : <label className="bsa-term">
            <span>Current status</span>
            <select aria-label="Current schedule status filter" value={sourceStatus} disabled={running || job?.awaitingAcceptance} onChange={event => onSourceStatusChange?.(event.target.value)}>
              <option value="any">Any status</option>
              <option value="draft">Draft</option>
              <option value="ready">Ready for review</option>
              <option value="processed">Processed</option>
            </select>
          </label>}
          <span className="bsa-flow-arrow" aria-hidden="true"><Ic n="arrow" s={15} /></span>
          <label className="bsa-term">
            <span>Target status</span>
            <select aria-label="Status for generated schedules" value={targetStatus} disabled={running || job?.awaitingAcceptance} onChange={event => onTargetStatusChange?.(event.target.value)}>
              <option value="draft">Draft</option>
              <option value="ready">Ready for review</option>
              <option value="processed">Processed</option>
            </select>
          </label>
        </div>
        <button type="button" className="bsa-go" disabled={running || controlBusy || job?.awaitingAcceptance || !buildStudents.length || !canStart || statusPending} onClick={() => startBuild()}>
          {running ? <span className="bsa-spin" aria-hidden="true" /> : <Ic n="play" s={15} />}{buttonLabel}
        </button>
      </div>
      <p className="bsa-note"><Ic n="info" s={16} /><span>{sourceNote} {statusNote}</span></p>
      {termsError && <div className="bsa-error-text" role="alert">Could not load academic terms: {termsError}<button type="button" className="bsa-retry-terms" onClick={onRetryTerms}>Retry</button></div>}
      {error && <div className="bsa-error-text" role="alert">{error}</div>}
      {job && <>
        <FinancialStatistics
          metrics={statisticItems}
          selectedStatus={selectedMetric}
          onSelect={selectStatistic}
          ariaLabel="Bulk schedule build statistics"
          summaryLabel={statsSummary}
          centerLabel="STUDENTS"
          centerValue={results.length}
          centerSubtext={`${finished} finished`}
          insights={[
            { tone: 'amber', icon: 'clock', title: `${activeCount + waitingCount} still in the queue`, body: `${activeCount} building or awaiting confirmation · ${waitingCount} waiting to start.` },
            { tone: blockedCount ? 'red' : 'violet', icon: blockedCount ? 'alert' : 'chart', title: `${blockedCount} need attention`, body: `${skippedCount} skipped or canceled · ${okCount} completed successfully.` }
          ]}
        />
        {job.done && job.awaitingAcceptance && acceptHidden && <div className="bsa-job-controls">
          <button type="button" className="bsa-go" disabled={controlBusy} onClick={() => setAcceptHidden(false)}><Ic n="check" s={15} />Review and apply results</button>
          <span className="bsa-note">Nothing has changed yet. Choose how to apply the results.</span>
        </div>}
        {running && <div className="bsa-job-controls" aria-label="Build controls">
          {!job.cancelRequested && <>
            <button type="button" className="bsa-control" disabled={controlBusy} onClick={() => (job.paused ? askResume() : askPause())}>{job.paused ? 'Resume' : 'Pause'}</button>
            <button type="button" className="bsa-control is-danger" disabled={controlBusy} onClick={askCancel}>Cancel build</button>
          </>}
          {job.cancelRequested && <span className="bsa-note">Stopping after the currently building schedules finish…</span>}
        </div>}
        <div className="bsa-list-head">
          <h3>Students <span className="bsa-count">{visibleResults.length}</span></h3>
          {selectedMetric && <button type="button" className="bsa-chip" onClick={() => setSelectedMetric('')}>{statisticItems.find(i => i.key === selectedMetric)?.label}<Ic n="x" s={13} /></button>}
        </div>
        {visibleResults.length ? <ul className="bsa-list">
          {visibleResults.map(r => {
            const v = analyze(forStudent(r), stepKeys);
            const [tone, icon] = TONE[r.state] || TONE.waiting;
            const open = String(selectedId) === String(r.studentId);
            const code = r.studentCode || (/^[\w-]{3,14}$/.test(String(r.studentId)) ? r.studentId : '');
            const line = firstLine(r.summary).replace(/\.{2,}\s*$/, '.');
            const [mainText = '', aiNote = ''] = line.split(/\s*AI notes?:\s*/i);
            const shown = r.state === 'working' ? 'Building this schedule now…' : r.state === 'waiting' ? 'Waiting in the queue.' : mainText;
            const sumCourses = +((/(\d+)\s+courses?/i.exec(mainText) || [])[1] || 0);
            const sumHours = +((/(\d+)\s+credit hours?/i.exec(mainText) || [])[1] || 0);
            const courseTotal = v.courses.length || sumCourses;
            const groupCount = v.courses.reduce((n, c) => n + c.groups.length, 0);
            const tiles = [
              courseTotal ? ['book', 'Courses', courseTotal, '#8e6bd8', plural(courseTotal, 'course')] : null,
              sumHours ? ['star', 'Credit hours', sumHours, '#e05a9c', `${sumHours} credit hrs`] : null,
              groupCount ? ['layers', 'Groups', groupCount, '#3f8cf0', plural(groupCount, 'group')] : null,
              v.ms ? ['clock', 'Built in', secs(v.ms), '#e0a02a', secs(v.ms)] : null
            ].filter(Boolean);
            const showSteps = !['waiting', 'skipped', 'pending'].includes(r.state);
            const blockers = r.blockers || [];
            const stepInfo = { courses: courseTotal ? `${plural(courseTotal, 'course')} in the schedule` : 'No courses were added', groups: groupCount ? `${plural(groupCount, 'class group')} assigned` : 'No group changes needed', check: 'No conflicts found', save: 'Draft saved', review: jobTarget === 'processed' ? 'Schedule finalized' : 'Shared with the student' };
            return (
              <li className={`bsa-card is-${r.state}${open ? ' is-open' : ''}`} id={`bsa-card-${r.studentId}`} key={r.studentId} style={{ '--c': tone }} onKeyDown={e => { if (e.key === 'Escape' && open) setSelectedId(null); }}>
                <button type="button" className="bsa-head" aria-expanded={open} aria-controls={`bsa-body-${r.studentId}`} onClick={() => setSelectedId(cur => (String(cur) === String(r.studentId) ? null : r.studentId))}>
                  <span className="bsa-hero">
                    <span className="bsa-avatar" aria-hidden="true">{initialsOf(r.name || r.studentId)}</span>
                    <span className="bsa-card-id"><b className="bsa-student">{r.name || r.studentId}</b>{code ? <span className="bsa-sub">{code}</span> : null}</span>
                    <span className={`bsa-badge is-${r.state}`}><Ic n={icon} s={13} />{BADGE[r.state] || r.state}</span>
                    <span className="bsa-chev" aria-hidden="true"><Ic n="chev" s={16} /></span>
                  </span>
                  {!open && <span className="bsa-peek">
                    {tiles.length > 0 && <span className="bsa-minis">{tiles.map(([ic, label, , color, short]) => <span key={label} className="bsa-mini" style={{ '--t': color }}><Ic n={ic} s={11} />{short}</span>)}</span>}
                    {shown && <span className="bsa-peek-text">{shown}</span>}
                    <span className="bsa-open-hint">View details<Ic n="chev" s={13} /></span>
                  </span>}
                </button>
                {open && <div className="bsa-card-body" id={`bsa-body-${r.studentId}`}>
                  <div className="bsa-cols">
                    <div className="bsa-col">
                      {shown && <p className="bsa-bubble"><Ic n={icon} s={15} /><span>{shown}</span></p>}
                      {aiNote && <p className="bsa-ainote"><Ic n="spark" s={15} /><span><b>AI note</b>{aiNote}</span></p>}
                      {tiles.length > 0 && <div className="bsa-tiles">{tiles.map(([ic, label, value, color]) => <div key={label} className="bsa-tile" style={{ '--t': color }}><Ic n={ic} s={13} /><b>{value}</b>{label}</div>)}</div>}
                    </div>
                    <div className="bsa-col">
                      {showSteps && <div><h5 className="bsa-h">Build steps</h5><ol className="bsa-tl" aria-label="Build steps">
                        {[...stepList.map(([key, label], i) => {
                          const st = stepState(i, v.top, r.state);
                          return { key, label, st, text: st === 'fail' ? (key === 'check' ? 'Found problems' : 'Stopped here') : st === 'done' ? stepInfo[key] : st === 'active' ? 'In progress…' : 'Not reached' };
                        }), { key: 'result', label: r.state === 'working' ? 'Building' : (BADGE[r.state] || r.state), st: r.state === 'working' ? 'idle' : 'result', text: v.ms ? `Finished in ${secs(v.ms)}` : '' }].map(n => (
                          <li key={n.key} className={`bsa-tl-item ${n.st}`}>
                            <span className="bsa-tl-dot" aria-hidden="true">{n.st === 'done' ? <Ic n="check" s={13} /> : n.st === 'fail' ? <Ic n="x" s={13} /> : n.st === 'result' ? <Ic n={icon} s={13} /> : null}</span>
                            <div><b>{n.label}</b>{n.text ? <small>{n.text}</small> : null}</div>
                          </li>
                        ))}
                      </ol></div>}
                      {v.courses.length > 0 && <div><h5 className="bsa-h">Courses</h5><div className="bsa-courses" aria-label="Courses in this schedule">
                        {v.courses.map(c => <span key={c.code} className={`bsa-course${c.groups.length ? '' : ' is-bare'}`} style={{ '--ch': `hsl(${hueOf(c.code)} 68% 55%)` }}>{c.code}{c.groups.length > 0 && <em>{c.groups.map(([type, group]) => <span key={type} className={`bsa-tag ${type}`}>{typeShort(type)} {group}</span>)}</em>}</span>)}
                      </div></div>}
                      {blockers.length > 0
                        ? <div><h5 className="bsa-h">Problems ({blockers.length})</h5><ul className="bsa-why">{blockers.map((b, i) => <li key={i}><b>{b.what}</b><span>{b.why}</span>{b.fix ? <em>{b.fix}</em> : null}</li>)}</ul></div>
                        : ['ready', 'built', 'processed'].includes(r.state) && <p className="bsa-allclear"><Ic n="check" s={16} />No problems found.</p>}
                    </div>
                  </div>
                  {v.lines.length > 0 && <details className="bsa-more">
                    <summary><Ic n="chev" s={14} />Activity<span>{v.lines.length} step{v.lines.length === 1 ? '' : 's'}</span></summary>
                    <ol className="bsa-feed">{v.lines.map((l, i) => <li key={i} className={l.tone}><span className="t" aria-hidden="true">{l.tone === 'fail' ? <Ic n="x" s={9} /> : l.tone === 'ai' ? <Ic n="spark" s={9} /> : <Ic n="check" s={9} />}</span><time>{logTime(l.at)}</time><span>{l.text}</span></li>)}</ol>
                  </details>}
                  {job.done && ['blocked', 'error', 'cancelled'].includes(r.state) && <button type="button" className="bsa-go bsa-retry" disabled={job.awaitingAcceptance || controlBusy} onClick={() => startBuild([{ id: r.studentId, name: r.name }], job.term, job.targetStatus || targetStatus, job.sourceStatus || sourceStatus)}>Retry this student</button>}
                </div>}
              </li>
            );
          })}
        </ul> : <p className="bsa-empty">No schedules match this statistic.</p>}
        {logs.length > 0 && <details className="bsa-more bsa-all" open={running || undefined}>
          <summary><Ic n="chev" s={14} />Live activity feed<span>{running ? 'Live' : 'Saved'} · {logs.length} events</span></summary>
          <ol className="bsa-feed" role="log" aria-live="polite" aria-relevant="additions text">
            {logs.map((entry, i) => { const l = describeLog(entry.message); return l.text ? <li key={`${entry.at}-${i}`} className={l.tone}><span className="t" aria-hidden="true">{l.tone === 'fail' ? <Ic n="x" s={9} /> : l.tone === 'ai' ? <Ic n="spark" s={9} /> : <Ic n="check" s={9} />}</span><time>{logTime(entry.at)}</time>{entry.name || entry.studentId ? <b className="who">{entry.name || entry.studentId}</b> : <span />}<span>{l.text}</span></li> : null; })}
          </ol>
        </details>}
        {job.done && retry.length > 0 && (
          <button type="button" className="bsa-go bsa-retry" disabled={job.awaitingAcceptance || controlBusy} onClick={() => startBuild(retry, job.term, job.targetStatus || targetStatus, job.sourceStatus || sourceStatus)}>Retry {retry.length} unfinished or blocked schedule{retry.length === 1 ? '' : 's'}</button>
        )}
      </>}
      {job?.done && job.awaitingAcceptance && !acceptHidden && (() => {
        const target = job.targetStatus || targetStatus;
        const applying = results.length - blockedCount - skippedCount;
        const toDraft = target === 'draft';
        return <AppConfirmDialog
          title={toDraft ? 'Save the new drafts?' : `Set ${plural(applying, 'schedule')} to ${STATUS_LABEL[target]}?`}
          points={[
            { text: toDraft ? `${plural(applying, 'schedule')} saved as drafts. Students see nothing.` : `${plural(applying, 'schedule')} built without blockers.`, tone: 'good' },
            ...(target === 'ready' ? [{ text: 'Students can see and review them.' }] : []),
            ...(target === 'processed' ? [{ text: 'They are finalized. Students can download them.', tone: 'warn' }] : []),
            ...(blockedCount ? [{ text: `${plural(blockedCount, 'schedule')} with blockers stay as drafts.`, tone: 'bad' }] : [])
          ]}
          note={toDraft ? undefined : 'Keep as drafts saves the edits without changing any status.'}
          hideCancel
          secondary={toDraft ? undefined : { label: 'Keep as drafts', onClick: () => onConfirm?.('keep-drafts') }}
          confirmLabel={toDraft ? 'Save drafts' : `Yes, set ${STATUS_LABEL[target]}`}
          busy={controlBusy}
          onClose={() => setAcceptHidden(true)}
          onConfirm={() => onConfirm?.('accept')}
        />;
      })()}
      {ask && <AppConfirmDialog {...ask} busy={controlBusy} onClose={() => setAsk(null)} />}
    </section>
  );
}
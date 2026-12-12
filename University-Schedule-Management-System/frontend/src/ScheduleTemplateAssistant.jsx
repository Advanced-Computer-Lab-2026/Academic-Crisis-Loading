import { createPortal } from 'react-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from './CourseHubParts.jsx';
import FinancialStatistics from './FinancialStatistics.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import AppConfirmDialog from './AppConfirmDialog.jsx';
import './schedule-template-assistant.css';

const AGENT_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGENT_URL) || 'http://localhost:5174';
const TERM_ORDER = ['Winter', 'Spring', 'Summer'];
const TEMPLATE_YEARS = Array.from({ length: 5 }, (_, index) => `${2025 + index}-${2026 + index}`);
const yearKey = value => String(value || '').trim().replace(/\s*\/\s*/, '-');
const yearStart = value => Number(yearKey(value).slice(0, 4)) || 0;
const activityTone = message => /failed|could not|error|conflict|blocked/i.test(String(message || '')) ? 'fail'
  : /\bAI\b|recommend/i.test(String(message || '')) ? 'ai'
    : /successfully|finished|included \d+ available/i.test(String(message || '')) ? 'done' : 'ok';
const identityMatches = (item, filters) =>
  yearKey(item.academicYear) === filters.academicYear &&
  item.term === filters.term &&
  String(item.major || '').trim().toUpperCase() === filters.major &&
  Number(item.semester) === Number(filters.semester);

function unique(values) {
  return [...new Set(values.filter(value => value != null && value !== '').map(String))];
}

function TemplateResultCard({ item, job, logs, sessionsFor, expanded, onToggle }) {
  const sessions = item.sessions || [];
  const saved = ['created', 'updated'].includes(item.state);
  const ready = item.state === 'built';
  const conflictSkipped = item.state === 'discarded' && Boolean(item.blockers?.length);
  const hasProblems = Boolean(item.missing?.length || item.blockers?.length || item.state === 'error');
  const color = item.state === 'built' ? 'var(--status-violet-bar, #8e6bd8)'
    : saved ? 'var(--status-green-bar, #55a868)'
      : item.state === 'error' ? 'var(--status-red-bar, #d65c42)'
        : item.state === 'working' ? 'var(--md-primary)'
          : 'var(--status-amber-bar, #d9a93f)';
  const badge = item.state === 'built' && item.blockers?.length ? 'Conflict found'
    : item.state === 'built' ? 'Ready to review'
    : item.state === 'working' ? 'Building'
      : item.state === 'waiting' ? 'Waiting'
        : item.state === 'created' ? 'Created'
          : item.state === 'updated' ? 'Updated'
            : item.state === 'discarded' ? 'Discarded'
              : item.state === 'cancelled' ? 'Canceled'
                : item.state === 'error' ? 'Needs attention' : item.state;
  const generated = sessions.length > 0 && (ready || saved || job.accepted || job.discarded);
  const reviewState = job.awaitingAcceptance && ready ? 'active'
    : job.accepted || job.discarded ? 'done'
      : item.state === 'error' ? 'fail' : 'idle';
  const saveState = saved ? 'done'
    : job.applying && ready && (!item.blockers?.length || item.saveWithConflicts) ? 'active'
      : job.accepted && item.state === 'error' ? 'fail' : 'idle';
  const steps = [
    { label: 'Build session options', state: item.state === 'working' ? 'active' : generated ? 'done' : item.state === 'error' ? 'fail' : 'idle', text: generated ? `${sessions.length} available options found` : item.state === 'working' ? 'Checking published sessions…' : item.state === 'error' ? 'Could not build this group' : 'Waiting to start' },
    { label: 'Review & confirm', state: reviewState, text: reviewState === 'active' ? 'Waiting for your confirmation' : reviewState === 'done' ? job.discarded ? 'Changes discarded' : 'Review complete' : reviewState === 'fail' ? 'Review the issues below' : 'Not reached yet' },
    { label: 'Save template', state: saveState, text: saved ? `Template ${item.state} successfully` : conflictSkipped ? 'Skipped because conflicts were not selected' : saveState === 'active' ? 'Saving template…' : saveState === 'fail' ? 'Could not save this template' : 'Not saved yet' }
  ];
  const resultLogs = logs.slice(-50);

  return <article className={`sta-batch-result is-${item.state}${expanded ? ' is-open' : ''}`}
    style={{ '--sta-result-color': color }} id={`sta-result-${item.id}`}>
    <button type="button" className="sta-batch-result-toggle" aria-expanded={expanded} aria-controls={`sta-result-details-${item.id}`}
      onClick={() => onToggle(item.id)}>
      <span className="sta-batch-result-hero">
        <span className="sta-batch-avatar" aria-hidden="true">G{item.studyGroup}</span>
        <span className="sta-batch-result-title"><b>{item.name}</b><small>{item.operation === 'update' ? 'Update existing template' : 'Create new template'}</small></span>
        <span className={`sta-batch-badge is-${item.state}`}>{badge}</span>
        <span className="sta-batch-result-chevron"><Icon name="chevron" size={16}/></span>
      </span>
      {!expanded && <span className="sta-batch-result-peek">
        <span className="sta-batch-result-minis">
          <span style={{ '--sta-mini-color': 'var(--status-blue-bar)' }}><Icon name="calendar" size={12}/>{sessions.length} session options</span>
          {item.missing?.length > 0 && <span style={{ '--sta-mini-color': 'var(--status-amber-bar)' }}><Icon name="alert" size={12}/>{item.missing.length} missing</span>}
          {item.blockers?.length > 0 && <span style={{ '--sta-mini-color': 'var(--status-red-bar)' }}><Icon name="alert" size={12}/>{item.blockers.length} conflicts</span>}
        </span>
        <span className="sta-batch-result-preview-text">{item.summary || (item.state === 'working' ? 'Building this template now…' : 'Waiting in the queue.')}</span>
        <span className="sta-batch-result-open-hint">View details<Icon name="chevron" size={13}/></span>
      </span>}
    </button>
    {expanded && <div className="sta-batch-result-body" id={`sta-result-details-${item.id}`}>
      <div className="sta-batch-result-columns">
        <div className="sta-batch-result-column">
          {item.summary && <p className={`sta-batch-result-bubble${hasProblems ? ' is-problem' : ''}`}><Icon name={hasProblems ? 'alert' : 'check'} size={15}/><span>{item.summary}</span></p>}
          {item.reason && <p className="sta-batch-result-ai"><Icon name="flask" size={15}/><span><b>AI recommendation</b>{item.reason}</span></p>}
          {item.aiWarning && <p className="sta-batch-ai-warning">{item.aiWarning}</p>}
          <div className="sta-batch-result-tiles">
            <div style={{ '--sta-tile-color': 'var(--status-blue-bar)' }}><Icon name="calendar" size={14}/><b>{sessions.length}</b>Session options</div>
            <div style={{ '--sta-tile-color': 'var(--status-amber-bar)' }}><Icon name="alert" size={14}/><b>{item.missing?.length || 0}</b>Missing</div>
            <div style={{ '--sta-tile-color': 'var(--status-red-bar)' }}><Icon name="alert" size={14}/><b>{item.blockers?.length || 0}</b>Conflicts</div>
          </div>
          {item.missing?.length > 0 && <div className="sta-batch-missing"><b>Missing published sessions</b><ul>{item.missing.map((message, index) => <li key={index}>{message}</li>)}</ul></div>}
          {item.blockers?.length > 0 && <div className="sta-batch-blockers"><b>Conflicts to resolve</b><ul>{item.blockers.map((message, index) => <li key={index}>{message}</li>)}</ul></div>}
        </div>
        <div className="sta-batch-result-column">
          <div>
            <h4 className="sta-batch-result-section-title">Template progress</h4>
            <ol className="sta-batch-timeline">
              {steps.map(step => <li className={`is-${step.state}`} key={step.label}>
                <span className="sta-batch-timeline-dot" aria-hidden="true">{step.state === 'done' ? <Icon name="check" size={13}/> : step.state === 'fail' ? <Icon name="close" size={12}/> : null}</span>
                <div><b>{step.label}</b><small>{step.text}</small></div>
              </li>)}
            </ol>
          </div>
          <div>
            <h4 className="sta-batch-result-section-title">Published session options <span>{sessions.length}</span></h4>
            {sessions.length ? <ul className="sta-batch-session-list">{sessions.map((session, index) => {
              const meetings = sessionsFor({ ...session, ...item });
              const recommended = (item.recommendations || []).some(recommendation =>
                recommendation.courseCode === session.courseCode &&
                recommendation.activityType === session.activityType &&
                String(recommendation.groupNumber) === String(session.groupNumber)
              );
              return <li key={`${session.courseCode}-${session.activityType}-${session.groupNumber}-${index}`}>
                <span className={`sta-batch-session-type is-${session.activityType}`}>{session.activityType}</span>
                <div><b>{session.courseCode}</b><small>Group {session.groupNumber}{recommended ? ' · AI suggested' : ''}</small>
                  <span>{meetings.map(slot => `${slot.day} ${slot.startTime}–${slot.endTime}${slot.room ? ` · ${slot.room}` : ''}`).join(' · ') || 'Meeting details unavailable'}</span>
                </div>
              </li>;
            })}</ul> : <p className="sta-batch-detail-empty">{item.state === 'working' ? 'Session options are being checked…' : 'No published session options are available for this study group.'}</p>}
          </div>
        </div>
      </div>
      {resultLogs.length > 0 && <details className="sta-batch-result-activity">
        <summary><Icon name="chevron" size={14}/> Activity<span>{resultLogs.length} step{resultLogs.length === 1 ? '' : 's'}</span></summary>
        <ol>{resultLogs.map((entry, index) => <li key={`${entry.at}-${index}`}><time>{new Date(entry.at).toLocaleTimeString()}</time><span>{entry.message}</span></li>)}</ol>
      </details>}
    </div>}
  </article>;
}

export default function ScheduleTemplateAssistant({ base, token, templates, onApplied }) {
  const [offerings, setOfferings] = useState([]);
  const [loadingOfferings, setLoadingOfferings] = useState(true);
  const [offeringsError, setOfferingsError] = useState('');
  const [filters, setFilters] = useState({ academicYear: '', term: '', major: '', semester: '' });
  const [selectedStudyGroup, setSelectedStudyGroup] = useState('');
  const [job, setJob] = useState(null);
  const [starting, setStarting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState('');
  const [selectedResultId, setSelectedResultId] = useState(null);
  const [error, setError] = useState('');
  const [completionToast, setCompletionToast] = useState(null);
  const [ask, setAsk] = useState(null);
  const clearToast = useCallback(() => setCompletionToast(null), []);
  const notify = message => setCompletionToast({ id: Date.now(), type: 'success', message });
  const root = String(base || '').replace(/\/$/, '');
  const headers = useMemo(() => token ? { Authorization: `Bearer ${token}` } : {}, [token]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingOfferings(true);
    setOfferingsError('');
    fetch(`${root}/api/offerings?status=published`, { headers, signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load published course offerings.');
        return Array.isArray(data.offerings) ? data.offerings : [];
      })
      .then(data => {
        if (controller.signal.aborted) return;
        setOfferings(data);
        const choices = data.flatMap(offering => (offering.eligibleGroups || []).map(group => ({
          academicYear: yearKey(offering.academicYear),
          term: offering.term,
          major: String(group.major || '').trim().toUpperCase(),
          semester: String(group.semester)
        }))).filter(choice => choice.academicYear && choice.term && choice.major && choice.semester);
        choices.sort((a, b) => yearStart(b.academicYear) - yearStart(a.academicYear)
          || TERM_ORDER.indexOf(a.term) - TERM_ORDER.indexOf(b.term)
          || a.major.localeCompare(b.major)
          || Number(a.semester) - Number(b.semester));
        const inRangeChoices = choices.filter(choice => TEMPLATE_YEARS.includes(choice.academicYear));
        if (inRangeChoices.length) {
          setFilters(previous => ({
            academicYear: previous.academicYear || inRangeChoices[0].academicYear,
            term: previous.term || inRangeChoices[0].term,
            major: previous.major || inRangeChoices[0].major,
            semester: previous.semester || inRangeChoices[0].semester
          }));
        }
      })
      .catch(failure => {
        if (!controller.signal.aborted) setOfferingsError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingOfferings(false);
      });
    return () => controller.abort();
  }, [root, token]);

  const choices = useMemo(() => offerings.flatMap(offering => (offering.eligibleGroups || []).map(group => ({
    academicYear: yearKey(offering.academicYear),
    term: offering.term,
    major: String(group.major || '').trim().toUpperCase(),
    semester: String(group.semester)
  }))).filter(choice => choice.academicYear && choice.term && choice.major && choice.semester), [offerings]);
  const years = TEMPLATE_YEARS;
  const terms = TERM_ORDER;
  const majors = useMemo(() => unique(choices.filter(choice => choice.academicYear === filters.academicYear && choice.term === filters.term).map(choice => choice.major)).sort(), [choices, filters.academicYear, filters.term]);
  const semesters = useMemo(() => unique(choices.filter(choice => choice.academicYear === filters.academicYear && choice.term === filters.term && choice.major === filters.major).map(choice => choice.semester))
    .sort((a, b) => Number(a) - Number(b)), [choices, filters.academicYear, filters.term, filters.major]);
  const matchedOfferings = useMemo(() => offerings.filter(offering =>
    yearKey(offering.academicYear) === filters.academicYear &&
    offering.term === filters.term &&
    (offering.eligibleGroups || []).some(group =>
      String(group.major || '').trim().toUpperCase() === filters.major &&
      String(group.semester) === filters.semester
    )
  ), [offerings, filters]);
  const groupNumbers = useMemo(() => {
    const groups = new Set();
    for (const offering of matchedOfferings) {
      for (const slot of offering.slots || []) {
        if (slot.type === 'lecture' && /^[1-9]\d*$/.test(String(slot.groupNumber))) groups.add(String(slot.groupNumber));
      }
    }
    for (const template of templates || []) {
      if (identityMatches(template, filters) && /^[1-9]\d*$/.test(String(template.studyGroup))) groups.add(String(template.studyGroup));
    }
    return [...groups].sort((a, b) => Number(a) - Number(b));
  }, [matchedOfferings, templates, filters]);
  const running = starting || (polling && !job?.done) || Boolean(job?.applying);
  const locked = running || Boolean(job?.awaitingAcceptance) || loadingOfferings;
  const canBuild = !locked && !offeringsError && matchedOfferings.length > 0 && groupNumbers.length > 0
    && filters.academicYear && filters.term && filters.major && filters.semester;

  const pollJob = useCallback(async jobId => {
    try {
      const response = await fetch(`${AGENT_URL}/agent/jobs/${jobId}`, { headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Lost the connection to the schedule assistant.');
      setJob(data);
      setError('');
      if (data.done && !data.applying) setPolling(false);
      return data;
    } catch (failure) {
      setPolling(false);
      setError(failure.message === 'Failed to fetch'
        ? 'The schedule assistant is not running. Start it with: cd agent && node --env-file=../server/.env server.mjs'
        : failure.message);
      return null;
    }
  }, [headers]);

  useEffect(() => {
    if (!polling || !job?.id || (job.done && !job.applying)) return undefined;
    const timer = setTimeout(() => pollJob(job.id), 1400);
    return () => clearTimeout(timer);
  }, [polling, job?.id, job?.done, job?.applying, job?.logs, pollJob]);

  async function startBuild() {
    setStarting(true);
    setPolling(false);
    setJob(null);
    setSelectedMetric('');
    setSelectedResultId(null);
    setError('');
    setCompletionToast(null);
    try {
      const response = await fetch(`${AGENT_URL}/agent/build-template-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ filters: { ...filters, studyGroup: selectedStudyGroup } })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'The assistant could not start the template batch.');
      setJob({ id: data.jobId, done: false, results: [], logs: [] });
      setPolling(true);
      notify(selectedStudyGroup ? `Building the template for study group ${selectedStudyGroup}.` : 'Building schedule templates for every study group.');
    } catch (failure) {
      setError(failure.message === 'Failed to fetch'
        ? 'The schedule assistant is not running. Start it with: cd agent && node --env-file=../server/.env server.mjs'
        : failure.message);
    } finally {
      setStarting(false);
    }
  }

  async function controlJob(action) {
    if (!job?.id) return;
    setControlBusy(true);
    setError('');
    try {
      const response = await fetch(`${AGENT_URL}/agent/jobs/${job.id}/${action}`, {
        method: 'POST',
        headers
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || `Could not ${action} the batch.`);
      if (action === 'pause') setJob(current => ({ ...current, paused: true }));
      if (action === 'resume') setJob(current => ({ ...current, paused: false }));
      if (action === 'cancel') setJob(current => ({ ...current, cancelRequested: true, paused: false }));
      notify(action === 'pause' ? 'Template build paused.' : action === 'resume' ? 'Template build resumed.' : 'Template build canceled. Groups in progress finish first.');
      setPolling(true);
      await pollJob(job.id);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setControlBusy(false);
    }
  }

  async function confirmJob(action) {
    if (!job?.id) return;
    setControlBusy(true);
    setError('');
    setCompletionToast(null);
    if (action === 'accept') {
      setJob(current => ({ ...current, applying: true }));
      setPolling(true);
    }
    try {
      const saveConflictedIds = action === 'accept'
        ? (job.results || []).filter(result => result.state === 'built' && result.blockers?.length && result.saveWithConflicts).map(result => result.id)
        : [];
      const response = await fetch(`${AGENT_URL}/agent/jobs/${job.id}/${action}`, {
        method: 'POST',
        headers: action === 'accept' ? { ...headers, 'Content-Type': 'application/json' } : headers,
        body: action === 'accept' ? JSON.stringify({ saveConflictedIds }) : undefined
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not apply the generated templates.');
      const appliedResults = data.results || job.results;
      const appliedCount = appliedResults.filter(result => result.state === 'created' || result.state === 'updated').length;
      const failedCount = appliedResults.filter(result => result.state === 'error').length;
      const skippedConflictCount = appliedResults.filter(result => result.state === 'discarded' && result.blockers?.length).length;
      setJob(current => ({
        ...current,
        results: appliedResults,
        applying: false,
        awaitingAcceptance: false,
        accepted: action === 'accept',
        discarded: action === 'discard'
      }));
      if (action === 'accept') setPolling(false);
      if (action === 'accept') {
        const messages = [];
        if (appliedCount) messages.push(`Saved ${appliedCount} schedule template${appliedCount === 1 ? '' : 's'}`);
        if (skippedConflictCount) messages.push(`skipped ${skippedConflictCount} conflicted template${skippedConflictCount === 1 ? '' : 's'}`);
        if (failedCount) messages.push(`${failedCount} template${failedCount === 1 ? '' : 's'} could not be saved`);
        if (!messages.length) messages.push('No templates were saved');
        setCompletionToast({
          id: Date.now(),
          type: failedCount ? 'error' : 'success',
          message: `${messages.join('; ')}.${failedCount ? ' Review the failed study groups below.' : ''}`
        });
      } else {
        setCompletionToast({ id: Date.now(), type: 'success', message: 'Generated templates were discarded without saving.' });
      }
      if (action === 'accept') onApplied?.(appliedResults);
    } catch (failure) {
      if (action === 'accept') {
        setJob(current => ({ ...current, applying: false }));
        setPolling(false);
      }
      setCompletionToast({ id: Date.now(), type: 'error', message: failure.message });
    } finally {
      setControlBusy(false);
    }
  }

  function askStart() {
    const count = selectedStudyGroup ? 1 : groupNumbers.length;
    setAsk({
      title: selectedStudyGroup ? `Are you sure you want to build the template for study group ${selectedStudyGroup}?` : `Are you sure you want to build templates for all ${count} study groups?`,
      points: [
        { text: [filters.term, filters.academicYear, filters.major, filters.semester && `semester ${filters.semester}`].filter(Boolean).join(' · ') },
        { text: 'Existing templates are updated and missing ones are created.' },
        { text: 'Nothing is saved until you review and confirm the results.', tone: 'good' }
      ],
      confirmLabel: 'Yes, build',
      onConfirm: () => { setAsk(null); return startBuild(); }
    });
  }
  const askPause = () => setAsk({
    title: 'Are you sure you want to pause the template build?',
    points: [{ text: 'No new study groups start until you resume.' }, { text: 'Finished templates are kept for your review.' }],
    confirmLabel: 'Yes, pause',
    onConfirm: () => { setAsk(null); return controlJob('pause'); }
  });
  const askResume = () => setAsk({
    title: 'Are you sure you want to resume the template build?',
    points: [{ text: 'Waiting study groups start building again.' }, { text: 'Nothing is saved until you confirm the results.', tone: 'good' }],
    confirmLabel: 'Yes, resume',
    onConfirm: () => { setAsk(null); return controlJob('resume'); }
  });
  const askCancel = () => setAsk({
    title: 'Are you sure you want to cancel the template build?',
    points: [
      { text: 'Groups being built now finish, then the build stops.' },
      { text: 'Groups that have not started are skipped.', tone: 'warn' }
    ],
    cancelLabel: 'Keep building',
    confirmLabel: 'Yes, cancel build',
    danger: true,
    onConfirm: () => { setAsk(null); return controlJob('cancel'); }
  });
  const askDiscard = () => setAsk({
    title: 'Are you sure you want to discard all generated templates?',
    points: [{ text: 'None of the generated templates are saved.', tone: 'bad' }, { text: 'Your existing templates stay as they are.' }],
    cancelLabel: 'Back to review',
    confirmLabel: 'Yes, discard all',
    danger: true,
    onConfirm: () => { setAsk(null); return confirmJob('discard'); }
  });

  const results = job?.results || [];
  const builtCount = results.filter(result => result.state === 'built').length;
  const finishedCount = results.filter(result => !['waiting', 'working'].includes(result.state)).length;
  const failureCount = results.filter(result => result.state === 'error').length;
  const conflictCount = results.filter(result => result.blockers?.length).length;
  const attentionResults = results.filter(result => result.state === 'error' || result.blockers?.length || result.missing?.length);
  const attentionCount = attentionResults.length;
  const conflictedResults = results.filter(result => result.state === 'built' && result.blockers?.length);
  const selectedConflictedCount = conflictedResults.filter(result => result.saveWithConflicts).length;
  const saveableCount = builtCount - conflictedResults.length + selectedConflictedCount;
  const conflictFreeCount = builtCount - conflictedResults.length;
  const appliedCount = results.filter(result => result.state === 'created' || result.state === 'updated').length;
  const activeCount = results.filter(result => result.state === 'working').length;
  const waitingCount = results.filter(result => result.state === 'waiting').length;
  const skippedCount = results.filter(result => ['discarded', 'cancelled'].includes(result.state)).length;
  const missingCount = results.filter(result => result.missing?.length > 0).length;
  const statisticItems = [
    { key: 'built', label: 'Ready to apply', value: builtCount, unit: 'templates', color: 'var(--status-violet-bar)' },
    { key: 'applied', label: 'Applied', value: appliedCount, unit: 'templates', color: 'var(--status-green-bar)' },
    { key: 'active', label: 'In progress', value: activeCount, unit: 'groups', color: 'var(--md-primary)' },
    { key: 'attention', label: 'Need attention', value: attentionCount, unit: 'groups', color: 'var(--status-red-bar)' },
    { key: 'waiting', label: 'Waiting', value: waitingCount, unit: 'groups', color: 'var(--status-amber-bar)' },
    { key: 'skipped', label: 'Skipped', value: skippedCount, unit: 'groups', color: 'var(--md-outline)' }
  ];
  const selectedStates = {
    built: ['built'],
    applied: ['created', 'updated'],
    active: ['working'],
    waiting: ['waiting'],
    skipped: ['discarded', 'cancelled']
  }[selectedMetric];
  const visibleResults = selectedMetric === 'attention'
    ? attentionResults
    : selectedStates ? results.filter(result => selectedStates.includes(result.state)) : results;
  const selectStatistic = key => setSelectedMetric(current => !key ? '' : current === key ? '' : key);
  const setConflictSaveChoice = (id, saveWithConflicts) => setJob(current => ({
    ...current,
    results: current.results.map(result => result.id === id ? { ...result, saveWithConflicts } : result)
  }));
  const statisticsSummary = [
    job?.applying ? 'Applying templates' : job?.done ? job.accepted ? 'Templates applied' : job.discarded ? 'Templates discarded' : job.cancelled ? 'Batch canceled' : 'Batch complete' : job?.paused ? 'Build paused' : job?.cancelRequested ? 'Canceling after current work' : 'Building templates',
    `${finishedCount}/${results.length} study groups`,
    job?.filters?.studyGroup ? `Group ${job.filters.studyGroup}` : 'All groups'
  ].filter(Boolean).join(' · ');
  const sessionsFor = item => {
    const offering = offerings.find(candidate =>
      yearKey(candidate.academicYear) === item.academicYear &&
      candidate.term === item.term &&
      candidate.courseCode === item.courseCode &&
      (candidate.eligibleGroups || []).some(group =>
        String(group.major || '').trim().toUpperCase() === item.major &&
        String(group.semester) === String(item.semester)
      )
    );
    return (offering?.slots || []).filter(slot =>
      slot.type === item.activityType && String(slot.groupNumber) === String(item.groupNumber)
    );
  };
  const updateFilter = (key, value) => {
    const hierarchy = ['academicYear', 'term', 'major', 'semester'];
    const index = hierarchy.indexOf(key);
    setFilters(current => {
      const candidates = choices.filter(choice =>
        choice[key] === value &&
        hierarchy.slice(0, index).every(previous => choice[previous] === current[previous])
      );
      const selected = candidates.find(choice =>
        hierarchy.slice(index + 1).every(next => choice[next] === current[next])
      ) || candidates[0];
      return selected ? { ...selected } : { ...current, [key]: value };
    });
    setSelectedStudyGroup('');
    setError('');
  };

  return <section className="sta-batch" aria-label="Schedule template AI assistant" aria-busy={running}>
    <header className="sta-batch-head">
      <span className="sta-batch-mark" aria-hidden="true">✦</span>
      <div className="sta-batch-title">
        <span className="sta-batch-kicker">Schedule template assistant</span>
        <h2>Build schedule templates</h2>
        <p>Choose an academic year, cohort, and study group for the template build.</p>
      </div>
      <span className="sta-batch-pill"><Icon name="users" size={15}/>{selectedStudyGroup ? `Study group ${selectedStudyGroup}` : `All ${groupNumbers.length} study groups`}</span>
    </header>
    <div className="sta-batch-filters">
      <label><span>Academic year</span><select value={filters.academicYear} disabled={locked} onChange={event => updateFilter('academicYear', event.target.value)}>
        <option value="">Choose year</option>{years.map(year => <option key={year} value={year}>{year}</option>)}
      </select></label>
      <label><span>Term</span><select value={filters.term} disabled={locked} onChange={event => updateFilter('term', event.target.value)}>
        <option value="">Choose term</option>{terms.map(term => <option key={term} value={term}>{term}</option>)}
      </select></label>
      <label><span>Major</span><select value={filters.major} disabled={locked} onChange={event => updateFilter('major', event.target.value)}>
        <option value="">Choose major</option>{majors.map(major => <option key={major} value={major}>{major}</option>)}
      </select></label>
      <label><span>Semester</span><select value={filters.semester} disabled={locked} onChange={event => updateFilter('semester', event.target.value)}>
        <option value="">Choose semester</option>{semesters.map(semester => <option key={semester} value={semester}>{semester}</option>)}
      </select></label>
      <label><span>Study group</span><select aria-label="Study group scope" value={selectedStudyGroup} disabled={locked || !groupNumbers.length} onChange={event => setSelectedStudyGroup(event.target.value)}>
        <option value="">All study groups ({groupNumbers.length})</option>
        {groupNumbers.map(group => <option key={group} value={group}>Study group {group}</option>)}
      </select></label>
      <button type="button" className="sta-batch-primary sta-batch-submit" disabled={!canBuild} onClick={askStart}>
        {running ? <span className="sta-batch-spinner" aria-hidden="true"/> : <span aria-hidden="true">▶</span>}
        {starting ? 'Starting…' : running ? 'Building templates…' : selectedStudyGroup ? `Build group ${selectedStudyGroup}` : `Build templates · ${groupNumbers.length}`}
      </button>
    </div>
    <div className="sta-batch-actions">
      <p className="sta-batch-note"><Icon name="info" size={16}/><span>Nothing is saved until you confirm. Existing templates are updated, missing ones are created, and any missing sessions are reported.</span></p>
    </div>
    {offeringsError && <p className="sta-batch-error" role="alert">{offeringsError}</p>}
    {error && <p className="sta-batch-error" role="alert">{error}</p>}
    {completionToast && createPortal(<>{completionToast.type === 'error' && <ErrorToast key={completionToast.id} topLayer message={completionToast.message}
      dismissLabel="Dismiss schedule template notification" onDismiss={clearToast}/>}
    {completionToast.type === 'success' && <LoginSuccessToast key={completionToast.id} topLayer message={completionToast.message}
      dismissLabel="Dismiss schedule template notification" onDismiss={clearToast}/>}</>, document.body)}
    {job && <>
      <FinancialStatistics
        metrics={statisticItems}
        selectedStatus={selectedMetric}
        onSelect={selectStatistic}
        ariaLabel="Schedule template build statistics"
        summaryLabel={statisticsSummary}
        centerLabel="STUDY GROUPS"
        centerValue={results.length}
        centerSubtext={`${finishedCount} finished`}
        insights={[
          { tone: 'amber', icon: 'clock', title: `${activeCount + waitingCount} still in the queue`, body: `${activeCount} building · ${waitingCount} waiting to start.` },
          { tone: attentionCount ? 'red' : 'violet', icon: attentionCount ? 'alert' : 'undo', title: `${attentionCount} group${attentionCount === 1 ? '' : 's'} need attention`, body: `${failureCount} failed · ${conflictCount} with conflicts · ${missingCount} with missing sessions.` }
        ]}
      />
      {running && !job.done && <div className="sta-batch-controls">
        {!job.cancelRequested && <>
          <button type="button" disabled={controlBusy} onClick={() => (job.paused ? askResume() : askPause())}>{job.paused ? 'Resume' : 'Pause'}</button>
          <button type="button" className="is-danger" disabled={controlBusy} onClick={askCancel}>Cancel build</button>
        </>}
        {job.cancelRequested && <span>Stopping after the currently building schedules finish…</span>}
      </div>}
      <div className="sta-batch-results">
        <div className="sta-batch-list-head">
          <h3>Study groups <span>{visibleResults.length}</span></h3>
          {selectedMetric && <button type="button" className="sta-batch-chip" onClick={() => setSelectedMetric('')}>
            {statisticItems.find(item => item.key === selectedMetric)?.label}<Icon name="x" size={13}/>
          </button>}
        </div>
        {visibleResults.length ? visibleResults.map(item => <TemplateResultCard key={item.id} item={item} job={job}
          expanded={selectedResultId === item.id}
          onToggle={id => setSelectedResultId(current => current === id ? null : id)}
          logs={(job.logs || []).filter(entry => String(entry.studentId) === String(item.id) || (!entry.studentId && entry.name === item.name))}
          sessionsFor={session => sessionsFor({ ...session, ...item })}/>) : <p className="sta-batch-empty">No study groups match this status.</p>}
      </div>
      {job.logs?.length > 0 && <details className="sta-batch-feed" open={running || undefined}>
        <summary><Icon name="chevron" size={14}/>Live activity feed<span>{running ? 'Live' : 'Saved'} · {job.logs.length} events</span></summary>
        <ol className="sta-batch-feed-list" role="log" aria-live="polite" aria-relevant="additions text">
          {job.logs.map((entry, index) => {
            const tone = activityTone(entry.message);
            return <li key={`${entry.at}-${index}`} className={tone}>
              <span className="t">{tone === 'fail' ? <Icon name="close" size={9}/> : tone === 'ai' ? <Icon name="flask" size={9}/> : <Icon name="check" size={9}/>}</span>
              <time>{new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
              {entry.name || entry.studentId ? <b className="who">{entry.name || entry.studentId}</b> : <span/>}
              <span>{entry.message}</span>
            </li>;
          })}
        </ol>
      </details>}
    </>}
    {job?.done && job.awaitingAcceptance && <div className="sta-batch-backdrop">
      <section className="sta-batch-confirm" role="dialog" aria-modal="true" aria-labelledby="sta-batch-confirm-title">
        <header className="sta-batch-confirm-head">
          <span className="sta-batch-confirm-mark"><Icon name={conflictedResults.length ? 'alert' : 'check'} size={18}/></span>
          <div><small>FINAL REVIEW</small><h3 id="sta-batch-confirm-title">Save these templates?</h3></div>
        </header>
        <p>Conflict-free templates will save automatically. Select any conflicted template below to save it anyway.</p>
        <div className="sta-batch-confirm-summary">
          <div><b>{conflictFreeCount}</b><span>Conflict-free</span></div>
          <div><b>{conflictedResults.length}</b><span>With conflicts</span></div>
          <div><b>{missingCount}</b><span>Groups missing sessions</span></div>
        </div>
        {conflictedResults.length > 0 && <fieldset className="sta-batch-conflict-options">
          <legend>Save conflicted templates anyway</legend>
          {conflictedResults.map(result => <label key={result.id}>
            <input type="checkbox" checked={Boolean(result.saveWithConflicts)} disabled={controlBusy}
              onChange={event => setConflictSaveChoice(result.id, event.target.checked)}/>
            <span><b>{result.name}</b><small>{result.blockers.join(' ')}</small></span>
          </label>)}
        </fieldset>}
        <div className="sta-batch-confirm-actions">
          <span>{saveableCount} template{saveableCount === 1 ? '' : 's'} selected</span>
          <div>
            <button type="button" className="sta-batch-secondary" disabled={controlBusy} onClick={askDiscard}>Discard all</button>
            <button type="button" className="sta-batch-primary" disabled={controlBusy} onClick={() => confirmJob('accept')}>
              {controlBusy ? 'Applying…' : saveableCount ? `Save ${saveableCount} template${saveableCount === 1 ? '' : 's'}` : 'Skip conflicted templates'}
            </button>
          </div>
        </div>
      </section>
    </div>}
    {ask && <AppConfirmDialog {...ask} busy={controlBusy || starting} onClose={() => setAsk(null)} />}
  </section>;
}
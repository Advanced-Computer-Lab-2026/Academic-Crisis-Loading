import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { makeApi, makeChat, makeRequest, prepareDraft, autoBuildWithCapacityRetry, generateTemplateSchedule } from './agent.mjs';
import { DEFAULT_MODEL, normalizeModel } from './modelConfig.mjs';

// Reads server/.env: GEMINI_API_KEY (free key from Google AI Studio) and PORT (where your API runs). The agent listens on AGENT_PORT.
const PORT = Number(process.env.AGENT_PORT || 5174);
const API_BASE = (process.env.API_BASE || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ORIGIN = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';
const MODEL = normalizeModel(process.env.AGENT_MODEL, DEFAULT_MODEL);
const FALLBACK_MODEL = normalizeModel(process.env.AGENT_FALLBACK_MODEL);
const BASE_URL = process.env.AGENT_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai/';
const KEY = process.env.AGENT_API_KEY || process.env.GEMINI_API_KEY || '';
const CONCURRENCY = Number(process.env.AGENT_CONCURRENCY || 2);
const BULK_STATUS_REASON = 'Advisor selected this target status in the schedule assistant.';
const jobs = new Map();

const send = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(JSON.stringify(body));
};
const makeModel = (onLog = () => {}) => makeChat({ baseUrl: BASE_URL, apiKey: KEY, model: MODEL, fallbackModel: FALLBACK_MODEL, onLog });
const noKey = () => !KEY && !BASE_URL.includes('localhost');

function addJobLog(job, student, message) {
  job.logs.push({
    at: new Date().toISOString(),
    studentId: student?.studentId || '',
    name: student?.name || '',
    message: String(message)
  });
  if (job.logs.length > 600) job.logs.splice(0, job.logs.length - 600);
}

async function buildStudent({ token, student, term, sourceStatus, targetStatus, onLog }) {
  onLog(`Preparing ${term.season} ${term.academicYear} schedule: ${sourceStatus} → ${targetStatus}...`);
  const request = makeRequest({ apiBase: API_BASE, token });
  const prep = await prepareDraft(request, student.id, term, targetStatus, sourceStatus);
  if (prep.skip) {
    onLog(`Skipped: ${prep.skip}`);
    return { state: 'skipped', summary: prep.skip, blockers: [] };
  }
  if (prep.alreadyAtTarget) {
    return { state: prep.alreadyAtTarget, summary: `Schedule is already ${prep.alreadyAtTarget === 'ready' ? 'ready for review' : 'processed'}.`, blockers: [] };
  }
  if (prep.readyToProcess || prep.transitionFrom) {
    return {
      state: 'pending',
      summary: 'Waiting for confirmation before changing this schedule status.',
      blockers: [],
      approvalPlan: {
        draftId: prep.draftId,
        action: prep.readyToProcess ? 'process' : 'transition',
        previousStatus: prep.readyToProcess ? 'ready' : prep.transitionFrom,
        targetStatus
      }
    };
  }
  onLog(`Using draft ${prep.draftId}.`);
  const api = makeApi({ apiBase: API_BASE, token, studentId: student.id, draftId: prep.draftId });
  if (noKey()) throw Error('Set AGENT_API_KEY or GEMINI_API_KEY in server/.env and restart the agent.');
  const result = await autoBuildWithCapacityRetry({
    api,
    instructions: '',
    chat: makeModel(onLog),
    model: MODEL,
    targetStatus: 'draft',
    saveDraft: true,
    useAI: true,
    useAIForCourses: false,
    onLog
  });
  return {
    state: result.status,
    summary: result.summary,
    blockers: result.blockers,
    ai: result.ai,
    approvalPlan: {
      draftId: prep.draftId,
      action: 'transition',
      previousStatus: 'draft',
      targetStatus: result.status === 'built' ? targetStatus : 'draft',
      statusToApply: result.status === 'built'
    }
  };
}

// One job = many students, a few at a time. The page polls GET /agent/jobs/:id for progress.
function waitForJob(job) {
  if (!job.paused || job.cancelRequested) return Promise.resolve();
  return new Promise(resolve => job.resumeWaiters.push(resolve));
}

async function runJob(job) {
  const queue = [...job.results];
  const worker = async () => {
    while (!job.cancelRequested) {
      await waitForJob(job);
      if (job.cancelRequested) break;
      const item = queue.shift();
      if (!item) break;
      item.state = 'working';
      console.log(`Student ${item.name || item.studentId}: building...`);
      addJobLog(job, item, `Starting ${job.term.season} ${job.term.academicYear}: ${job.sourceStatus} → ${job.targetStatus}.`);
      try {
        Object.assign(item, await buildStudent({
          token: job.token,
          student: { id: item.studentId },
          term: job.term,
          sourceStatus: job.sourceStatus,
          targetStatus: job.targetStatus,
          onLog: message => addJobLog(job, item, message)
        }));
      }
      catch (error) {
        console.log(`Student ${item.name || item.studentId} failed: ${error.message}`);
        addJobLog(job, item, `Failed: ${error.message}`);
        Object.assign(item, { state: 'error', summary: error.message, blockers: [{ what: 'Could not build', why: error.name === 'TimeoutError' ? 'The AI model did not answer in time.' : error.message, fix: 'Fix this, then build again.' }] });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, CONCURRENCY) }, worker));
  job.cancelled = job.cancelRequested;
  if (job.cancelled) {
    for (const item of job.results) {
      if (item.state === 'waiting') {
        item.state = 'cancelled';
        item.summary = 'Not started because the batch was canceled.';
      }
    }
  }
  job.done = true;
  job.awaitingAcceptance = true;
  if (job.cancelled) addJobLog(job, null, 'Canceled: no more students will be started.');
}

async function acceptJob(job) {
  const failures = [];
  for (const item of job.results) {
    const plan = item.approvalPlan;
    if (!plan) continue;
    const api = makeApi({ apiBase: API_BASE, token: job.token, studentId: item.studentId, draftId: plan.draftId });
    try {
      if (plan.action === 'process') {
        await api.process_schedule();
        item.state = 'processed';
        item.summary = 'Schedule processed after confirmation.';
      } else if (plan.statusToApply !== false) {
        if (plan.previousStatus === 'ready' && plan.targetStatus === 'draft') {
          await api.return_to_draft(BULK_STATUS_REASON);
        } else if (plan.previousStatus === 'processed') {
          await api.reopen(BULK_STATUS_REASON);
          if (plan.targetStatus === 'ready') await api.mark_ready();
        } else if (plan.targetStatus === 'ready') {
          await api.mark_ready();
        } else if (plan.targetStatus === 'processed') {
          await api.mark_ready();
          await api.process_schedule();
        }
        item.state = plan.targetStatus === 'ready' ? 'ready'
          : plan.targetStatus === 'processed' ? 'processed' : 'built';
        item.summary = `Schedule status changed to ${plan.targetStatus === 'ready' ? 'Ready for review' : plan.targetStatus}.`;
      }
      delete item.approvalPlan;
    } catch (error) {
      item.state = 'blocked';
      item.summary = error.message;
      item.blockers = [{ what: 'Status change', why: error.message, fix: 'Resolve the status-change requirements, then try again.' }];
      failures.push({ studentId: item.studentId, message: error.message });
      delete item.approvalPlan;
      addJobLog(job, item, `Could not apply the confirmed status: ${error.message}`);
    }
  }
  job.awaitingAcceptance = false;
  job.accepted = true;
  return failures.length ? { failures } : { message: 'Confirmed changes were applied.' };
}

async function runSingleJob(job, input) {
  const onLog = message => addJobLog(job, null, message);
  onLog(`Starting schedule build for student ${input.studentId}.`);
  try {
    const api = makeApi({ apiBase: API_BASE, token: job.token, studentId: input.studentId, draftId: input.draftId });
    job.result = await autoBuildWithCapacityRetry({
      api,
      instructions: input.instructions,
      chat: makeModel(onLog),
      model: MODEL,
      onLog
    });
  } catch (error) {
    job.error = error.name === 'TimeoutError' ? 'The AI model took too long to answer. Try again.' : error.message || 'The assistant failed.';
    onLog(`Failed: ${job.error}`);
  } finally {
    job.done = true;
  }
}

const normalizeTemplateYear = value => String(value || '').trim().replace(/\s*\/\s*/, '-');
const sameTemplateIdentity = (template, cohort) =>
  normalizeTemplateYear(template.academicYear) === cohort.academicYear &&
  String(template.term) === cohort.term &&
  String(template.major || '').trim().toUpperCase() === cohort.major &&
  Number(template.semester) === cohort.semester &&
  String(template.studyGroup) === cohort.studyGroup;
const templatePath = cohort => `/api/schedule-templates/${[
  cohort.academicYear, cohort.term, cohort.major, cohort.semester, cohort.studyGroup
].map(encodeURIComponent).join('/')}`;

async function runTemplateJob(job, offerings) {
  const queue = [...job.results];
  const worker = async () => {
    while (!job.cancelRequested) {
      await waitForJob(job);
      if (job.cancelRequested) break;
      const item = queue.shift();
      if (!item) break;
      item.state = 'working';
      addJobLog(job, { studentId: item.id, name: item.name }, `Building all published course sessions for ${item.name}...`);
      try {
        const result = await generateTemplateSchedule({
          offerings,
          studyGroup: item.studyGroup,
          instructions: job.instructions,
          chat: noKey() ? null : makeModel(message => addJobLog(job, { studentId: item.id, name: item.name }, message)),
          onLog: message => addJobLog(job, { studentId: item.id, name: item.name }, message)
        });
        const state = result.sessions.length ? 'built' : 'error';
        Object.assign(item, {
          state,
          sessions: result.sessions,
          reason: result.reason,
          missing: result.missing,
          blockers: result.blockers,
          recommendations: result.recommendations,
          aiWarning: result.aiWarning,
          summary: state === 'error'
            ? 'No available published sessions could be added for this study group.'
            : [
              `Included ${result.sessions.length} available session options`,
              result.missing.length ? `${result.missing.length} missing` : '',
              result.blockers.length ? `${result.blockers.length} schedule conflict${result.blockers.length === 1 ? '' : 's'}` : ''
            ].filter(Boolean).join('; ') + '.'
        });
        addJobLog(job, { studentId: item.id, name: item.name }, item.summary);
      } catch (error) {
        Object.assign(item, { state: 'error', summary: error.message || 'The assistant could not build this template.' });
        addJobLog(job, { studentId: item.id, name: item.name }, `Failed: ${item.summary}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, CONCURRENCY) }, worker));
  job.cancelled = job.cancelRequested;
  if (job.cancelled) {
    for (const item of job.results) {
      if (item.state === 'waiting') {
        item.state = 'cancelled';
        item.summary = 'Not started because the batch was canceled.';
      }
    }
  }
  job.done = true;
  job.awaitingAcceptance = job.results.some(item => item.state === 'built');
  if (job.cancelled) addJobLog(job, null, 'Canceled: no more study groups will be started.');
}

async function applyTemplateJob(job, saveConflictedIds = []) {
  const request = makeRequest({ apiBase: API_BASE, token: job.token });
  let templates = (await request('GET', '/api/schedule-templates')).templates || [];
  const failures = [];
  const saveConflicted = new Set(saveConflictedIds);

  for (const item of job.results) {
    if (item.state !== 'built') continue;
    if (item.blockers?.length && !saveConflicted.has(item.id)) {
      item.state = 'discarded';
      item.summary = 'Not saved because this template has schedule conflicts.';
      addJobLog(job, { studentId: item.id, name: item.name }, item.summary);
      continue;
    }
    const cohort = {
      academicYear: item.academicYear,
      term: item.term,
      major: item.major,
      semester: item.semester,
      studyGroup: item.studyGroup
    };
    const path = templatePath(cohort);
    let existing = templates.find(template => sameTemplateIdentity(template, cohort));
    item.operation = existing ? 'update' : 'create';
    const templateChanges = {
      sessions: item.sessions,
      ...(item.blockers?.length ? { allowConflicts: true } : {})
    };
    try {
      if (existing) {
        addJobLog(job, { studentId: item.id, name: item.name }, 'Updating the existing schedule template...');
        await request('PATCH', path, templateChanges);
      } else {
        addJobLog(job, { studentId: item.id, name: item.name }, 'Creating a new schedule template...');
        try {
          await request('POST', '/api/schedule-templates', { ...cohort, ...templateChanges });
        } catch (error) {
          if (error.status !== 409) throw error;
          templates = (await request('GET', '/api/schedule-templates')).templates || [];
          existing = templates.find(template => sameTemplateIdentity(template, cohort));
          if (!existing) throw error;
          item.operation = 'update';
          await request('PATCH', path, templateChanges);
        }
      }
      item.state = existing ? 'updated' : 'created';
      item.summary = `Schedule template ${item.state} successfully.`;
      addJobLog(job, { studentId: item.id, name: item.name }, item.summary);
      if (!existing) templates.push(cohort);
    } catch (error) {
      item.state = 'error';
      item.summary = error.message || 'Could not save this schedule template.';
      failures.push({ studyGroup: item.studyGroup, message: item.summary });
      addJobLog(job, { studentId: item.id, name: item.name }, `Failed to apply template: ${item.summary}`);
    }
  }

  job.awaitingAcceptance = false;
  job.accepted = true;
  return failures.length ? { failures, results: job.results } : { message: 'Template changes were applied.', results: job.results };
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const url = new URL(req.url, 'http://x');

  if (req.method === 'GET' && url.pathname.startsWith('/agent/jobs/')) {
    const job = jobs.get(url.pathname.split('/').pop());
    if (!job || job.token !== token) return send(res, 404, { message: 'Unknown job.' });
    return send(res, 200, {
      id: job.id,
      kind: job.kind,
      done: job.done,
      paused: Boolean(job.paused),
      cancelRequested: Boolean(job.cancelRequested),
      cancelled: Boolean(job.cancelled),
      awaitingAcceptance: Boolean(job.awaitingAcceptance),
      applying: Boolean(job.applying),
      accepted: Boolean(job.accepted),
      keptAsDrafts: Boolean(job.keptAsDrafts),
      filters: job.filters,
      term: job.term,
      sourceStatus: job.sourceStatus,
      targetStatus: job.targetStatus,
      results: job.results,
      logs: job.logs,
      result: job.result,
      error: job.error
    });
  }
  const controlMatch = /^\/agent\/jobs\/([^/]+)\/(pause|resume|cancel|accept|keep-drafts|discard)$/.exec(url.pathname);
  if (req.method === 'POST' && controlMatch) {
    const [, jobId, action] = controlMatch;
    const job = jobs.get(jobId);
    if (!job || job.token !== token) return send(res, 404, { message: 'Unknown job.' });
    if (!Array.isArray(job.results)) return send(res, 409, { message: 'Controls are available for bulk schedule jobs only.' });
    if (action === 'pause' || action === 'resume' || action === 'cancel') {
      if (job.done) return send(res, 409, { message: 'This job has already finished.' });
      if (action === 'pause') job.paused = true;
      if (action === 'resume') {
        job.paused = false;
        job.resumeWaiters.splice(0).forEach(resolve => resolve());
      }
      if (action === 'cancel') {
        job.cancelRequested = true;
        job.paused = false;
        job.resumeWaiters.splice(0).forEach(resolve => resolve());
      }
      return send(res, 200, { paused: Boolean(job.paused), cancelRequested: Boolean(job.cancelRequested) });
    }
    if (!job.done || !job.awaitingAcceptance) {
      return send(res, 409, { message: 'This job has no pending changes to confirm.' });
    }
    let saveConflictedIds = [];
    if (action === 'accept' && job.kind === 'template-batch') {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 200000) return send(res, 413, { message: 'Request too large.' });
      }
      let input = {};
      try { input = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { message: 'Invalid template confirmation request.' }); }
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
        (input.saveConflictedIds !== undefined &&
        (!Array.isArray(input.saveConflictedIds) || input.saveConflictedIds.some(id => typeof id !== 'string')))) {
        return send(res, 400, { message: 'Choose which conflicted templates to save.' });
      }
      saveConflictedIds = input.saveConflictedIds || [];
      const conflictedIds = new Set(job.results
        .filter(item => item.state === 'built' && item.blockers?.length)
        .map(item => item.id));
      if (new Set(saveConflictedIds).size !== saveConflictedIds.length ||
        saveConflictedIds.some(id => !conflictedIds.has(id))) {
        return send(res, 400, { message: 'The conflict-saving selection is invalid. Review the generated templates and try again.' });
      }
    }
    if (action === 'discard') {
      if (job.kind !== 'template-batch') return send(res, 409, { message: 'Discard is available for template batches only.' });
      for (const item of job.results) {
        if (item.state === 'built') {
          item.state = 'discarded';
          item.summary = 'Generated template was discarded without saving.';
        }
      }
      job.awaitingAcceptance = false;
      job.discarded = true;
      return send(res, 200, { message: 'Generated templates were discarded.', results: job.results });
    }
    if (action === 'keep-drafts') {
      if (job.kind === 'template-batch') return send(res, 409, { message: 'Template batches must be applied or discarded.' });
      job.awaitingAcceptance = false;
      job.keptAsDrafts = true;
      return send(res, 200, { message: 'Generated schedules were kept as drafts.' });
    }
    let result;
    job.applying = job.kind === 'template-batch';
    try {
      result = job.kind === 'template-batch' ? await applyTemplateJob(job, saveConflictedIds) : await acceptJob(job);
    } catch (error) {
      job.applying = false;
      return send(res, error.status || 502, { message: error.message || 'Could not apply the confirmed schedule changes.' });
    }
    job.applying = false;
    return send(res, result.failures?.length ? 207 : 200, { ...result, results: job.results });
  }
  if (req.method !== 'POST' || !['/agent/build-schedule', '/agent/build-schedule-job', '/agent/build-students', '/agent/build-template-batch'].includes(url.pathname)) return send(res, 404, { message: 'Not found' });
  if (!token) return send(res, 401, { message: 'Sign in first.' });
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 200000) return send(res, 413, { message: 'Request too large.' }); }
  let input;
  try { input = JSON.parse(raw); } catch { return send(res, 400, { message: 'Invalid request.' }); }

  if (url.pathname === '/agent/build-template-batch') {
    const rawFilters = input?.filters || {};
    const filters = {
      academicYear: normalizeTemplateYear(rawFilters.academicYear),
      term: String(rawFilters.term || ''),
      major: String(rawFilters.major || '').trim().toUpperCase(),
      semester: Number(rawFilters.semester),
      studyGroup: String(rawFilters.studyGroup || '').trim()
    };
    if (!/^\d{4}-\d{4}$/.test(filters.academicYear) ||
      !['Winter', 'Spring', 'Summer'].includes(filters.term) ||
      !filters.major || !Number.isInteger(filters.semester) || filters.semester < 1 || filters.semester > 20 ||
      (filters.studyGroup && !/^[1-9]\d*$/.test(filters.studyGroup))) {
      return send(res, 400, { message: 'Choose a valid academic year, term, major, semester, and study group.' });
    }

    try {
      const request = makeRequest({ apiBase: API_BASE, token });
      const [offeringData, templateData] = await Promise.all([
        request('GET', '/api/offerings?status=published'),
        request('GET', '/api/schedule-templates')
      ]);

      const offerings = (offeringData.offerings || []).filter(offering =>
        normalizeTemplateYear(offering.academicYear) === filters.academicYear &&
        offering.term === filters.term &&
        (offering.eligibleGroups || []).some(group =>
          String(group.major || '').trim().toUpperCase() === filters.major &&
          Number(group.semester) === filters.semester
        )
      );
      if (!offerings.length) return send(res, 400, { message: 'No published course offerings match these filters.' });

      const templates = templateData.templates || [];
      const groups = new Set();
      for (const offering of offerings) {
        for (const slot of offering.slots || []) {
          if (slot.type === 'lecture' && /^[1-9]\d*$/.test(String(slot.groupNumber))) {
            groups.add(String(slot.groupNumber));
          }
        }
      }
      for (const template of templates) {
        if (sameTemplateIdentity(template, { ...filters, studyGroup: String(template.studyGroup) })) {
          groups.add(String(template.studyGroup));
        }
      }
      if (!groups.size) return send(res, 400, { message: 'No study groups were found for these published offerings.' });
      if (filters.studyGroup && !groups.has(filters.studyGroup)) {
        return send(res, 400, { message: `Study group ${filters.studyGroup} was not found for these published offerings.` });
      }
      if (!filters.studyGroup && groups.size > 200) {
        return send(res, 400, { message: 'More than 200 study groups match these filters. Choose a specific study group and try again.' });
      }

      const selectedGroups = filters.studyGroup ? [filters.studyGroup] : [...groups].sort((a, b) => Number(a) - Number(b));
      const results = selectedGroups.map(studyGroup => {
        const cohort = { ...filters, studyGroup };
        const existing = templates.some(template => sameTemplateIdentity(template, cohort));
        const name = `${filters.major} · Semester ${filters.semester} · Study group ${studyGroup}`;
        return {
          id: [filters.academicYear, filters.term, filters.major, filters.semester, studyGroup].join('|'),
          name,
          ...cohort,
          state: 'waiting',
          operation: existing ? 'update' : 'create',
          summary: '',
          sessions: []
        };
      });

      for (const [id, old] of jobs) if (Date.now() - old.createdAt > 3600000) jobs.delete(id);
      const job = {
        id: randomUUID(),
        kind: 'template-batch',
        token,
        filters,
        instructions: String(input.instructions || '').trim().slice(0, 1000),
        createdAt: Date.now(),
        done: false,
        paused: false,
        cancelRequested: false,
        resumeWaiters: [],
        awaitingAcceptance: false,
        results,
        logs: []
      };
      jobs.set(job.id, job);
      console.log(`Building ${results.length} schedule template(s)...`);
      runTemplateJob(job, offerings);
      return send(res, 200, { jobId: job.id });
    } catch (error) {
      return send(res, error.status || 502, { message: error.message || 'The assistant could not start the template batch.' });
    }
  }

  if (url.pathname === '/agent/build-students') {
    const students = (Array.isArray(input.students) ? input.students : []).filter(s => s?.id).slice(0, 200);
    if (!students.length) return send(res, 400, { message: 'No students to build.' });
    const term = input.term && typeof input.term === 'object'
      ? { season: String(input.term.season || ''), academicYear: String(input.term.academicYear || '') }
      : null;
    if (!term?.season || !term.academicYear) return send(res, 400, { message: 'A target academic term is required.' });
    const targetStatus = String(input.targetStatus || 'draft');
    if (!['draft', 'ready', 'processed'].includes(targetStatus)) {
      return send(res, 400, { message: 'Choose Draft, Ready for review, or Processed as the target status.' });
    }
    const sourceStatus = String(input.sourceStatus || 'any');
    if (!['any', 'draft', 'ready', 'processed'].includes(sourceStatus)) {
      return send(res, 400, { message: 'Choose Any status, Draft, Ready for review, or Processed as the current status.' });
    }
    for (const [id, old] of jobs) if (Date.now() - old.createdAt > 3600000) jobs.delete(id);
    const job = {
      id: randomUUID(),
      token,
      term,
      sourceStatus,
      targetStatus,
      createdAt: Date.now(),
      done: false,
      paused: false,
      cancelRequested: false,
      resumeWaiters: [],
      results: students.map(s => ({ studentId: String(s.id), name: String(s.name || ''), state: 'waiting', summary: '', blockers: [] })),
      logs: []
    };
    jobs.set(job.id, job);
    console.log(`Building ${students.length} student schedule(s)...`);
    runJob(job);
    return send(res, 200, { jobId: job.id });
  }

  const { studentId, draftId } = input;
  const instructions = String(input.instructions || '').slice(0, 1000);
  if (!studentId || !draftId) return send(res, 400, { message: 'studentId and draftId are required.' });
  if (url.pathname === '/agent/build-schedule-job') {
    if (noKey()) return send(res, 500, { message: 'Set AGENT_API_KEY or GEMINI_API_KEY in server/.env and restart the agent.' });
    const job = { id: randomUUID(), token, createdAt: Date.now(), done: false, logs: [] };
    jobs.set(job.id, job);
    runSingleJob(job, { studentId, draftId, instructions });
    return send(res, 200, { jobId: job.id });
  }
  if (noKey()) return send(res, 500, { message: 'Set AGENT_API_KEY or GEMINI_API_KEY in server/.env and restart the agent.' });
  console.log(`Building schedule for student ${studentId} (draft ${draftId}): "${instructions}"`);
  try {
    const api = makeApi({ apiBase: API_BASE, token, studentId, draftId });
    send(res, 200, await autoBuildWithCapacityRetry({ api, instructions, chat: makeModel(), model: MODEL }));
  } catch (error) {
    console.log(`Failed: ${error.message}`);
    send(res, 502, { message: error.name === 'TimeoutError' ? 'The AI model took too long to answer. Try again.' : error.message || 'The assistant failed.' });
  }
}).listen(PORT, () => console.log(`Schedule agent on http://localhost:${PORT} -> ${API_BASE} (AI model: ${MODEL})`));
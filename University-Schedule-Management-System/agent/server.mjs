import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { makeApi, makeChat, makeRequest, prepareDraft, autoBuildWithCapacityRetry } from './agent.mjs';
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

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const url = new URL(req.url, 'http://x');

  if (req.method === 'GET' && url.pathname.startsWith('/agent/jobs/')) {
    const job = jobs.get(url.pathname.split('/').pop());
    if (!job || job.token !== token) return send(res, 404, { message: 'Unknown job.' });
    return send(res, 200, {
      id: job.id,
      done: job.done,
      paused: Boolean(job.paused),
      cancelRequested: Boolean(job.cancelRequested),
      cancelled: Boolean(job.cancelled),
      awaitingAcceptance: Boolean(job.awaitingAcceptance),
      accepted: Boolean(job.accepted),
      keptAsDrafts: Boolean(job.keptAsDrafts),
      term: job.term,
      sourceStatus: job.sourceStatus,
      targetStatus: job.targetStatus,
      results: job.results,
      logs: job.logs,
      result: job.result,
      error: job.error
    });
  }
  const controlMatch = /^\/agent\/jobs\/([^/]+)\/(pause|resume|cancel|accept|keep-drafts)$/.exec(url.pathname);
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
    if (action === 'keep-drafts') {
      job.awaitingAcceptance = false;
      job.keptAsDrafts = true;
      return send(res, 200, { message: 'Generated schedules were kept as drafts.' });
    }
    const result = await acceptJob(job);
    return send(res, result.failures?.length ? 207 : 200, { ...result, results: job.results });
  }
  if (req.method !== 'POST' || !['/agent/build-schedule', '/agent/build-schedule-job', '/agent/build-students'].includes(url.pathname)) return send(res, 404, { message: 'Not found' });
  if (!token) return send(res, 401, { message: 'Sign in first.' });
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 200000) return send(res, 413, { message: 'Request too large.' }); }
  let input;
  try { input = JSON.parse(raw); } catch { return send(res, 400, { message: 'Invalid request.' }); }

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
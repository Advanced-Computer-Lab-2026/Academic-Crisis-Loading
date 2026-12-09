import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url));
const academicYear = '2024-2025';
const offeringYear = '2024/2025';
const initialTemplates = [{
  academicYear,
  term: 'Winter',
  major: 'CS',
  semester: 1,
  studyGroup: '1',
  sessions: [{ courseCode: 'OLD', activityType: 'lecture', groupNumber: '1' }]
}];
const offerings = [
  {
    academicYear: offeringYear,
    term: 'Winter',
    courseCode: 'C1',
    eligibleGroups: [{ major: 'CS', semester: 1 }],
    slots: [
      { type: 'lecture', groupNumber: '1', day: 'Monday', startTime: '09:00', endTime: '10:00' },
      { type: 'lecture', groupNumber: '2', day: 'Tuesday', startTime: '09:00', endTime: '10:00' }
    ]
  },
  {
    academicYear: offeringYear,
    term: 'Winter',
    courseCode: 'C2',
    eligibleGroups: [{ major: 'CS', semester: 1 }],
    slots: [
      { type: 'lecture', groupNumber: '1', day: 'Monday', startTime: '10:00', endTime: '11:00' },
      { type: 'lecture', groupNumber: '2', day: 'Tuesday', startTime: '10:00', endTime: '11:00' },
      { type: 'lab', groupNumber: '10', parentGroup: '1', day: 'Wednesday', startTime: '09:00', endTime: '10:00' },
      { type: 'lab', groupNumber: '20', parentGroup: '2', day: 'Thursday', startTime: '09:00', endTime: '10:00' }
    ]
  },
  {
    academicYear: offeringYear,
    term: 'Winter',
    courseCode: 'C3',
    eligibleGroups: [{ major: 'CS', semester: 1 }],
    slots: [
      { type: 'lecture', groupNumber: '1', day: 'Friday', startTime: '09:00', endTime: '10:00' }
    ]
  }
];

function listen(server) {
  server.listen(0, '127.0.0.1');
  return once(server, 'listening').then(() => server.address().port);
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

test('template batch generates every group and applies create/update only after confirmation', async t => {
  let templates = structuredClone(initialTemplates);
  const writes = [];
  const backend = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/offerings') return send(res, 200, { offerings });
    if (req.method === 'GET' && url.pathname === '/api/schedule-templates') {
      return send(res, 200, { currentAcademicYear: '2099-2100', templates });
    }

    let body = '';
    for await (const chunk of req) body += chunk;
    const value = body ? JSON.parse(body) : {};
    if (req.method === 'PATCH' && url.pathname.startsWith('/api/schedule-templates/')) {
      writes.push({ method: 'PATCH', path: url.pathname, body: value });
      const parts = url.pathname.split('/').slice(-5).map(decodeURIComponent);
      templates = templates.map(template =>
        [template.academicYear, template.term, template.major, String(template.semester), String(template.studyGroup)].join('|') === parts.join('|')
          ? { ...template, sessions: value.sessions }
          : template
      );
      return send(res, 200, { message: 'updated' });
    }
    if (req.method === 'POST' && url.pathname === '/api/schedule-templates') {
      writes.push({ method: 'POST', path: url.pathname, body: value });
      templates.push(value);
      return send(res, 201, { message: 'created' });
    }
    if (req.method === 'POST' && url.pathname === '/chat/completions') {
      const request = JSON.parse(body);
      const prompt = JSON.parse(request.messages.at(-1).content);
      const choices = prompt.classes.map(item => ({
        course: item.course,
        type: item.type,
        group: item.options[0].group
      }));
      return send(res, 200, { choices: [{ message: { content: JSON.stringify({ choices, reason: 'Used valid published groups.' }) } }] });
    }
    return send(res, 404, { message: `Unexpected mock request: ${req.method} ${url.pathname}` });
  });
  const backendPort = await listen(backend);
  t.after(() => backend.close());

  const probe = http.createServer();
  const agentPort = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  const agentUrl = `http://127.0.0.1:${agentPort}`;
  const token = 'template-batch-test-token';
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      AGENT_PORT: String(agentPort),
      API_BASE: `http://127.0.0.1:${backendPort}`,
      AGENT_BASE_URL: `http://127.0.0.1:${backendPort}`,
      AGENT_API_KEY: 'test-key',
      ALLOWED_ORIGIN: agentUrl
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let childError = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { childError += chunk; });
  t.after(() => child.kill());

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${agentUrl}/agent/jobs/not-ready`, { headers });
      if (response.status === 404) { ready = true; break; }
    } catch {}
    if (child.exitCode != null) break;
    await delay(25);
  }
  assert.ok(ready, `Agent did not start: ${childError}`);

  const started = await fetch(`${agentUrl}/agent/build-template-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      filters: { academicYear, term: 'Winter', major: 'CS', semester: 1 },
      instructions: 'Prefer the first available group.'
    })
  });
  assert.equal(started.status, 200);
  const { jobId } = await started.json();

  let job;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const response = await fetch(`${agentUrl}/agent/jobs/${jobId}`, { headers });
    job = await response.json();
    if (job.done) break;
    await delay(25);
  }
  assert.equal(job.done, true);
  assert.equal(job.awaitingAcceptance, true);
  assert.deepEqual(job.results.map(result => result.studyGroup), ['1', '2']);
  assert.ok(job.results.every(result => result.state === 'built'));
  assert.deepEqual(job.results.map(result => result.sessions.length), [4, 3]);
  assert.match(job.results[1].missing[0], /C3: no lecture session is published for study group 2/);
  assert.deepEqual(writes, []);

  const applied = await fetch(`${agentUrl}/agent/jobs/${jobId}/accept`, {
    method: 'POST',
    headers
  });
  assert.equal(applied.status, 200);
  const appliedData = await applied.json();
  assert.deepEqual(appliedData.results.map(result => result.state), ['updated', 'created']);
  assert.deepEqual(writes.map(write => write.method), ['PATCH', 'POST']);
  assert.deepEqual(writes.map(write => write.body.sessions.length), [4, 3]);

  const secondStart = await fetch(`${agentUrl}/agent/build-template-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ filters: { academicYear, term: 'Winter', major: 'CS', semester: 1, studyGroup: '2' } })
  });
  const secondJobId = (await secondStart.json()).jobId;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const response = await fetch(`${agentUrl}/agent/jobs/${secondJobId}`, { headers });
    job = await response.json();
    if (job.done) break;
    await delay(25);
  }
  assert.deepEqual(job.results.map(result => result.studyGroup), ['2']);
  assert.equal(job.awaitingAcceptance, true);
  const discarded = await fetch(`${agentUrl}/agent/jobs/${secondJobId}/discard`, {
    method: 'POST',
    headers
  });
  assert.equal(discarded.status, 200);
  assert.ok((await discarded.json()).results.every(result => result.state === 'discarded'));
  assert.equal(writes.length, 2);

  offerings.push({
    academicYear: offeringYear,
    term: 'Winter',
    courseCode: 'C4',
    eligibleGroups: [{ major: 'CS', semester: 1 }],
    slots: [
      { type: 'lecture', groupNumber: '1', day: 'Monday', startTime: '09:30', endTime: '10:30' },
      { type: 'lecture', groupNumber: '2', day: 'Friday', startTime: '12:00', endTime: '13:00' }
    ]
  });
  const conflictStart = await fetch(`${agentUrl}/agent/build-template-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ filters: { academicYear, term: 'Winter', major: 'CS', semester: 1 } })
  });
  const conflictJobId = (await conflictStart.json()).jobId;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const response = await fetch(`${agentUrl}/agent/jobs/${conflictJobId}`, { headers });
    job = await response.json();
    if (job.done) break;
    await delay(25);
  }
  const conflictingGroup = job.results.find(result => result.studyGroup === '1');
  assert.equal(conflictingGroup.state, 'built');
  assert.ok(conflictingGroup.blockers.length > 0);
  const conflictFreeGroup = job.results.find(result => result.studyGroup === '2');
  assert.equal(conflictFreeGroup.state, 'built');
  assert.equal(conflictFreeGroup.blockers.length, 0);

  const appliedWithoutConflict = await fetch(`${agentUrl}/agent/jobs/${conflictJobId}/accept`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ saveConflictedIds: [] })
  });
  assert.equal(appliedWithoutConflict.status, 200);
  const skippedConflictResults = (await appliedWithoutConflict.json()).results;
  assert.equal(skippedConflictResults.find(result => result.studyGroup === '1').state, 'discarded');
  assert.equal(skippedConflictResults.find(result => result.studyGroup === '2').state, 'updated');
  assert.equal(writes.length, 3);
  assert.match(writes[2].path, /\/2$/);
  assert.equal(writes[2].body.allowConflicts, undefined);

  const conflictChoiceStart = await fetch(`${agentUrl}/agent/build-template-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ filters: { academicYear, term: 'Winter', major: 'CS', semester: 1, studyGroup: '1' } })
  });
  const conflictChoiceJobId = (await conflictChoiceStart.json()).jobId;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const response = await fetch(`${agentUrl}/agent/jobs/${conflictChoiceJobId}`, { headers });
    job = await response.json();
    if (job.done) break;
    await delay(25);
  }
  const conflictedTemplateId = job.results[0].id;
  const appliedWithConflict = await fetch(`${agentUrl}/agent/jobs/${conflictChoiceJobId}/accept`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ saveConflictedIds: [conflictedTemplateId] })
  });
  assert.equal(appliedWithConflict.status, 200);
  const savedConflictResults = (await appliedWithConflict.json()).results;
  assert.equal(savedConflictResults[0].state, 'updated');
  assert.ok(writes[3].body.sessions.some(session => session.courseCode === 'C4'));
  assert.equal(writes[3].body.allowConflicts, true);
});

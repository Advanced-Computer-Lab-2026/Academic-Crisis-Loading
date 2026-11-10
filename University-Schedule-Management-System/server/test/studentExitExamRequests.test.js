import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';

const studentId = '1'.repeat(24), otherId = '2'.repeat(24);
const advisorId = '3'.repeat(24), coordinatorId = '4'.repeat(24), requestId = '5'.repeat(24);
let server, base, users, requests;
const copy = value => JSON.parse(JSON.stringify(value));
const matches = (doc, filter) => Object.entries(filter).every(([key, value]) =>
  value?.$in ? value.$in.some(item => String(item) === String(doc[key] ?? null)) : String(value) === String(doc[key]));

function token(id = studentId, role = 'advising-student', expiresIn = '1h') {
  return jwt.sign({ id, role }, process.env.JWT_SECRET || 'supersecretkey123', { expiresIn });
}
async function request(path = '/api/exit-exam-requests/mine', options = {}) {
  const response = await fetch(`${base}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.token === null ? {} : { Authorization: `Bearer ${options.token ?? token()}` }),
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
}

describe('Advising student exit-exam request status and Coordinator response', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });
  beforeEach(() => {
    users = [
      { _id: studentId, role: 'advising-student', name: 'Student One', isActive: true },
      { _id: otherId, role: 'advising_student', name: 'Student Two', isActive: true },
      { _id: advisorId, role: 'advisor', fullName: 'Assigned Advisor', email: 'advisor@guc.edu.eg', password: 'private-password' },
      { _id: coordinatorId, role: 'coordinator', name: 'Coordinator', email: 'coordinator@guc.edu.eg', resetOtp: 'private-otp' }
    ];
    requests = [{
      _id: requestId, student: studentId, advisor: advisorId,
      course: { code: 'CSEN 401', name: 'Computer Programming', creditHours: 4 },
      reason: 'Request an exit exam for this failed course.', status: 'pending', submittedAt: '2026-11-01T10:00:00.000Z',
      privateInternalField: 'private-review'
    }];
    // Stub only the database boundary, so Mongoose still casts IDs, applies the
    // query, and populates both the advisor and the unreferenced decidedBy field.
    mock.method(User.collection, 'findOne', async filter => copy(users.find(doc => matches(doc, filter)) || null));
    mock.method(User.collection, 'find', filter => ({
      toArray: async () => copy(users.filter(doc => matches(doc, filter)))
    }));
    mock.method(ExitExamRequest.collection, 'find', (filter, options = {}) => ({
      toArray: async () => copy(requests.filter(doc => matches(doc, filter)).sort((a, b) => {
        for (const [key, direction] of Object.entries(options.sort || {})) {
          if (a[key] > b[key]) return direction;
          if (a[key] < b[key]) return -direction;
        }
        return 0;
      }))
    }));
    mock.method(ExitExamRequest.collection, 'findOne', async filter => copy(requests.find(doc => matches(doc, filter)) || null));
    mock.method(ExitExamRequest.collection, 'updateOne', async (filter, update) => {
      const doc = requests.find(doc => matches(doc, filter));
      if (!doc) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      Object.assign(doc, copy(update.$set));
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    });
    mock.method(ExitExamRequest.collection, 'insertOne', () => assert.fail('Viewing must not create a request'));
    mock.method(ExitExamRequest.collection, 'deleteOne', () => assert.fail('Viewing must not delete a request'));
    mock.method(User.collection, 'updateOne', () => assert.fail('Viewing must not change an account'));
  });
  afterEach(() => mock.restoreAll());

  it('shows pending requests with course and advisor details and no Coordinator response', async () => {
    const response = await request();
    assert.equal(response.status, 200);
    assert.equal(response.cache, 'no-store');
    assert.equal(response.body.total, 1);
    assert.deepEqual(response.body.requests[0], {
      id: requestId, status: 'pending', submittedAt: '2026-11-01T10:00:00.000Z',
      course: { code: 'CSEN 401', name: 'Computer Programming', creditHours: 4 },
      reason: 'Request an exit exam for this failed course.',
      advisor: { name: 'Assigned Advisor', email: 'advisor@guc.edu.eg' }, decision: null
    });
    assert.equal(JSON.stringify(response.body).includes('private-'), false);
  });

  for (const decision of ['approved', 'rejected']) {
    it(`shows the ${decision} status and exact response after an existing Coordinator decision`, async () => {
      const note = decision === 'approved' ? 'Approved for the exit exam.' : 'Complete the course in a regular term.';
      assert.equal((await request()).body.requests[0].decision, null);
      const result = await request(`/api/coordinator/exit-exam-requests/${requestId}/decision`, {
        token: token(coordinatorId, 'coordinator'), method: 'PATCH', body: { decision, note }
      });
      assert.equal(result.status, 200);
      const response = await request();
      const doc = response.body.requests[0];
      assert.equal(doc.status, decision);
      assert.equal(doc.decision.note, note);
      assert.ok(doc.decision.decidedAt);
      assert.deepEqual(doc.decision.decidedBy, { name: 'Coordinator', email: 'coordinator@guc.edu.eg' });
      assert.equal(JSON.stringify(response.body).includes('private-'), false);
    });
  }

  it('keeps two students isolated, including requests submitted by the same advisor', async () => {
    requests.push({ ...copy(requests[0]), _id: '6'.repeat(24), student: otherId, reason: 'Other student private reason' });
    assert.deepEqual((await request()).body.requests.map(doc => doc.id), [requestId]);
    const other = await request(undefined, { token: token(otherId, 'advising_student') });
    assert.deepEqual(other.body.requests.map(doc => doc.id), ['6'.repeat(24)]);
    for (const query of [`studentId=${otherId}`, 'studentEmail=other@student.guc.edu.eg', `student[$ne]=${studentId}`, 'status=approved']) {
      assert.equal((await request(`/api/exit-exam-requests/mine?${query}`)).status, 400);
    }
    assert.equal((await request(`/api/exit-exam-requests/${'6'.repeat(24)}`)).status, 404);
  });

  it('lists all own requests, newest first, with a stable order when submission dates match', async () => {
    requests.push(
      { ...copy(requests[0]), _id: '6'.repeat(24), status: 'approved', submittedAt: '2026-11-02T10:00:00.000Z' },
      { ...copy(requests[0]), _id: '7'.repeat(24), status: 'rejected', submittedAt: '2026-11-02T10:00:00.000Z' }
    );
    const response = await request();
    assert.equal(response.body.total, 3);
    assert.deepEqual(response.body.requests.map(doc => doc.id), ['7'.repeat(24), '6'.repeat(24), requestId]);
    assert.deepEqual(response.body.requests.map(doc => doc.status), ['rejected', 'approved', 'pending']);
  });

  it('treats legacy missing/null status as pending and never exposes stale decision notes', async () => {
    requests[0].decisionNote = 'Unpublished response';
    requests[0].decidedAt = '2026-11-02T10:00:00.000Z';
    requests[0].decidedBy = coordinatorId;
    for (const status of ['pending', null, undefined]) {
      requests[0].status = status;
      const { body } = await request();
      assert.equal(body.requests[0].status, 'pending');
      assert.equal(body.requests[0].decision, null);
      assert.equal(JSON.stringify(body).includes('Unpublished response'), false);
    }
  });

  it('returns an empty state when no requests have been submitted for the student', async () => {
    requests[0].student = otherId;
    const { body } = await request();
    assert.deepEqual(body.requests, []);
    assert.equal(body.total, 0);
    assert.match(body.message, /No exit-exam requests/);
  });

  it('requires valid unexpired authentication and a current active account', async () => {
    for (const auth of [null, 'invalid', token(studentId, 'advising-student', -1), token('invalid-id'), token('9'.repeat(24))]) {
      assert.equal((await request(undefined, { token: auth })).status, 401);
    }
    users[0].isActive = false;
    assert.equal((await request()).status, 401);
    assert.equal(ExitExamRequest.collection.find.mock.calls.length, 0);
  });

  it('checks the current role rather than the JWT role and supports both advising role spellings', async () => {
    for (const role of ['normal-student', 'normal_student', 'advisor', 'coordinator', 'administrator']) {
      users[0].role = role;
      assert.equal((await request()).status, 403);
    }
    assert.equal(ExitExamRequest.collection.find.mock.calls.length, 0);
    for (const role of ['advising-student', 'advising_student']) {
      users[0].role = role;
      assert.equal((await request()).status, 200);
    }
  });

  it('handles a decision without a note or deleted staff records without inventing a response', async () => {
    requests[0] = { _id: requestId, student: studentId, advisor: advisorId, status: 'approved', decidedBy: coordinatorId };
    users = users.filter(doc => ![advisorId, coordinatorId].includes(doc._id));
    const { body } = await request();
    assert.equal(body.requests[0].status, 'approved');
    assert.equal(body.requests[0].advisor, null);
    assert.deepEqual(body.requests[0].decision, { decidedAt: null, decidedBy: null, note: null });
  });

  it('keeps viewing read-only and prevents student decisions through either route', async () => {
    const previous = copy(requests);
    await request();
    await request();
    assert.deepEqual(requests, previous);
    assert.equal(ExitExamRequest.collection.updateOne.mock.calls.length, 0);
    for (const method of ['POST', 'PATCH', 'DELETE']) assert.equal((await request(undefined, { method })).status, 404);
    assert.equal((await request(`/api/coordinator/exit-exam-requests/${requestId}/decision`, {
      method: 'PATCH', body: { decision: 'approved', note: 'Student decision' }
    })).status, 403);
    assert.deepEqual(requests, previous);
  });
});

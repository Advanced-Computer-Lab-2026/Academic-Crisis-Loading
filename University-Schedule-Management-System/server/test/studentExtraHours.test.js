import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';

const studentId = '1'.repeat(24);
const studentToken = jwt.sign({ id: studentId }, process.env.JWT_SECRET || 'supersecretkey123');
const normalStudentId = '2'.repeat(24);
const normalStudentToken = jwt.sign({ id: normalStudentId }, process.env.JWT_SECRET || 'supersecretkey123');

let server;
let baseUrl;
let users;
let requests;
let receivedFilter;

async function request(path = '/api/extra-hours-requests/me', token = studentToken) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
}

describe('Advising Student approved extra-hours request view', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    users = [
      { _id: studentId, role: 'advising_student' },
      { _id: normalStudentId, role: 'normal-student' }
    ];
    requests = [{
      _id: '3'.repeat(24),
      student: studentId,
      decision: 'approved',
      term: { season: 'Winter', academicYear: '2026-2027' },
      submittedAt: new Date('2026-10-25T10:00:00Z'),
      decidedAt: new Date('2026-10-28T10:00:00Z'),
      decisionNote: 'Approved by the Coordinator.',
      cost: {
        currency: 'EGP',
        items: [
          { code: 'CSEN 102', name: 'Intro to CS', kind: 'new', hours: 2, ratePerHour: 800, amount: 1600 },
          { code: 'MATH 101', name: 'Calculus I', kind: 'repeated', hours: 3, ratePerHour: 1000, amount: 3000 }
        ],
        total: 4600
      },
      settlementOption: null,
      settlementStatus: 'awaiting-choice'
    }];
    receivedFilter = null;

    mock.method(User, 'findById', id => ({
      select: () => Promise.resolve(users.find(user => user._id === String(id)) || null)
    }));
    mock.method(ExtraHoursRequest, 'find', filter => {
      receivedFilter = filter;
      return {
        sort: () => ({
          lean: async () => requests.filter(item =>
            item.student === String(filter.student) && item.decision === filter.decision
          )
        })
      };
    });
  });

  afterEach(() => mock.restoreAll());

  it('returns approved requests with the per-course hourly rate, subtotal, and total cost', async () => {
    const response = await request();
    assert.equal(response.status, 200);
    assert.deepEqual(receivedFilter, { student: studentId, decision: 'approved' });
    assert.equal(response.body.requests.length, 1);
    assert.deepEqual(response.body.requests[0].courses, [
      { code: 'CSEN 102', name: 'Intro to CS', kind: 'new', hours: 2, pricePerHour: 800, subtotal: 1600 },
      { code: 'MATH 101', name: 'Calculus I', kind: 'repeated', hours: 3, pricePerHour: 1000, subtotal: 3000 }
    ]);
    assert.equal(response.body.requests[0].totalCost, 4600);
    assert.equal(response.body.requests[0].response, 'Approved by the Coordinator.');
  });

  it('returns no non-approved requests', async () => {
    requests = [
      { _id: '4'.repeat(24), student: studentId, decision: 'pending', cost: { items: [] } },
      { _id: '5'.repeat(24), student: studentId, decision: 'rejected', cost: { items: [] } }
    ];
    const response = await request();
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.requests, []);
  });

  it('does not expose another student’s requests or allow other roles', async () => {
    const normalResponse = await request('/api/extra-hours-requests/me', normalStudentToken);
    assert.equal(normalResponse.status, 403);
    const unauthenticated = await request('/api/extra-hours-requests/me', null);
    assert.equal(unauthenticated.status, 401);
  });
});

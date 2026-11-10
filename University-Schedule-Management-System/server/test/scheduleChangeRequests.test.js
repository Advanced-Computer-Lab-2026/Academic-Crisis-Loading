import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { Term } from '../src/models/Term.js';
import { Registration } from '../src/models/Registration.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { ScheduleChangeRequest } from '../src/models/ScheduleChangeRequest.js';

const studentId = '1'.repeat(24);
const termId = '2'.repeat(24);
const courseId = '3'.repeat(24);
const requestId = '4'.repeat(24);
const studentToken = jwt.sign({ id: studentId, role: 'advising_student' }, process.env.JWT_SECRET || 'supersecretkey123');
const normalStudentToken = jwt.sign({ id: '5'.repeat(24), role: 'normal-student' }, process.env.JWT_SECRET || 'supersecretkey123');
const requestSlot = {
  groupNumber: 2,
  day: 'Monday',
  startTime: '11:00',
  endTime: '12:30',
  room: 'C5.201'
};
const slot = { type: 'tutorial', ...requestSlot };

let server;
let baseUrl;
let student;
let term;
let existingRequests;
let registrations;
let workflowActions;
let offering;
let createdRequest;

async function request(path, { token, body, method = 'POST' } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

describe('Advising Student schedule change requests', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    student = {
      _id: studentId,
      role: 'advising_student',
      studentType: 'advising',
      workflowStatus: 'Ready for Student Review'
    };
    term = {
      _id: termId,
      academicYear: '2026-2027',
      season: 'Winter',
      termStart: new Date(Date.now() - 86400000),
      termEnd: new Date(Date.now() + 86400000),
      advisingDeadline: new Date(Date.now() + 86400000)
    };
    existingRequests = [];
    registrations = [{
      student: studentId,
      course: { _id: courseId, code: 'CSEN 102', name: 'Introduction to Computer Science' },
      lectureGroup: 1,
      tutorialGroup: 2,
      labGroup: null
    }];
    workflowActions = [];
    offering = {
      course: courseId,
      academicYear: '2026/2027',
      term: 'Winter',
      status: 'published',
      slots: [{ ...slot, _id: '6'.repeat(24) }]
    };
    createdRequest = null;

    mock.method(User, 'findById', id => ({
      select: () => ({
        lean: async () => id === studentId
          ? student
          : { ...student, _id: id, role: 'normal-student', studentType: 'normal' }
      })
    }));
    mock.method(Workflow, 'aggregate', async () => []);
    mock.method(Workflow, 'create', async action => {
      workflowActions.push(action);
      return action;
    });
    mock.method(Term, 'findOne', () => ({
      sort: () => ({ lean: async () => term })
    }));
    mock.method(ScheduleChangeRequest, 'findOne', filter => ({
      lean: async () => existingRequests.find(item =>
        (!filter.status || item.status === filter.status) &&
        (!filter.student || item.student === filter.student) &&
        (!filter.term || item.term === filter.term) &&
        (!filter._id || String(item._id) === String(filter._id))
      ) || null
    }));
    mock.method(ScheduleChangeRequest, 'findOneAndUpdate', (filter, update) => ({
      lean: async () => {
        const request = existingRequests.find(item =>
          String(item._id) === String(filter._id) &&
          item.student === filter.student &&
          item.status === filter.status
        );
        if (!request) return null;
        Object.assign(request, update.$set);
        return { ...request };
      }
    }));
    mock.method(ScheduleChangeRequest, 'find', () => ({
      sort: () => ({ lean: async () => existingRequests })
    }));
    mock.method(ScheduleChangeRequest, 'create', async value => {
      createdRequest = { _id: requestId, ...value, status: 'pending', createdAt: new Date() };
      existingRequests.push(createdRequest);
      return createdRequest;
    });
    mock.method(ScheduleChangeRequest, 'deleteOne', async filter => {
      existingRequests = existingRequests.filter(item => String(item._id) !== String(filter._id));
      createdRequest = null;
    });
    mock.method(Registration, 'find', () => ({
      populate: async () => registrations
    }));
    mock.method(CourseOffering, 'findOne', () => ({
      lean: async () => offering
    }));
  });

  afterEach(() => mock.restoreAll());

  it('submits one request with the exact current slot and optional note without changing registration', async () => {
    const body = {
      courseCode: 'CSEN 102',
      componentType: 'tutorial',
      groupNumber: 2,
      ...requestSlot,
      preferenceNote: 'A Monday morning group would work best.'
    };
    const response = await request('/api/schedule-changes', { token: studentToken, body });

    assert.equal(response.status, 201);
    assert.equal(response.body.request.courseCode, 'CSEN 102');
    assert.equal(response.body.request.componentType, 'tutorial');
    assert.deepEqual(response.body.request.currentSlot, {
      groupNumber: 2,
      day: 'Monday',
      startTime: '11:00',
      endTime: '12:30',
      room: 'C5.201'
    });
    assert.equal(response.body.request.preferenceNote, body.preferenceNote);
    assert.equal(response.body.request.status, 'Pending');
    assert.equal(response.body.request.academicYear, term.academicYear);
    assert.equal(response.body.request.season, term.season);
    assert.equal(registrations[0].tutorialGroup, 2);
    assert.equal(workflowActions[0].toStatus, 'Change Request Pending');
    assert.equal(workflowActions[0].action, 'Schedule Change Request Submitted');
  });

  it('reports the review-ready status and whether a request can be submitted', async () => {
    const response = await request('/api/schedule-changes/me', { token: studentToken, method: 'GET' });
    assert.equal(response.status, 200);
    assert.equal(response.body.eligible, true);
    assert.equal(response.body.status, 'Ready for Student Review');
    assert.equal(response.body.deadline, term.advisingDeadline.toISOString());
  });

  it('returns request history with response and an approved replacement slot', async () => {
    existingRequests.push({
      _id: requestId,
      student: studentId,
      term: termId,
      courseCode: 'CSEN 102',
      courseName: 'Introduction to Computer Science',
      componentType: 'tutorial',
      currentSlot: requestSlot,
      academicYear: term.academicYear,
      season: term.season,
      status: 'approved',
      response: {
        message: 'Approved. Please attend the replacement group.',
        responderName: 'Advisor Example',
        responderRole: 'Advisor',
        respondedAt: new Date('2026-10-29T10:00:00Z')
      },
      replacementSlot: {
        groupNumber: 3,
        day: 'Tuesday',
        startTime: '13:00',
        endTime: '14:30',
        room: 'C5.203'
      },
      createdAt: new Date('2026-10-28T10:00:00Z')
    });
    const response = await request('/api/schedule-changes/me', { token: studentToken, method: 'GET' });
    assert.equal(response.status, 200);
    assert.equal(response.body.requests.length, 1);
    assert.equal(response.body.requests[0].status, 'Approved');
    assert.equal(response.body.requests[0].response.responderName, 'Advisor Example');
    assert.equal(response.body.requests[0].response.message, 'Approved. Please attend the replacement group.');
    assert.equal(response.body.requests[0].replacementSlot.groupNumber, 3);
  });

  it('withdraws a pending request, logs the workflow transition, and makes it non-pending', async () => {
    existingRequests.push({
      _id: requestId,
      student: studentId,
      term: termId,
      courseCode: 'CSEN 102',
      courseName: 'Introduction to Computer Science',
      componentType: 'tutorial',
      currentSlot: requestSlot,
      academicYear: term.academicYear,
      season: term.season,
      status: 'pending',
      createdAt: new Date()
    });

    const response = await request(`/api/schedule-changes/${requestId}/withdraw`, { token: studentToken });
    assert.equal(response.status, 200);
    assert.equal(response.body.message, 'Request has been successfully withdrawn');
    assert.equal(response.body.request.status, 'Withdrawn');
    assert.equal(existingRequests[0].status, 'withdrawn');
    assert.equal(workflowActions[0].action, 'Schedule Change Request Withdrawn');
    assert.equal(workflowActions[0].toStatus, 'Ready for Student Review');
  });

  it('does not withdraw requests that are already approved, rejected, or withdrawn', async () => {
    for (const [index, status] of ['approved', 'rejected', 'withdrawn'].entries()) {
      const id = String(index + 6).repeat(24);
      existingRequests.push({
        _id: id,
        student: studentId,
        term: termId,
        status
      });
      const response = await request(`/api/schedule-changes/${id}/withdraw`, { token: studentToken });
      assert.equal(response.status, 409);
      assert.match(response.body.message, /only a pending request may be withdrawn/i);
      assert.equal(existingRequests[index].status, status);
    }
  });

  it('does not allow another student to withdraw a request', async () => {
    existingRequests.push({
      _id: requestId,
      student: '8'.repeat(24),
      term: termId,
      status: 'pending'
    });
    const response = await request(`/api/schedule-changes/${requestId}/withdraw`, { token: studentToken });
    assert.equal(response.status, 404);
    assert.equal(existingRequests[0].status, 'pending');
  });

  it('rejects users who are not Advising Students', async () => {
    const response = await request('/api/schedule-changes', {
      token: normalStudentToken,
      body: { courseCode: 'CSEN 102', componentType: 'tutorial', ...requestSlot }
    });
    assert.equal(response.status, 403);
    assert.equal(createdRequest, null);
  });

  it('rejects submissions when the schedule is not ready for student review', async () => {
    student.workflowStatus = 'Processed';
    const response = await request('/api/schedule-changes', {
      token: studentToken,
      body: { courseCode: 'CSEN 102', componentType: 'tutorial', ...requestSlot }
    });
    assert.equal(response.status, 403);
    assert.equal(createdRequest, null);
  });

  it('rejects submissions at or after the advising deadline', async () => {
    term.advisingDeadline = new Date(Date.now() - 1000);
    const response = await request('/api/schedule-changes', {
      token: studentToken,
      body: { courseCode: 'CSEN 102', componentType: 'tutorial', ...requestSlot }
    });
    assert.equal(response.status, 403);
    assert.match(response.body.message, /deadline has passed/i);
    assert.equal(createdRequest, null);
  });

  it('rejects a component group that is not assigned to the student', async () => {
    const response = await request('/api/schedule-changes', {
      token: studentToken,
      body: {
        courseCode: 'CSEN 102',
        componentType: 'tutorial',
        groupNumber: 1,
        ...requestSlot,
        groupNumber: 1
      }
    });
    assert.equal(response.status, 400);
    assert.match(response.body.message, /not currently assigned/i);
    assert.equal(createdRequest, null);
  });

  it('rejects stale meeting data and duplicate pending requests', async () => {
    const stale = await request('/api/schedule-changes', {
      token: studentToken,
      body: {
        courseCode: 'CSEN 102',
        componentType: 'tutorial',
        groupNumber: 2,
        ...requestSlot,
        startTime: '12:30'
      }
    });
    assert.equal(stale.status, 400);
    assert.match(stale.body.message, /does not match/i);

    existingRequests.push({
      _id: '7'.repeat(24), student: studentId, term: termId, status: 'pending'
    });
    const duplicate = await request('/api/schedule-changes', {
      token: studentToken,
      body: { courseCode: 'CSEN 102', componentType: 'tutorial', ...requestSlot }
    });
    assert.equal(duplicate.status, 409);
    assert.equal(createdRequest, null);
  });

  it('requires an authenticated session', async () => {
    const response = await request('/api/schedule-changes/me', { method: 'GET' });
    assert.equal(response.status, 401);
  });
});

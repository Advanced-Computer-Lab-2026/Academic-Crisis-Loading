import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { Registration } from '../src/models/Registration.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import AdvisingSlotChangeRequest from '../src/models/AdvisingSlotChangeRequest.js';

const advisorId = 'a'.repeat(24);
const studentId = 'b'.repeat(24);
const requestId = 'c'.repeat(24);
const advisorToken = jwt.sign(
  { id: advisorId, role: 'advisor' },
  process.env.JWT_SECRET || 'supersecretkey123'
);

describe('Advisor visibility of student-created slot-change requests', () => {
  afterEach(() => mock.restoreAll());

  it('lists student requests from the advisingslotchangerequests collection for the assigned advisor', async () => {
    const request = {
      _id: requestId,
      student: {
        _id: studentId,
        studentId: '64-20456',
        fullName: 'Karim Tarek Salem',
        assignedAdvisor: { _id: advisorId, fullName: 'Advisor Example', email: 'advisor@guc.edu.eg' }
      },
      course: 'd'.repeat(24),
      courseOffering: {
        courseCode: 'DMET 601',
        courseName: 'Web Technologies and Usability'
      },
      activityType: 'lecture',
      fromGroupNumber: 1,
      toGroupNumber: null,
      preferenceNote: 'Prefer a later group if available.',
      status: 'pending',
      submittedAt: new Date('2026-11-10T09:00:00Z')
    };

    mock.method(User, 'findById', async () => ({ _id: advisorId, role: 'advisor' }));
    mock.method(User, 'find', () => ({
      select: async () => [{ _id: studentId }]
    }));
    mock.method(AdvisingSlotChangeRequest, 'find', () => {
      const query = {
        populate() { return this; },
        sort: async () => [request]
      };
      return query;
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/advising-slot-changes`, {
        headers: { Authorization: `Bearer ${advisorToken}` }
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(AdvisingSlotChangeRequest.collection.name, 'advisingslotchangerequests');
      assert.equal(body.total, 1);
      assert.equal(body.requests[0].student.name, 'Karim Tarek Salem');
      assert.equal(body.requests[0].course.code, 'DMET 601');
      assert.equal(body.requests[0].preferenceNote, 'Prefer a later group if available.');
      assert.equal(body.requests[0].status, 'pending');
    } finally {
      await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  });

  it('restores Ready for Student Review after approving a slot-change request', async () => {
    const registration = {
      _id: 'e'.repeat(24),
      student: studentId,
      course: 'd'.repeat(24),
      lectureGroup: 1
    };
    const offering = {
      _id: 'f'.repeat(24),
      course: registration.course,
      status: 'published',
      slots: [
        { _id: '1'.repeat(24), type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00', maxCapacity: 30, assignedCount: 1 },
        { _id: '2'.repeat(24), type: 'lecture', groupNumber: 2, day: 'Tuesday', startTime: '09:00', endTime: '10:00', maxCapacity: 30, assignedCount: 0 }
      ]
    };
    const request = {
      _id: requestId,
      student: studentId,
      registration: registration._id,
      course: registration.course,
      courseOffering: offering._id,
      activityType: 'lecture',
      fromGroupNumber: 1,
      toGroupNumber: null,
      status: 'pending'
    };
    const workflowActions = [];
    const originalDb = mongoose.connection.db;
    mongoose.connection.db = {
      collection: () => ({ updateOne: async () => ({ matchedCount: 1 }) })
    };

    mock.method(User, 'findById', async () => ({ _id: advisorId, role: 'advisor' }));
    mock.method(User, 'findOne', async () => ({
      _id: studentId,
      role: 'advising_student',
      workflowStatus: 'Change Request Pending'
    }));
    mock.method(AdvisingSlotChangeRequest, 'findById', async () => request);
    mock.method(AdvisingSlotChangeRequest, 'findOne', () => ({
      lean: async () => ({ _id: '9'.repeat(24), status: 'pending' })
    }));
    mock.method(AdvisingSlotChangeRequest, 'findOneAndUpdate', async (_filter, update) => {
      Object.assign(request, update.$set);
      return request;
    });
    mock.method(Registration, 'findById', async () => registration);
    mock.method(Registration, 'find', async () => []);
    mock.method(Registration, 'updateOne', async (_filter, update) => {
      registration.lectureGroup = update.$set.lectureGroup;
      return { modifiedCount: 1 };
    });
    mock.method(CourseOffering, 'findById', async () => offering);
    mock.method(CourseOffering, 'updateOne', async () => ({ modifiedCount: 1 }));
    mock.method(Workflow, 'aggregate', async () => [{
      _id: studentId,
      toStatus: 'Change Request Pending'
    }]);
    mock.method(Workflow, 'create', async action => {
      workflowActions.push(action);
      return { ...action, createdAt: new Date() };
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/advising-slot-changes/${requestId}/decision`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${advisorToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ decision: 'approve', replacementGroupNumber: 2 })
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.request.status, 'approved');
      assert.equal(registration.lectureGroup, 2);
      assert.equal(workflowActions[0].action, 'Schedule Change Request Approved');
      assert.equal(workflowActions[0].toStatus, 'Change Request Pending');
    } finally {
      mongoose.connection.db = originalDb;
      await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  });
});

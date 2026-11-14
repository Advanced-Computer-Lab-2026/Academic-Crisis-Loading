import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { Course } from '../src/models/Course.js';
import { CurriculumHours } from '../src/models/CurriculumHours.js';

const offeringId = new mongoose.Types.ObjectId();
const courseId = new mongoose.Types.ObjectId();
const meetingId = new mongoose.Types.ObjectId();
const tutorialId = new mongoose.Types.ObjectId();

let server;
let baseUrl;
let offering;
let saveCount;

async function request(path, { body, method = 'PATCH' } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

describe('Administrator course-offering combined edits', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    saveCount = 0;
    offering = {
      _id: offeringId,
      course: courseId,
      academicYear: '2026/2027',
      term: 'Winter',
      lectureHours: 2,
      tutorialHours: 0,
      labHours: 0,
      instructors: [],
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      status: 'published',
      slots: [{
        _id: meetingId,
        type: 'lecture',
        groupNumber: 1,
        day: 'Sunday',
        startTime: '09:00',
        endTime: '10:30',
        room: 'H1',
        maxCapacity: 30,
        assignedCount: 7
      }, {
        _id: tutorialId,
        type: 'tutorial',
        groupNumber: 1,
        parentGroup: 1,
        day: 'Monday',
        startTime: '11:00',
        endTime: '12:30',
        room: 'C5.201',
        maxCapacity: 24,
        assignedCount: 0
      }],
      save: async () => { saveCount += 1; },
      populate: async () => offering
    };

    mock.method(CourseOffering, 'findById', async () => offering);
    mock.method(CourseOffering, 'find', () => ({ populate: async () => [] }));
    mock.method(Course, 'findById', () => ({
      lean: async () => ({
        _id: courseId,
        code: 'CSEN 101',
        name: 'Programming',
        courseType: 'required',
        majors: ['CSEN'],
        lectureHours: 2,
        tutorialHours: 0,
        labHours: 0
      })
    }));
    mock.method(CurriculumHours, 'findOne', () => ({ lean: async () => null }));
  });

  afterEach(() => mock.restoreAll());

  it('updates meeting details while preserving its identity and assigned count', async () => {
    const response = await request(`/api/offerings/${offeringId}`, {
      body: {
        lectureHours: 4,
        eligibleGroups: [{ major: 'CSEN', semester: 1 }],
        slots: [{
          id: String(meetingId),
          type: 'lecture',
          groupNumber: 1,
          day: 'Sunday',
          startTime: '10:00',
          endTime: '11:30',
          room: 'H2',
          maxCapacity: 35
        }]
      }
    });

    assert.equal(response.status, 200);
    assert.equal(saveCount, 1);
    assert.equal(String(offering.slots[0]._id), String(meetingId));
    assert.equal(offering.slots[0].assignedCount, 7);
    assert.equal(offering.slots[0].room, 'H2');
    assert.equal(offering.lectureHours, 4);
    assert.equal(response.body.offering.slots[0].assignedCount, 7);
  });

  it('rejects removing a meeting with assigned students', async () => {
    const response = await request(`/api/offerings/${offeringId}`, {
      body: {
        slots: [{
          id: String(tutorialId),
          type: 'tutorial',
          groupNumber: 1,
          parentGroup: 1,
          day: 'Monday',
          startTime: '11:00',
          endTime: '12:30',
          room: 'C5.201',
          maxCapacity: 24
        }]
      }
    });

    assert.equal(response.status, 409);
    assert.match(response.body.message, /assigned students/i);
    assert.equal(saveCount, 0);
  });

  it('keeps rejecting legacy meeting replacements without IDs when students are assigned', async () => {
    const response = await request(`/api/offerings/${offeringId}`, {
      body: {
        slots: [{
          type: 'lecture',
          groupNumber: 1,
          day: 'Sunday',
          startTime: '10:00',
          endTime: '11:30',
          room: 'H2',
          maxCapacity: 30
        }]
      }
    });

    assert.equal(response.status, 409);
    assert.match(response.body.message, /existing IDs/i);
    assert.equal(saveCount, 0);
  });

  it('does not allow a combined edit to reduce capacity below the assigned count', async () => {
    const response = await request(`/api/offerings/${offeringId}`, {
      body: {
        slots: [{
          id: String(meetingId),
          type: 'lecture',
          groupNumber: 1,
          day: 'Sunday',
          startTime: '09:00',
          endTime: '10:30',
          room: 'H1',
          maxCapacity: 6
        }]
      }
    });

    assert.equal(response.status, 409);
    assert.match(response.body.message, /cannot be reduced below the assigned-student count/i);
    assert.equal(saveCount, 0);
  });
});

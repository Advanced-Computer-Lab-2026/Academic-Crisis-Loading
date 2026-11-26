import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import StudentProfile from '../src/models/Student.js';
import { Course } from '../src/models/Course.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { StudentCourse } from '../src/models/StudentCourse.js';
import { MandatoryCourseRemovalRequest } from '../src/models/MandatoryCourseRemovalRequest.js';
import { ScheduleDraft } from '../src/models/ScheduleDraft.js';

const actorId = 'a'.repeat(24);
const studentId = 'b'.repeat(24);
const draftId = 'c'.repeat(24);
const eligibleCourseId = 'd'.repeat(24);
const existingCourseId = 'e'.repeat(24);
const eligibleOfferingId = '1'.repeat(24);
const existingOfferingId = '2'.repeat(24);
const token = jwt.sign({ id: actorId, role: 'advisor' }, process.env.JWT_SECRET || 'supersecretkey123');

let server;
let baseUrl;
let originalDb;
let student;
let draft;
let courses;
let eligibleOffering;
let existingOffering;

async function getSlots(path) {
  const response = await fetch(`${baseUrl}${path}${path.includes('?') ? '&' : '?'}viewerId=${actorId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return { status: response.status, body: await response.json() };
}

describe('Advisor eligible course slot previews', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  beforeEach(() => {
    originalDb = mongoose.connection.db;
    student = {
      _id: studentId,
      role: 'advising_student',
      studentType: 'advising',
      assignedAdvisor: actorId,
      currentSemester: 5,
      major: 'CSEN',
      academicStanding: 'Good Standing',
      completedCourses: [],
      failedCourses: [],
      unattendedCourses: [],
      remainingCourses: []
    };
    draft = {
      _id: draftId,
      student: studentId,
      academicYear: '2026/2027',
      term: 'Fall',
      entries: [{
        course: existingCourseId,
        courseCode: 'CSEN 102',
        courseName: 'Existing course',
        offering: existingOfferingId,
        lectureGroup: 1,
        tutorialGroup: null,
        labGroup: null
      }]
    };
    courses = [
      {
        _id: eligibleCourseId,
        code: 'CSEN 401',
        name: 'Eligible preview course',
        courseType: 'Core',
        creditHours: 4,
        offeringSeasons: ['Fall'],
        prerequisites: [],
        majors: ['CSEN'],
        recommendedSemester: 4
      },
      {
        _id: existingCourseId,
        code: 'CSEN 102',
        name: 'Existing course',
        courseType: 'Core',
        creditHours: 4,
        offeringSeasons: ['Fall'],
        prerequisites: [],
        majors: ['CSEN'],
        recommendedSemester: 2
      },
      {
        _id: '3'.repeat(24),
        code: 'CSEN 499',
        name: 'Ineligible course',
        courseType: 'Core',
        creditHours: 4,
        offeringSeasons: ['Winter'],
        prerequisites: [],
        majors: ['CSEN'],
        recommendedSemester: 4
      }
    ];
    eligibleOffering = {
      _id: eligibleOfferingId,
      course: eligibleCourseId,
      academicYear: '2026/2027',
      term: 'Fall',
      status: 'published',
      lectureHours: 2,
      slots: [
        {
          _id: '4'.repeat(24),
          type: 'lecture',
          groupNumber: 1,
          day: 'Monday',
          startTime: '09:00',
          endTime: '10:00',
          room: 'H2.101',
          maxCapacity: 20,
          assignedCount: 3
        },
        {
          _id: '5'.repeat(24),
          type: 'lecture',
          groupNumber: 2,
          day: 'Tuesday',
          startTime: '10:00',
          endTime: '11:00',
          room: 'H2.102',
          maxCapacity: 30,
          assignedCount: 6
        }
      ]
    };
    existingOffering = {
      _id: existingOfferingId,
      course: existingCourseId,
      academicYear: '2026/2027',
      term: 'Fall',
      status: 'published',
      lectureHours: 2,
      slots: [{
        _id: '6'.repeat(24),
        type: 'lecture',
        groupNumber: 1,
        day: 'Monday',
        startTime: '09:30',
        endTime: '10:30',
        room: 'H2.201',
        maxCapacity: 20,
        assignedCount: 1
      }]
    };

    mongoose.connection.db = {
      collection: () => ({
        findOne: async filter => String(filter?._id) === actorId
          ? { _id: actorId, role: 'advisor', name: 'Advisor Example' }
          : null
      })
    };
    mock.method(StudentProfile, 'findOne', async () => student);
    mock.method(ScheduleDraft, 'findOne', async () => draft);
    mock.method(Course, 'find', () => ({ lean: async () => courses }));
    mock.method(StudentCourse, 'find', () => ({ lean: async () => [] }));
    mock.method(StudentCourse, 'exists', async () => false);
    mock.method(MandatoryCourseRemovalRequest, 'find', () => ({ lean: async () => [] }));
    mock.method(CourseOffering, 'find', filter => ({
      lean: async () => filter?._id?.$in ? [existingOffering] : [eligibleOffering, existingOffering]
    }));
    mock.method(CourseOffering, 'findById', () => ({ lean: async () => eligibleOffering }));
  });

  afterEach(() => {
    mock.restoreAll();
    mongoose.connection.db = originalDb;
  });

  it('previews an eligible unadded course with capacity and clashes without changing the draft', async () => {
    const result = await getSlots(
      `/api/advising-schedules/students/${studentId}/courses/CSEN%20401/slots?preview=true&draftId=${draftId}`
    );

    assert.equal(result.status, 200);
    assert.deepEqual(result.body.requiredTypes, ['lecture']);
    assert.equal(result.body.assigned.lecture, null);
    assert.equal(result.body.groups.lecture[0].remainingCapacity, 17);
    assert.equal(result.body.groups.lecture[0].clashes.length, 1);
    assert.match(result.body.groups.lecture[0].clashes[0], /CSEN 102/);
    assert.equal(result.body.groups.lecture[1].remainingCapacity, 24);
    assert.equal(result.body.groups.lecture[1].clashes.length, 0);
    assert.equal(draft.entries.length, 1);
    assert.equal(draft.entries[0].courseCode, 'CSEN 102');
  });

  it('does not expose slot previews for ineligible courses or unadded courses without preview mode', async () => {
    const ineligible = await getSlots(
      `/api/advising-schedules/students/${studentId}/courses/CSEN%20499/slots?preview=true&draftId=${draftId}`
    );
    const withoutPreview = await getSlots(
      `/api/advising-schedules/students/${studentId}/courses/CSEN%20401/slots?draftId=${draftId}`
    );

    assert.equal(ineligible.status, 409);
    assert.match(ineligible.body.message, /no longer eligible/i);
    assert.equal(withoutPreview.status, 404);
    assert.match(withoutPreview.body.message, /add the course/i);
  });

  it('refuses an Advisor the schedule of a student assigned to another Advisor', async () => {
    student.assignedAdvisor = 'b'.repeat(24);
    const result = await getSlots(
      `/api/advising-schedules/students/${studentId}/courses/CSEN%20401/slots?preview=true&draftId=${draftId}`
    );

    assert.equal(result.status, 403);
    assert.match(result.body.message, /assigned to you/i);
  });

  it('takes the Advisor from the sign-in token, not from the viewerId in the address', async () => {
    const response = await fetch(`${baseUrl}/api/advising-schedules/students/${studentId}/drafts?viewerId=${actorId}`);

    assert.equal(response.status, 401);
  });
});

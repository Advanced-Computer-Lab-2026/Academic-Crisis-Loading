import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { Course } from '../src/models/Course.js';
import { CurriculumHours } from '../src/models/CurriculumHours.js';
import { Term } from '../src/models/Term.js';

const adminToken = jwt.sign({ id: 'a'.repeat(24), role: 'administrator' }, process.env.JWT_SECRET || 'supersecretkey123');
const advisorToken = jwt.sign({ id: 'b'.repeat(24), role: 'advisor' }, process.env.JWT_SECRET || 'supersecretkey123');
const sourceCourseId = '1'.repeat(24);
const instructorId = '3'.repeat(24);
const targetTermId = '4'.repeat(24);
const sourceOfferingId = '5'.repeat(24);

let server;
let baseUrl;
let createCalls;
let sourceOffering;
let sourceOfferings;
let targetOfferings;
let targetTerm;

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

describe('Administrator course-offering duplication', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  });

  beforeEach(() => {
    createCalls = [];
    sourceOffering = {
      _id: sourceOfferingId,
      course: { _id: sourceCourseId, code: 'CSEN 101', name: 'Programming' },
      courseCode: 'CSEN 101',
      courseName: 'Programming',
      academicYear: '2025/2026',
      term: 'Winter',
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 0,
      hoursSource: { lecture: 'curriculum_hours', tutorial: 'course', lab: 'request' },
      instructors: [{ _id: instructorId, name: 'Dr. Example' }],
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      status: 'published',
      publishedAt: new Date('2025-12-01T10:00:00Z'),
      slots: [{
        type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:00',
        endTime: '10:30', room: 'H1', maxCapacity: 30, assignedCount: 7
      }, {
        type: 'tutorial', groupNumber: 1, parentGroup: 1, day: 'Monday',
        startTime: '11:00', endTime: '12:30', room: 'C5.201',
        maxCapacity: 24, assignedCount: 4
      }]
    };
    sourceOfferings = [sourceOffering];
    targetOfferings = [{
      course: { _id: '7'.repeat(24), code: 'MATH 101', name: 'Mathematics' },
      courseCode: 'MATH 101',
      instructors: [{ _id: instructorId, name: 'Dr. Example' }],
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      slots: [{
        type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:30',
        endTime: '11:00', room: 'H1', maxCapacity: 40, assignedCount: 2
      }]
    }];
    targetTerm = { _id: targetTermId, academicYear: '2026-2027', season: 'Winter' };

    mock.method(Term, 'findById', async id => id === targetTermId ? targetTerm : null);
    // The current term (in progress): the source must be this term or an earlier one.
    mock.method(Term, 'find', () => ({ lean: async () => [{ _id: 'current', academicYear: '2025-2026', season: 'Spring', termStart: new Date(Date.now() - 86400000), termEnd: new Date(Date.now() + 86400000) }] }));
    mock.method(CourseOffering, 'findById', () => ({
      populate: async () => sourceOffering
    }));
    mock.method(CourseOffering, 'find', filter => ({
      populate: async () => filter.academicYear === sourceOffering.academicYear && filter.term === sourceOffering.term
        ? sourceOfferings
        : targetOfferings
    }));
    mock.method(Course, 'findById', () => ({
      lean: async () => ({ code: 'CSEN 101', courseType: 'required' })
    }));
    mock.method(CurriculumHours, 'findOne', () => ({
      lean: async () => null
    }));
    mock.method(CourseOffering, 'create', async payload => {
      const created = { _id: '8'.repeat(24), ...payload };
      createCalls.push(payload);
      return created;
    });
  });

  afterEach(() => mock.restoreAll());

  it('creates sanitized unpublished copies of all source-term offerings and reports conflicts', async () => {
    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId }
    });

    assert.equal(response.status, 201);
    assert.deepEqual(response.body.summary, { copied: 1, skipped: 0, withConflicts: 1 });
    assert.equal(response.body.copied[0].status, 'draft');
    assert.ok(response.body.copied[0].conflicts.some(message => message.includes('Room H1')));
    assert.ok(response.body.copied[0].conflicts.some(message => message.includes('Dr. Example')));
    assert.deepEqual(response.body.source, { academicYear: '2025/2026', season: 'Winter' });
    assert.equal(createCalls.length, 1);

    const [copy] = createCalls;
    assert.equal(String(copy.course), sourceCourseId);
    assert.equal(copy.academicYear, '2026/2027');
    assert.equal(copy.term, 'Winter');
    assert.equal(copy.status, 'draft');
    assert.equal('publishedAt' in copy, false);
    assert.equal(copy.slots[0].maxCapacity, 30);
    assert.equal(copy.slots[0].assignedCount, 0);
    assert.deepEqual(copy.slots[1], {
      type: 'tutorial',
      groupNumber: 1,
      parentGroup: 1,
      day: 'Monday',
      startTime: '11:00',
      endTime: '12:30',
      room: 'C5.201',
      maxCapacity: 24,
      assignedCount: 0
    });
    assert.deepEqual(copy.instructors.map(String), [instructorId]);
    assert.deepEqual(copy.eligibleGroups, [{ major: 'CSEN', semester: 1 }]);
    assert.equal(new CourseOffering(copy).slots[0].remainingCapacity, 30);
    for (const omitted of ['assignedStudents', 'remainingCapacity', 'scheduleAssignments', 'swapRequests', 'activityHistory']) {
      assert.equal(omitted in copy, false);
    }
  });

  it('can copy a source term to an existing Fall term while retaining draft status', async () => {
    targetTerm.season = 'Fall';
    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId }
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.target.season, 'Fall');
    assert.equal(createCalls[0].term, 'Fall');
    assert.equal(createCalls[0].status, 'draft');
    assert.ok(new CourseOffering(createCalls[0]).validateSync() === undefined);
  });

  it('requires authentication and an Administrator role', async () => {
    const body = { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId };
    assert.equal((await request('/api/offerings/duplicate', { body })).status, 401);
    assert.equal((await request('/api/offerings/duplicate', { token: advisorToken, body })).status, 403);
  });

  it('rejects a source term that comes after the current term', async () => {
    targetTerm = { _id: targetTermId, academicYear: '2027-2028', season: 'Winter' };
    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2026/2027', sourceSeason: 'Winter', targetTermId }
    });
    assert.equal(response.status, 400);
    assert.match(response.body.message, /current term \(Spring 2025-2026\) or an earlier one/);
    assert.equal(createCalls.length, 0);
  });

  it('rejects source terms that are not earlier than the target', async () => {
    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2026/2027', sourceSeason: 'Winter', targetTermId }
    });
    assert.equal(response.status, 400);
    assert.equal(createCalls.length, 0);
  });

  it('skips the selected offering when the same course already exists in the target term', async () => {
    targetOfferings.push({
      course: { _id: sourceCourseId, code: 'CSEN 101', name: 'Programming' },
      courseCode: 'CSEN 101'
    });
    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId }
    });

    assert.equal(response.status, 201);
    assert.deepEqual(response.body.summary, { copied: 0, skipped: 1, withConflicts: 0 });
    assert.equal(response.body.skipped[0].courseCode, 'CSEN 101');
    assert.equal(createCalls.length, 0);
  });

  it('duplicates every offering in the selected term as a sanitized draft and flags conflicts between copies', async () => {
    const secondOffering = {
      ...sourceOffering,
      _id: '6'.repeat(24),
      course: { _id: '2'.repeat(24), code: 'CSEN 102', name: 'Data Structures' },
      courseCode: 'CSEN 102',
      courseName: 'Data Structures',
      slots: [{
        type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:00',
        endTime: '10:30', room: 'H1', maxCapacity: 32, assignedCount: 5
      }, {
        type: 'lab', groupNumber: 1, parentGroup: 1, day: 'Wednesday',
        startTime: '14:00', endTime: '15:30', room: 'L3',
        maxCapacity: 18, assignedCount: 3
      }],
      eligibleGroups: [{ major: 'CSEN', semester: 1 }, { major: 'DMET', semester: 3 }],
      assignedStudents: ['student-id'],
      scheduleAssignments: ['schedule-id'],
      swapRequests: ['request-id'],
      changeRequests: ['change-id'],
      activityHistory: ['activity-id']
    };
    sourceOfferings = [sourceOffering, secondOffering];

    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2025-2026', sourceSeason: 'Winter', targetTermId }
    });

    assert.equal(response.status, 201);
    assert.deepEqual(response.body.summary, { copied: 2, skipped: 0, withConflicts: 2 });
    assert.deepEqual(createCalls.map(copy => copy.courseCode), ['CSEN 101', 'CSEN 102']);
    assert.deepEqual(createCalls[1].eligibleGroups, [
      { major: 'CSEN', semester: 1 },
      { major: 'DMET', semester: 3 }
    ]);
    assert.deepEqual(createCalls[1].slots[1], {
      type: 'lab',
      groupNumber: 1,
      parentGroup: 1,
      day: 'Wednesday',
      startTime: '14:00',
      endTime: '15:30',
      room: 'L3',
      maxCapacity: 18,
      assignedCount: 0
    });
    assert.ok(response.body.copied[1].conflicts.some(message => message.includes('CSEN 101')));
    assert.ok(response.body.copied[1].conflicts.some(message => message.includes('Room H1')));
    for (const copy of createCalls) {
      assert.equal(copy.academicYear, '2026/2027');
      assert.equal(copy.term, 'Winter');
      assert.equal(copy.status, 'draft');
      assert.equal('publishedAt' in copy, false);
      assert.ok(copy.slots.every(slot => slot.assignedCount === 0));
      assert.ok(copy.slots.every(slot => slot.maxCapacity > 0));
      assert.equal(new CourseOffering(copy).slots[0].remainingCapacity, copy.slots[0].maxCapacity);
      for (const omitted of [
        'assignedStudents', 'scheduleAssignments', 'swapRequests', 'changeRequests',
        'publicationStatus', 'statusHistory', 'activityHistory'
      ]) {
        assert.equal(omitted in copy, false);
      }
    }
  });

  it('skips existing target offerings without overwriting them', async () => {
    targetOfferings.push({
      course: { _id: sourceCourseId, code: 'CSEN 101', name: 'Programming' },
      courseCode: 'CSEN 101'
    });

    const response = await request('/api/offerings/duplicate', {
      token: adminToken,
      body: { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId }
    });

    assert.equal(response.status, 201);
    assert.deepEqual(response.body.summary, { copied: 0, skipped: 1, withConflicts: 0 });
    assert.equal(response.body.skipped[0].courseCode, 'CSEN 101');
    assert.equal(createCalls.length, 0);
  });

  it('requires an Administrator role for entire-term duplication', async () => {
    const body = { sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTermId };
    assert.equal((await request('/api/offerings/duplicate', { body })).status, 401);
    assert.equal((await request('/api/offerings/duplicate', { token: advisorToken, body })).status, 403);
  });

  it('returns the exact publish blockers when fetching an unpublished offering', async () => {
    sourceOffering.status = 'draft';
    sourceOffering.slots = sourceOffering.slots
      .filter(slot => slot.type !== 'lecture')
      .map((slot, index) => ({ ...slot, _id: `${'9'.repeat(23)}${index}` }));

    const response = await request(`/api/offerings/${sourceOfferingId}`, { method: 'GET' });

    assert.equal(response.status, 200);
    assert.equal(response.body.offering.publishReadiness.ready, false);
    assert.ok(response.body.offering.publishReadiness.problems.some(problem =>
      problem.includes('still needs at least one lecture')
    ));
  });
});

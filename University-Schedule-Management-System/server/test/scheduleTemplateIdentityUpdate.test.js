import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { StandardScheduleTemplate } from '../src/models/StandardScheduleTemplate.js';

const coordinatorId = 'a'.repeat(24);
const token = jwt.sign({ id: coordinatorId, role: 'coordinator' }, process.env.JWT_SECRET || 'supersecretkey123');
const identity = { academicYear: '2025-2026', term: 'Winter', major: 'CSEN', semester: 1, studyGroup: '1' };
const slot = { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:00', endTime: '10:00', room: 'H1' };
const conflictSessions = [
  { courseCode: 'CSEN 101', activityType: 'lecture', groupNumber: '1' },
  { courseCode: 'CSEN 102', activityType: 'lecture', groupNumber: '1' }
];
const conflictOfferings = () => ['CSEN 101', 'CSEN 102'].map(courseCode => ({
  academicYear: '2025/2026',
  term: 'Winter',
  status: 'published',
  courseCode,
  courseName: courseCode,
  course: { code: courseCode, name: courseCode },
  eligibleGroups: [{ major: 'CSEN', semester: 1 }],
  slots: [{ ...slot }]
}));

let server;
let baseUrl;
let template;
let collision;
let offerings;
let updateCall;
let createdTemplate;

const matchesIdentity = (candidate, value) =>
  Object.entries(identity).every(([key]) => String(candidate[key]) === String(value[key]));

async function request(body) {
  const path = Object.values(identity).map(encodeURIComponent).join('/');
  const response = await fetch(`${baseUrl}/api/schedule-templates/${path}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

async function create(body) {
  const response = await fetch(`${baseUrl}/api/schedule-templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

describe('Coordinator schedule-template identity updates', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  beforeEach(() => {
    template = { _id: 'b'.repeat(24), ...identity, sessions: [] };
    collision = null;
    offerings = [];
    updateCall = null;
    createdTemplate = null;

    mock.method(StandardScheduleTemplate, 'findOne', filter => ({
      lean: async () => {
        if (filter._id?.$ne) return collision;
        return matchesIdentity(filter, template) ? template : null;
      }
    }));
    mock.method(StandardScheduleTemplate, 'findOneAndUpdate', async (filter, update) => {
      updateCall = { filter, update };
      return { ...template, ...update.$set };
    });
    mock.method(StandardScheduleTemplate, 'create', async value => {
      createdTemplate = value;
      return { _id: 'd'.repeat(24), ...value };
    });
    mock.method(CourseOffering, 'find', () => ({
      populate: async () => offerings
    }));
  });

  afterEach(() => mock.restoreAll());

  it('updates major, semester, and study group when the target identity is unused', async () => {
    const response = await request({ major: 'MET', semester: 2, studyGroup: '3' });

    assert.equal(response.status, 200);
    assert.equal(response.body.template.major, 'MET');
    assert.equal(response.body.template.semester, 2);
    assert.equal(response.body.template.studyGroup, '3');
    assert.deepEqual(updateCall.update.$set.sessions, []);
  });

  it('rejects a target identity already used by another template', async () => {
    collision = { _id: 'c'.repeat(24) };
    const response = await request({ major: 'MET', semester: 2, studyGroup: '3' });

    assert.equal(response.status, 409);
    assert.match(response.body.message, /already exists/i);
    assert.equal(updateCall, null);
  });

  it('allows updating a template of a past academic year', async () => {
    const response = await request({ major: 'MET', semester: 2, studyGroup: '3' });

    assert.equal(response.status, 200);
    assert.equal(response.body.template.major, 'MET');
    assert.equal(updateCall.update.$set.major, 'MET');
  });

  it('allows creating a template for a past academic year', async () => {
    const response = await create({ ...identity, academicYear: '2024-2025' });

    assert.equal(response.status, 201);
    assert.equal(response.body.template.academicYear, '2024-2025');
    assert.equal(createdTemplate.academicYear, '2024-2025');
  });

  it('creates a conflicting template only when conflicts are explicitly allowed', async () => {
    offerings = conflictOfferings();
    const rejected = await create({ ...identity, sessions: conflictSessions });
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.message, /clashes with/i);
    assert.equal(createdTemplate, null);

    const accepted = await create({ ...identity, sessions: conflictSessions, allowConflicts: true });
    assert.equal(accepted.status, 201);
    assert.equal(createdTemplate.sessions.length, 2);
    assert.equal(createdTemplate.allowConflicts, undefined);
  });

  it('updates a conflicting template only when conflicts are explicitly allowed', async () => {
    offerings = conflictOfferings();
    const rejected = await request({ sessions: conflictSessions });
    assert.equal(rejected.status, 400);
    assert.match(rejected.body.message, /clashes with/i);
    assert.equal(updateCall, null);

    const accepted = await request({ sessions: conflictSessions, allowConflicts: true });
    assert.equal(accepted.status, 200);
    assert.equal(updateCall.update.$set.sessions.length, 2);
  });

  it('revalidates retained sessions against the updated cohort', async () => {
    template.sessions = [{
      courseCode: 'CSEN 101',
      courseName: 'Programming',
      activityType: 'lecture',
      groupNumber: '1',
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room
    }];
    offerings = [{
      academicYear: '2025/2026',
      term: 'Winter',
      status: 'published',
      courseCode: 'CSEN 101',
      courseName: 'Programming',
      course: { code: 'CSEN 101', name: 'Programming' },
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      slots: [slot]
    }];

    const response = await request({ major: 'MET', semester: 2 });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /not offered to MET semester 2/i);
    assert.equal(updateCall, null);
  });

  it('keeps the existing session-replacement update behavior', async () => {
    offerings = [{
      academicYear: '2025/2026',
      term: 'Winter',
      status: 'published',
      courseCode: 'CSEN 101',
      courseName: 'Programming',
      course: { code: 'CSEN 101', name: 'Programming' },
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      slots: [slot]
    }];

    const response = await request({ sessions: [{ courseCode: 'CSEN 101', activityType: 'lecture', groupNumber: '1' }] });

    assert.equal(response.status, 200);
    assert.equal(response.body.template.sessions.length, 1);
    assert.equal(response.body.template.sessions[0].courseCode, 'CSEN 101');
  });
});

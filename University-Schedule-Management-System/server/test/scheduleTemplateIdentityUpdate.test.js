import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { StandardScheduleTemplate } from '../src/models/StandardScheduleTemplate.js';
import { Term } from '../src/models/Term.js';

const coordinatorId = 'a'.repeat(24);
const token = jwt.sign({ id: coordinatorId, role: 'coordinator' }, process.env.JWT_SECRET || 'supersecretkey123');
const identity = { academicYear: '2025-2026', term: 'Winter', major: 'CSEN', semester: 1, studyGroup: '1' };
const slot = { type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '09:00', endTime: '10:00', room: 'H1' };

let server;
let baseUrl;
let template;
let collision;
let offerings;
let updateCall;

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

describe('Coordinator schedule-template identity updates', () => {
  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  let currentTermYear;

  beforeEach(() => {
    currentTermYear = '2025-2026';
    mock.method(Term, 'findOne', () => ({ sort: () => ({ lean: async () => ({ academicYear: currentTermYear }) }) }));
    template = { _id: 'b'.repeat(24), ...identity, sessions: [] };
    collision = null;
    offerings = [];
    updateCall = null;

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

  it('refuses to update a template of a past academic year', async () => {
    currentTermYear = '2026-2027';
    const response = await request({ major: 'MET', semester: 2, studyGroup: '3' });

    assert.equal(response.status, 400);
    assert.match(response.body.message, /current or a future academic year \(2026-2027 onward\)/);
    assert.equal(updateCall, null);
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

import {afterEach, beforeEach, describe, it, mock} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {Registration} from '../src/models/Registration.js';
import {Term} from '../src/models/Term.js';
import {StandardScheduleTemplate} from '../src/models/StandardScheduleTemplate.js';
import {SwapRequest} from '../src/models/SwapRequest.js';
import {swapEvents} from '../src/services/swapService.js';
import {getEligibleSwapGroups, getMySwapSchedule, submitSwapRequest} from '../src/controllers/scheduleSwapController.js';

const yaraId = '1'.repeat(24);
const dinaId = '2'.repeat(24);
const courseIds = ['3'.repeat(24), '4'.repeat(24)];
let originalDb, students, registrations, templates, term, created;

function matches(template, filter) {
  return Object.entries(filter).every(([key, value]) => value?.$in
    ? value.$in.includes(template[key])
    : String(template[key]) === String(value));
}

async function invoke(handler, studentId = yaraId, body = {}) {
  const result = {status: 200};
  const response = {
    status(status) { result.status = status; return this; },
    json(value) { result.body = value; return this; }
  };
  await handler({user: {id: studentId}, query: {userId: studentId}, body}, response, error => { throw error; });
  return result;
}

describe('Schedule swap group eligibility stays consistent', () => {
  beforeEach(() => {
    originalDb = mongoose.connection.db;
    term = {_id: '5'.repeat(24), academicYear: '2026-2027', season: 'Winter', swapDeadline: new Date(Date.now() + 86400000)};
    students = [
      {_id: yaraId, role: 'normal-student', studentType: 'normal', major: 'DMET', currentSemester: 5, studyGroup: '1'},
      {_id: dinaId, role: 'normal-student', studentType: 'normal', major: 'DMET', currentSemester: 5, studyGroup: '3'}
    ];
    const courses = courseIds.map((_id, index) => ({_id, code: `CSEN 50${index + 1}`, name: `Course ${index + 1}`}));
    // Yara's component-group numbers match group 3, but her study group is 1.
    registrations = students.flatMap(student => courses.map(course => ({
      student: student._id, course: course._id, lectureGroup: 3, tutorialGroup: 3, labGroup: 3
    })));
    const template = (studyGroup, extra = {}) => ({
      academicYear: '2026-2027', term: 'Winter', major: 'DMET', semester: 5, studyGroup,
      sessions: courses.flatMap(course => ['lecture', 'tutorial', 'lab'].map(activityType => ({
        courseCode: course.code, courseName: course.name, activityType, groupNumber: String(studyGroup),
        day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'H1'
      }))),
      ...extra
    });
    templates = [template('1'), template('2'), template('3'), template('7', {major: 'CSEN'}), template('8', {semester: 6})];
    templates.push(template('9', {sessions: [...template('9').sessions, {...template('9').sessions[0], courseCode: 'EXTRA 101'}]}));
    templates.push(template('10', {sessions: template('10').sessions.filter(session => session.courseCode === 'CSEN 501')}));
    templates.push(template('11', {term: 'Spring'}), template('12', {academicYear: '2025-2026'}));
    created = [];

    mongoose.connection.db = {collection: name => {
      if (name === 'users') return {findOne: async filter => students.find(student => String(student._id) === String(filter._id)) || null};
      if (name === 'courses') return {find: filter => ({toArray: async () => courses.filter(course => filter._id.$in.some(id => String(id) === course._id))})};
      if (name === 'courseofferings') return {find: () => {
        const cursor = {sort: () => cursor, toArray: async () => courses.map(course => ({
          course: course._id, slots: ['tutorial', 'lab'].map(type => ({type, groupNumber: 3, day: 'Tuesday', startTime: '10:15', endTime: '11:45', room: 'H2'}))
        }))};
        return cursor;
      }};
      throw Error(`Unexpected collection: ${name}`);
    }};
    mock.method(Registration, 'find', filter => ({lean: async () => registrations.filter(registration => String(registration.student) === String(filter.student))}));
    mock.method(Term, 'findOne', () => ({sort: () => ({lean: async () => term})}));
    mock.method(StandardScheduleTemplate, 'findOne', filter => ({sort: () => ({lean: async () => templates.find(template => matches(template, filter)) || null})}));
    mock.method(StandardScheduleTemplate, 'find', filter => ({sort: () => ({lean: async () => templates.filter(template => matches(template, filter))})}));
    mock.method(SwapRequest, 'find', () => ({lean: async () => []}));
    mock.method(SwapRequest, 'findOne', () => ({lean: async () => null}));
    mock.method(SwapRequest, 'exists', async () => false);
    mock.method(SwapRequest, 'create', async value => {
      const doc = {_id: '6'.repeat(24), ...value, status: 'Open'};
      created.push(doc);
      return {toObject: () => doc};
    });
    mock.method(swapEvents, 'submitted', async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
    mongoose.connection.db = originalDb;
  });

  it('shows Dina’s group 3 for Yara despite identical component-group numbers, and excludes Yara’s own group 1', async () => {
    const groups = await invoke(getEligibleSwapGroups);
    const schedule = await invoke(getMySwapSchedule);
    assert.equal(groups.status, 200);
    assert.equal(schedule.status, 200);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), ['2', '3']);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), schedule.body.eligibleGroups);
  });

  it('uses the same eligibility in the other direction and rejects other majors, semesters, terms, and course sets', async () => {
    const groups = await invoke(getEligibleSwapGroups, dinaId);
    const schedule = await invoke(getMySwapSchedule, dinaId);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), ['1', '2']);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), schedule.body.eligibleGroups);
  });

  it('preserves every meeting when a preview contains multiple sessions of the same type', async () => {
    const group = templates.find(template => template.studyGroup === '3');
    group.sessions.push({...group.sessions[0], day: 'Wednesday', startTime: '12:15', endTime: '13:45'});
    const result = await invoke(getEligibleSwapGroups);
    const preview = result.body.groups.find(group => group.groupNumber === '3');
    assert.deepEqual(preview.courses[0].lecture.map(meeting => meeting.day), ['Monday', 'Wednesday']);
    assert.equal(preview.courses[0].tutorial.length, 1);
    assert.equal(preview.courses[0].lab.length, 1);
  });

  it('accepts group 3 when submitting Yara’s request and rejects her own group', async () => {
    const valid = await invoke(submitSwapRequest, yaraId, {desiredGroups: ['3']});
    assert.equal(valid.status, 201);
    assert.deepEqual(created[0].desiredGroups, ['3']);
    const invalid = await invoke(submitSwapRequest, yaraId, {desiredGroups: ['1']});
    assert.equal(invalid.status, 400);
    assert.deepEqual(invalid.body.eligibleGroups, ['2', '3']);
    assert.equal(created.length, 1);
  });

  it('returns an empty preview and desired-group list together when no other template matches', async () => {
    templates = templates.filter(template => template.studyGroup === '1');
    const groups = await invoke(getEligibleSwapGroups);
    const schedule = await invoke(getMySwapSchedule);
    assert.deepEqual(groups.body.groups, []);
    assert.deepEqual(schedule.body.eligibleGroups, []);
  });

  it('normalizes academic-year separators and course-code spacing consistently', async () => {
    templates.forEach(template => {
      template.academicYear = template.academicYear.replace('-', '/');
      template.sessions.forEach(session => { session.courseCode = session.courseCode.replace(' ', '').toLowerCase(); });
    });
    const groups = await invoke(getEligibleSwapGroups);
    const schedule = await invoke(getMySwapSchedule);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), ['2', '3']);
    assert.deepEqual(groups.body.groups.map(group => group.groupNumber), schedule.body.eligibleGroups);
  });

  it('ignores a forged userId in the query and uses the authenticated student instead', async () => {
    const result = { status: 200 };
    const response = {
      status(status) { result.status = status; return this; },
      json(value) { result.body = value; return this; }
    };

    await getEligibleSwapGroups({ user: { id: yaraId }, query: { userId: dinaId } }, response, error => { throw error; });

    assert.equal(result.status, 200);
    assert.deepEqual(result.body.groups.map(group => group.groupNumber), ['2', '3']);
  });

  it('applies the deadline, missing-schedule, and advising-student restrictions to both lists', async () => {
    term.swapDeadline = new Date(Date.now() - 1000);
    assert.equal((await invoke(getEligibleSwapGroups)).status, 403);
    assert.equal((await invoke(getMySwapSchedule)).status, 403);
    term.swapDeadline = new Date(Date.now() + 86400000);
    registrations = [];
    assert.equal((await invoke(getEligibleSwapGroups)).status, 409);
    assert.equal((await invoke(getMySwapSchedule)).status, 409);
    students[0].studentType = 'advising';
    assert.equal((await invoke(getEligibleSwapGroups)).status, 403);
    assert.equal((await invoke(getMySwapSchedule)).status, 403);
  });
});

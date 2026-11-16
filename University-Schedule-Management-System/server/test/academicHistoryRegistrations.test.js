import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { User } from '../src/models/User.js';
import { Registration } from '../src/models/Registration.js';
import { getAcademicHistory, downloadAcademicHistoryPdf } from '../src/controllers/userController.js';
import { getMyRegisteredCourses } from '../src/controllers/registeredCoursesController.js';

const id = character => character.repeat(24);
let originalDb, users, student, courses, registrations;

const matches = (document, filter) => Object.entries(filter).every(([key, value]) => String(document[key]) === String(value));

async function invoke(controller, viewer = id('1'), target = id('1'), query = {}) {
  const result = { status: 200, body: null, headers: {} };
  const response = {
    status(value) { result.status = value; return this; },
    json(value) { result.body = value; return this; },
    set(value) { result.headers = value; return this; },
    send(value) { result.body = value; return this; }
  };
  await controller({ user: { id: viewer }, params: { id: target }, query }, response, error => { throw error; });
  return result;
}

const comparable = courses => courses.map(({ code, name, creditHours }) => ({ code, name, creditHours }));

async function assertSynced(viewer = id('1')) {
  const registered = await invoke(getMyRegisteredCourses, viewer, id('1'), { userId: id('1') });
  const history = await invoke(getAcademicHistory, viewer);
  assert.equal(registered.status, 200);
  assert.equal(history.status, 200);
  assert.deepEqual(comparable(history.body.academicHistory.currentCourses), comparable(registered.body.courses));
  assert.equal(history.body.academicHistory.currentCourses.reduce((sum, course) => sum + course.creditHours, 0), registered.body.totalCreditHours);
  return history.body.academicHistory;
}

describe('Academic history current courses stay synchronized with registrations', () => {
  beforeEach(() => {
    originalDb = mongoose.connection.db;
    student = {
      _id: id('1'), studentId: '52-60733', name: 'Adam Nabil', role: 'advising-student',
      completedHours: 183, completedCourses: [{ code: 'CSEN 101', name: 'Completed course', creditHours: 4, grade: 'B' }],
      currentCourses: [], remainingCourses: [{ code: 'MATH 501', name: 'Remaining course', creditHours: 4 }]
    };
    users = [student, { _id: id('2'), role: 'advising-student' }, { _id: id('3'), role: 'advisor' }, { _id: id('4'), role: 'coordinator' }];
    courses = [
      { _id: id('a'), code: 'CSEN 503', name: 'Introduction to Communication Networks', creditHours: 4 },
      { _id: id('b'), code: 'CSEN 901', name: 'Artificial Intelligence', creditHours: 4 },
      { _id: id('c'), code: 'CSEN 903', name: 'Advanced Computer Lab', creditHours: 4 },
      { _id: id('d'), code: 'CSEN 401', name: 'Repeated course', creditHours: 4 }
    ];
    registrations = [
      { student: id('1'), course: id('c') },
      { student: id('1'), course: id('a') },
      { student: id('1'), course: id('b') },
      { student: id('1'), course: id('d'), isFailed: true, advisorApproved: false },
      { student: id('2'), course: id('d') }
    ];
    mock.method(User, 'findOne', filter => {
      const user = users.find(row => matches(row, filter)) || null;
      return { populate: async () => user, then: (resolve, reject) => Promise.resolve(user).then(resolve, reject) };
    });
    mock.method(Registration, 'find', async filter => registrations.filter(row => String(row.student) === String(filter.student)
      && (!filter.$or || row.isFailed !== true || row.advisorApproved === true)));
    mongoose.connection.db = { collection(name) {
      if (name === 'users') return { findOne: async filter => users.find(row => matches(row, filter)) || null };
      assert.equal(name, 'courses');
      return { find: filter => ({ sort: () => ({ toArray: async () => courses
        .filter(course => filter._id.$in.some(value => String(value) === course._id))
        .sort((a, b) => a.code.localeCompare(b.code)) }) }) };
    } };
  });
  afterEach(() => { mock.restoreAll(); mongoose.connection.db = originalDb; });

  it('shows the same three courses and 12 credits when the saved history list is empty', async () => {
    const history = await assertSynced();
    assert.deepEqual(history.currentCourses.map(course => course.code), ['CSEN 503', 'CSEN 901', 'CSEN 903']);
    assert.deepEqual(history.completedCourses, student.completedCourses);
    assert.equal(history.completedHours, 183);
    assert.equal(history.remainingCourses[0].code, 'MATH 501');
  });

  it('ignores stale course snapshots and reflects advisor approval of failed-course registrations', async () => {
    student.currentCourses = [{ code: 'OLD 100', creditHours: 12 }];
    student.academicHistory = { currentCourses: [{ code: 'OLD 200', creditHours: 10 }] };
    assert.equal((await assertSynced()).currentCourses.length, 3);
    registrations.find(row => row.student === id('1') && row.isFailed).advisorApproved = true;
    assert.equal((await assertSynced()).currentCourses.length, 4);
  });

  it('reflects dropped registrations and does not resurrect stale courses when all registrations are removed', async () => {
    student.currentCourses = [{ code: 'OLD 100', creditHours: 12 }];
    registrations = registrations.filter(row => row.course !== id('b'));
    assert.equal((await assertSynced()).currentCourses.length, 2);
    registrations = [];
    assert.deepEqual((await assertSynced()).currentCourses, []);
  });

  it('uses the same current courses for advisor and coordinator academic-history views', async () => {
    await assertSynced(id('3'));
    await assertSynced(id('4'));
  });

  it('supports the underscore student role with the same failed-course approval rule', async () => {
    student.role = 'advising_student';
    assert.equal((await assertSynced()).currentCourses.length, 3);
  });

  it('keeps another student’s registrations private', async () => {
    const forbidden = await invoke(getAcademicHistory, id('2'));
    assert.equal(forbidden.status, 403);
    assert.equal(Registration.find.mock.callCount(), 0);
    const own = await invoke(getMyRegisteredCourses, id('2'), id('1'), { userId: id('1') });
    assert.deepEqual(own.body.courses.map(course => course.code), ['CSEN 401']);
  });

  it('uses current registrations in the downloadable academic-history PDF too', async () => {
    student.currentCourses = [{ code: 'OLD 100', creditHours: 12 }];
    const pdf = await invoke(downloadAcademicHistoryPdf);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers['Content-Type'], 'application/pdf');
    const text = pdf.body.toString().toUpperCase();
    const encoded = value => [...value].map(character => character.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase();
    assert.ok(text.includes(encoded('CSEN 503')));
    assert.ok(text.includes(encoded('CSEN 901')));
    assert.ok(text.includes(encoded('CSEN 903')));
    assert.ok(!text.includes(encoded('OLD 100')));
  });
});

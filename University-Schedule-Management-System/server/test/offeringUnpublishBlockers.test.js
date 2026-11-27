import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { schedulesBlockingUnpublish } from '../src/services/offeringService.js';

const id = (c) => new mongoose.Types.ObjectId(c.repeat(24));
const offering = { _id: id('o'.replace('o', 'a')), course: id('c'), courseCode: 'CSEN 501', academicYear: '2026/2027', term: 'Winter' };

// A stand-in database: each collection answers find(filter) with the rows that match the few filters used.
function fakeDb(data) {
  const matches = (row, filter) => Object.entries(filter).every(([key, cond]) => {
    if (key === 'entries.offering') return (row.entries || []).some((e) => String(e.offering) === String(cond));
    if (key === 'sessions.courseCode') return Array.isArray(row.sessions);
    const value = row[key];
    if (cond && typeof cond === 'object' && '$in' in cond) return cond.$in.some((x) => String(x) === String(value));
    return String(value) === String(cond);
  });
  return { collection: (name) => ({ find: (filter) => ({ project: () => ({ toArray: async () => (data[name] || []).filter((row) => matches(row, filter)) }) }) }) };
}

describe('Unpublishing is blocked when it would invalidate an active or processed schedule (requirement 27)', () => {
  let original;
  beforeEach(() => { original = mongoose.connection.db; });
  afterEach(() => { mongoose.connection.db = original; });

  it('is blocked by an advising schedule that uses the offering', async () => {
    mongoose.connection.db = fakeDb({
      scheduledrafts: [{ student: id('1'), status: 'Ready for Student Review', entries: [{ offering: offering._id }] }],
      users: [{ _id: id('1'), fullName: 'Advising Student', studentId: '55-00001' }]
    });
    const blockers = await schedulesBlockingUnpublish(offering);
    assert.deepEqual(blockers, ['1 advising student schedule uses it: Advising Student (55-00001) – Ready for Student Review']);
  });

  it("is blocked by a normal student's processed schedule built from a template that contains the course", async () => {
    mongoose.connection.db = fakeDb({
      standardscheduletemplates: [{ major: 'CSEN', semester: 5, studyGroup: 'G1', academicYear: '2026-2027', term: 'Winter', sessions: [{ courseCode: 'CSEN 501' }] }],
      registered_courses: [{ student: id('2'), course: offering.course }],
      users: [{ _id: id('2'), role: 'normal_student', fullName: 'Normal Student', studentId: '60-00002', major: 'CSEN', currentSemester: 5, studyGroup: 'G1' }]
    });
    assert.deepEqual(await schedulesBlockingUnpublish(offering), ['1 normal student processed schedule uses it: Normal Student (60-00002)']);
  });

  it('is allowed when no schedule uses the offering', async () => {
    mongoose.connection.db = fakeDb({
      standardscheduletemplates: [{ major: 'CSEN', semester: 5, studyGroup: 'G1', academicYear: '2026-2027', term: 'Winter', sessions: [{ courseCode: 'MATH 501' }] }],
      registered_courses: [{ student: id('2'), course: offering.course }],
      users: [{ _id: id('2'), role: 'normal_student', major: 'CSEN', currentSemester: 5, studyGroup: 'G1' }]
    });
    assert.deepEqual(await schedulesBlockingUnpublish(offering), []);
  });
});

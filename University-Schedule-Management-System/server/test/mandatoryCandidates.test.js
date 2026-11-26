import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { getMandatoryCourses } from '../src/controllers/academicController.js';
import { StudentCourse } from '../src/models/StudentCourse.js';

const studentId = 'a'.repeat(24);
let originalDb, query;

describe('Mandatory course candidates', () => {
  beforeEach(() => {
    originalDb = mongoose.connection.db;
    mongoose.connection.db = {
      collection: () => ({ findOne: async () => ({ _id: new mongoose.Types.ObjectId(studentId) }) })
    };
    const records = [
      { status: 'failed', course: { code: 'CSEN 101', name: 'Failed course', credits: 4 } },
      { status: 'unattended', hasApprovedRemoval: false, course: { code: 'CSEN 201', name: 'Unattended course', credits: 3 } },
      { status: 'failed', hasApprovedRemoval: true, course: { code: 'MATH 101', name: 'Removed course', credits: 3 } },
      { status: 'passed', course: { code: 'PHYS 101', name: 'Passed course', credits: 3 } }
    ];
    mock.method(StudentCourse, 'find', filter => {
      query = filter;
      return {
        populate() { return this; },
        lean: async () => records.filter(record =>
          filter.status.$in.includes(record.status) && record.hasApprovedRemoval !== filter.hasApprovedRemoval.$ne
        )
      };
    });
  });

  afterEach(() => {
    mock.restoreAll();
    mongoose.connection.db = originalDb;
  });

  it('returns failed and unattended candidates, including records without a removal flag', async () => {
    const result = { statusCode: 200, body: null };
    const response = {
      status(code) { result.statusCode = code; return this; },
      json(body) { result.body = body; return this; }
    };

    await getMandatoryCourses({ params: { id: studentId } }, response, error => { throw error; });

    assert.deepEqual(query.status.$in, ['failed', 'unattended']);
    assert.deepEqual(query.hasApprovedRemoval, { $ne: true });
    assert.deepEqual(result.body.mandatoryCourses.map(course => course.status), ['failed', 'unattended']);
    assert.equal(result.statusCode, 200);
  });
});

import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { CourseOffering } from '../src/models/CourseOffering.js';
import { changeGroup } from '../src/services/advisingScheduleService.js';

const offering = {
  _id: 'offering-id',
  slots: [
    { type: 'lecture', groupNumber: 2 },
    { type: 'lecture', groupNumber: 3 },
    { type: 'tutorial', groupNumber: 5, parentGroup: 3 },
    { type: 'lab', groupNumber: 4, parentGroup: 2 }
  ]
};

function entry() {
  return {
    course: 'course-id',
    courseCode: 'ELCT 301',
    offering: offering._id,
    lectureGroup: 3,
    tutorialGroup: 5,
    labGroup: null
  };
}

describe('advising schedule group parent checks', () => {
  afterEach(() => mock.restoreAll());

  it('rejects a lab group that belongs to a different lecture group', async () => {
    mock.method(CourseOffering, 'findOne', () => ({ lean: async () => offering }));

    const result = await changeGroup({ entries: [] }, entry(), 'lab', 4);

    assert.equal(result.ok, false);
    assert.equal(result.status, 409);
    assert.match(result.message, /lab group 4 belongs to lecture group 2, not the selected lecture group 3/);
  });

  it('requires an assigned child group to be removed before changing its lecture group', async () => {
    mock.method(CourseOffering, 'findOne', () => ({ lean: async () => offering }));

    const result = await changeGroup({ entries: [] }, entry(), 'lecture', 2);

    assert.equal(result.ok, false);
    assert.equal(result.status, 409);
    assert.match(result.message, /tutorial group 5 belongs to lecture group 3\. Remove it before selecting lecture group 2/);
  });
});

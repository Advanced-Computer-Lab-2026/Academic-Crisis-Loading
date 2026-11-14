import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutTimetableSessions} from '../src/timetableLayout.js';

const slot = (start, end, dayIndex = 0) => ({start, end, dayIndex});
const assertSeparated = sessions => {
  for (const [index, a] of sessions.entries()) {
    for (const b of sessions.slice(index + 1)) {
      const intersect = a.dayIndex === b.dayIndex && Math.floor(a.start / 15) < Math.ceil(b.end / 15) && Math.floor(b.start / 15) < Math.ceil(a.end / 15);
      if (intersect) assert.notEqual(a.lane, b.lane);
    }
  }
};

test('Dina’s partially overlapping classes occupy separate columns without changing their times', () => {
  const input = [slot(705, 795), slot(735, 825), slot(615, 705, 3), slot(630, 720, 3)];
  const result = layoutTimetableSessions(input);
  assertSeparated(result);
  assert.deepEqual(result.map(({start,end})=>({start,end})), input.map(({start,end})=>({start,end})));
  assert.ok(result.every(session => session.laneCount === 2));
  assert.ok(input.every(session => !('lane' in session)));
});

test('identical, nested and chained sessions remain visible with enough columns', () => {
  const result = layoutTimetableSessions([slot(600, 780), slot(600, 660), slot(630, 690), slot(690, 810)]);
  assertSeparated(result);
  assert.ok(result.every(session => session.laneCount === 3));
  assert.equal(result[3].lane, result[1].lane);
});

test('back-to-back classes and classes on different days retain full width', () => {
  const result = layoutTimetableSessions([slot(510, 600), slot(600, 690), slot(510, 600, 1)]);
  assert.ok(result.every(session => session.laneCount === 1 && session.lane === 0));
  assert.deepEqual(layoutTimetableSessions([]), []);
});

test('quarter-hour rounding cannot make otherwise separate cards cover each other', () => {
  assertSeparated(layoutTimetableSessions([slot(490, 500), slot(500, 520)]));
});

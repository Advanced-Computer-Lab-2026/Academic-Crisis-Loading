import test from 'node:test';
import assert from 'node:assert/strict';
import { canRequestTrackHead, previewWeek } from '../src/services/clubMatching.js';

test('track-head requests require a conflict-free schedule and no active request', () => {
  assert.equal(canRequestTrackHead('fits', false), true);
  assert.equal(canRequestTrackHead('conflict', false), false);
  assert.equal(canRequestTrackHead('unknown', false), false);
  assert.equal(canRequestTrackHead('fits', true), false);
});

test('club week preview keeps timetable details and includes Friday', () => {
  const preview = previewWeek(
    [{
      day: 'Saturday',
      sessions: [{
        courseCode: 'CSEN 503',
        courseName: 'Introduction to Communication Networks',
        type: 'Tutorial',
        groupNumber: '1',
        startTime: '10:15',
        endTime: '11:45',
        location: 'C3.112'
      }]
    }],
    [{ day: 'Sunday', startTime: '18:00', endTime: '19:30', location: 'H3' }]
  );

  assert.equal(preview.week.length, 7);
  assert.equal(preview.week[0].sessions[0].courseName, 'Introduction to Communication Networks');
  assert.equal(preview.week[0].sessions[0].groupNumber, '1');
  assert.equal(preview.week[1].sessions[0].kind, 'new-club');
  assert.equal(preview.week[1].sessions[0].type, 'club');
  assert.equal(preview.week[1].sessions[0].location, 'H3');
  assert.equal(preview.week[6].day, 'Friday');
});

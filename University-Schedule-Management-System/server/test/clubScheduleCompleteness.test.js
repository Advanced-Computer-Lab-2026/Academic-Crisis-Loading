import assert from 'node:assert/strict';
import test from 'node:test';
import { tracksMissingSessions } from '../src/utils/clubScheduleValidation.js';

const club = {
  tracks: [
    { _id: 'track-one', name: 'Public Relations' },
    { _id: 'track-two', name: 'Media & Marketing' }
  ]
};

test('requires a session in every club track', () => {
  const missing = tracksMissingSessions(club, {
    trackSessions: [{ track: 'track-one', sessions: [{ day: 'Sunday' }] }]
  });
  assert.deepEqual(missing, ['Media & Marketing']);
});

test('accepts schedules with sessions in every track', () => {
  const missing = tracksMissingSessions(club, {
    trackSessions: [
      { track: 'track-one', sessions: [{ day: 'Sunday' }] },
      { track: 'track-two', sessions: [{ day: 'Monday' }] }
    ]
  });
  assert.deepEqual(missing, []);
});

test('requires a general session when the club has no tracks', () => {
  assert.deepEqual(tracksMissingSessions({ tracks: [] }, { trackSessions: [] }), ['Club sessions']);
  assert.deepEqual(tracksMissingSessions({ tracks: [] }, {
    trackSessions: [{ track: null, sessions: [{ day: 'Sunday' }] }]
  }), []);
});

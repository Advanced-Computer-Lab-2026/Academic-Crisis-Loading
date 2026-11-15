import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvents, toOutlook } from '../src/routes/calendar.js';

describe('Outlook calendar event details', () => {
  it('includes an available instructor in the details shown when an event is opened', () => {
    const events = buildEvents([{
      day: 'Monday',
      sessions: [
        {
          courseCode: 'CSEN 101',
          courseName: 'Introduction to Computing',
          type: 'lecture',
          groupNumber: 1,
          startTime: '10:00',
          endTime: '11:00',
          room: 'A1',
          instructor: 'Dr. Ada Lovelace'
        },
        {
          courseCode: 'CSEN 102',
          courseName: 'Data Structures',
          type: 'tutorial',
          groupNumber: 2,
          startTime: '11:00',
          endTime: '12:00',
          room: 'B2'
        }
      ]
    }], {
      teachingStart: new Date('2026-11-14T00:00:00Z'),
      teachingEnd: new Date('2026-11-30T00:00:00Z')
    }, 'student-id');

    const outlookEvents = events.map((event) => toOutlook(event, 'student-id'));
    assert.match(outlookEvents[0].subject, /Instructor: Dr\. Ada Lovelace/);
    assert.doesNotMatch(outlookEvents[1].subject, /Instructor:/);
    assert.match(outlookEvents[0].body.content, /Instructor: Dr\. Ada Lovelace/);
    assert.doesNotMatch(outlookEvents[1].body.content, /Instructor:/);
  });
});

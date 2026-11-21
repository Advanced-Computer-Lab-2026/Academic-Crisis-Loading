import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Registration } from '../src/models/Registration.js';
import { Term } from '../src/models/Term.js';
import { StandardScheduleTemplate } from '../src/models/StandardScheduleTemplate.js';
import { SwapRequest } from '../src/models/SwapRequest.js';
import { swapEvents } from '../src/services/swapService.js';
import { completeSwapRequest } from '../src/controllers/scheduleSwapController.js';

const viewerId = '1'.repeat(24);
const requesterId = '2'.repeat(24);
const requestId = '3'.repeat(24);
const courseIds = ['4'.repeat(24), '5'.repeat(24)];
const termId = '6'.repeat(24);

let originalDb;
let users;
let registrations;
let courses;
let offerings;
let templates;
let term;
let request;

const idOf = (value) => String(value?._id ?? value);

async function invoke() {
  const result = { status: 200 };
  const response = {
    status(status) { result.status = status; return this; },
    json(value) { result.body = value; return this; }
  };
  await completeSwapRequest(
    { user: { id: viewerId }, params: { id: requestId } },
    response,
    (error) => { throw error; }
  );
  return result;
}

describe('Completed whole-schedule swaps', () => {
  beforeEach(() => {
    originalDb = mongoose.connection.db;
    term = {
      _id: termId,
      academicYear: '2026-2027',
      season: 'Winter',
      termStart: new Date(Date.now() - 86400000),
      termEnd: new Date(Date.now() + 86400000),
      swapDeadline: new Date(Date.now() + 86400000)
    };
    users = [
      { _id: viewerId, role: 'normal-student', studentType: 'normal', major: 'DMET', currentSemester: 5, studyGroup: '1' },
      { _id: requesterId, role: 'normal-student', studentType: 'normal', major: 'DMET', currentSemester: 5, studyGroup: '3' }
    ];
    courses = courseIds.map((_id, index) => ({
      _id,
      code: `CSEN 50${index + 1}`,
      name: `Course ${index + 1}`
    }));
    registrations = users.flatMap((user) => courses.map((course) => ({
      _id: `${user._id.slice(0, 1)}${course._id.slice(0, 1)}`.padEnd(24, 'a'),
      student: user._id,
      course: course._id,
      lectureGroup: Number(user.studyGroup),
      tutorialGroup: Number(user.studyGroup),
      labGroup: Number(user.studyGroup)
    })));
    templates = ['1', '3'].map((studyGroup) => ({
      academicYear: '2026-2027',
      term: 'Winter',
      major: 'DMET',
      semester: 5,
      studyGroup,
      sessions: courses.flatMap((course, courseIndex) => ['lecture', 'tutorial', 'lab'].map((activityType, typeIndex) => {
        const hour = 8 + (courseIndex * 3 + typeIndex) * 2;
        const startTime = `${String(hour).padStart(2, '0')}:00`;
        const endTime = `${String(hour + 1).padStart(2, '0')}:45`;
        return {
          courseCode: course.code,
          courseName: course.name,
          activityType,
          groupNumber: studyGroup,
          day: 'Monday',
          startTime,
          endTime,
          room: `G${studyGroup}-${activityType}`
        };
      }))
    }));
    offerings = courses.map((course) => ({
      _id: `7${course._id.slice(1)}`,
      course: course._id,
      academicYear: '2026/2027',
      term: 'Winter',
      status: 'published',
      createdAt: new Date(),
      slots: ['lecture', 'tutorial', 'lab'].flatMap((type) => ['1', '3'].map((groupNumber) => ({
        _id: `${course._id.slice(0, 1)}${type}${groupNumber}`.padEnd(24, 'b'),
        type,
        groupNumber: Number(groupNumber),
        day: 'Monday',
        startTime: '08:30',
        endTime: '10:00',
        room: `G${groupNumber}-${type}`,
        assignedCount: 1,
        maxCapacity: 10
      })))
    }));
    request = {
      _id: requestId,
      status: 'Open',
      requester: requesterId,
      term: termId,
      currentGroup: 'L3 G3',
      desiredGroups: ['L1 G1'],
      courseKey: 'CSEN501|CSEN502',
      major: 'DMET',
      semester: 5
    };

    mongoose.connection.db = {
      collection(name) {
        if (name === 'users') {
          return {
            findOne: async (filter) => users.find((user) => idOf(filter._id) === idOf(user)) ?? null,
            updateOne: async (filter, update) => {
              const user = users.find((item) => idOf(item) === idOf(filter._id));
              if (!user) return { matchedCount: 0, modifiedCount: 0 };
              Object.assign(user, update.$set);
              return { matchedCount: 1, modifiedCount: 1 };
            }
          };
        }
        if (name === 'courses') {
          return {
            find: (filter) => ({
              toArray: async () => courses.filter((course) => filter._id.$in.some((id) => idOf(id) === idOf(course)))
            })
          };
        }
        if (name === 'courseofferings') {
          return {
            find: (filter) => {
              const cursor = {
                sort: () => cursor,
                toArray: async () => offerings.filter((offering) =>
                  filter.course.$in.some((id) => idOf(id) === idOf(offering.course)) &&
                  (!filter.term || filter.term === offering.term) &&
                  filter.status === offering.status
                )
              };
              return cursor;
            },
            updateOne: async (filter, update) => {
              const offering = offerings.find((item) => idOf(item) === idOf(filter._id));
              const slotId = idOf(filter.slots?.$elemMatch?._id ?? filter['slots._id']);
              const slot = offering?.slots.find((item) => idOf(item) === slotId);
              if (!slot) return { matchedCount: 0, modifiedCount: 0 };
              const assignedCountFilter = filter.slots?.$elemMatch?.assignedCount;
              if (assignedCountFilter?.$not?.$gte !== undefined &&
                  slot.assignedCount >= assignedCountFilter.$not.$gte) {
                return { matchedCount: 0, modifiedCount: 0 };
              }
              if (assignedCountFilter?.$gt !== undefined && slot.assignedCount <= assignedCountFilter.$gt) {
                return { matchedCount: 0, modifiedCount: 0 };
              }
              slot.assignedCount += update.$inc['slots.$.assignedCount'];
              return { matchedCount: 1, modifiedCount: 1 };
            }
          };
        }
        throw new Error(`Unexpected collection: ${name}`);
      }
    };

    mock.method(mongoose, 'startSession', async () => ({
      withTransaction: async (work) => work(),
      endSession: async () => {}
    }));
    mock.method(Registration, 'find', (filter) => ({
      lean: async () => registrations.filter((registration) =>
        filter.student?.$in
          ? filter.student.$in.some((id) => idOf(id) === idOf(registration.student))
          : idOf(filter.student) === idOf(registration.student)
      )
    }));
    mock.method(Registration, 'bulkWrite', async (operations) => {
      for (const operation of operations) {
        const registration = registrations.find((item) => idOf(item) === idOf(operation.updateOne.filter._id));
        if (registration) Object.assign(registration, operation.updateOne.update.$set);
      }
      return { modifiedCount: operations.length };
    });
    mock.method(Term, 'findOne', () => ({ sort: () => ({ lean: async () => term }), lean: async () => term }));
    mock.method(SwapRequest, 'find', () => ({ lean: async () => [] }));
    mock.method(SwapRequest, 'findById', () => ({ lean: async () => request }));
    mock.method(SwapRequest, 'exists', () => ({ session: async () => false }));
    mock.method(SwapRequest, 'findOneAndUpdate', async () => request);
    mock.method(SwapRequest, 'updateOne', async () => ({ modifiedCount: 1 }));
    mock.method(StandardScheduleTemplate, 'findOne', (filter) => ({
      sort: () => ({ lean: async () => templates.find((template) => template.studyGroup === filter.studyGroup) ?? null })
    }));
    mock.method(swapEvents, 'completed', async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
    mongoose.connection.db = originalDb;
  });

  it('applies each destination group’s lecture, tutorial, and lab assignments and updates seat counts', async () => {
    const result = await invoke();

    assert.equal(result.status, 200, JSON.stringify(result.body));
    const dinaRegistrations = registrations.filter((registration) => registration.student === requesterId);
    assert.ok(dinaRegistrations.every((registration) =>
      registration.lectureGroup === 1 &&
      registration.tutorialGroup === 1 &&
      registration.labGroup === 1
    ));
    assert.ok(registrations.filter((registration) => registration.student === viewerId).every((registration) =>
      registration.lectureGroup === 3 &&
      registration.tutorialGroup === 3 &&
      registration.labGroup === 3
    ));
    assert.ok(offerings.every((offering) => offering.slots
      .filter((slot) => slot.groupNumber === 1)
      .every((slot) => slot.assignedCount === 1)));
    assert.ok(offerings.every((offering) => offering.slots
      .filter((slot) => slot.groupNumber === 3)
      .every((slot) => slot.assignedCount === 1)));
    for (const registration of dinaRegistrations) {
      const offering = offerings.find((item) => item.course === registration.course);
      for (const type of ['lecture', 'tutorial', 'lab']) {
        const group = registration[`${type}Group`];
        const slot = offering.slots.find((item) => item.type === type && item.groupNumber === group);
        assert.equal(slot.room, `G1-${type}`);
      }
    }
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, buildGrid, dayOfDate, deriveSlots, findSuggestion, freeRoomsFor, freeWindow, lockKeysFor,
  nearBuildingsFor, planDates, roomsFromOfferings, weekStartOf
} from '../src/services/studyPlannerCore.js';

const CAMPUS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOTS = [
  { start: '08:30', end: '10:00' }, { start: '10:15', end: '11:45' }, { start: '12:00', end: '13:30' }
].map((s) => ({ ...s, label: `${s.start}–${s.end}` }));

test('dates: weekday, week start (Saturday) and campus days skip Friday', () => {
  assert.equal(dayOfDate('2026-12-08'), 'Tuesday');
  assert.equal(weekStartOf('2026-12-08'), '2026-12-05');
  assert.equal(weekStartOf('2026-12-05'), '2026-12-05');
  assert.equal(weekStartOf('2026-12-11'), '2026-12-05'); // Friday belongs to the week that started Saturday
  const dates = planDates({ today: '2026-12-08', count: 6, campusDays: CAMPUS });
  assert.deepEqual(dates, ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-12', '2026-12-13', '2026-12-14']);
  assert.deepEqual(planDates({ today: '2026-12-08', count: 6, lastDate: '2026-12-09', campusDays: CAMPUS }), ['2026-12-08', '2026-12-09']);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('slots come from the most used offering times, without overlaps', () => {
  const slots = deriveSlots([
    { type: 'lecture', startTime: '08:30', endTime: '10:00' },
    { type: 'tutorial', startTime: '08:30', endTime: '10:00' },
    { type: 'tutorial', startTime: '10:15', endTime: '11:45' },
    { type: 'tutorial', startTime: '09:00', endTime: '10:30' }, // overlaps the more common 08:30 slot
    { type: 'lab', startTime: '13:45', endTime: '15:15' } // labs are ignored
  ], []);
  assert.deepEqual(slots.map((s) => s.start), ['08:30', '10:15']);
  assert.deepEqual(deriveSlots([], [{ start: '12:00', end: '13:30' }]).map((s) => s.label), ['12:00–13:30']);
  // slots outside campus hours or of an odd length are ignored
  const odd = deriveSlots([
    { type: 'tutorial', startTime: '01:45', endTime: '03:15' },
    { type: 'tutorial', startTime: '04:45', endTime: '06:15' },
    { type: 'tutorial', startTime: '08:30', endTime: '10:00' },
    { type: 'tutorial', startTime: '10:15', endTime: '10:30' }
  ], []);
  assert.deepEqual(odd.map((s) => s.start), ['08:30']);
});

test('grid: busy, free, best and past cells', () => {
  const people = [
    { id: 'a', name: 'Mariam Hassan', isYou: true, weekly: [{ day: 'Tuesday', startTime: '08:30', endTime: '10:00', kind: 'class' }], sessions: [] },
    { id: 'b', name: 'Omar Khaled', weekly: [{ day: 'Tuesday', startTime: '12:00', endTime: '13:30', kind: 'class' }, { day: 'Wednesday', startTime: '10:15', endTime: '11:45', kind: 'club' }], sessions: [] }
  ];
  const [tue, wed] = buildGrid({ people, dates: ['2026-12-08', '2026-12-09'], slots: SLOTS, today: '2026-12-07', nowMinutes: 0 });
  assert.equal(tue.cells[0].state, 'busy');
  assert.deepEqual(tue.cells[0].busyNames, ['You']);
  assert.equal(tue.cells[1].state, 'free');
  assert.equal(tue.cells[1].best, true); // both have classes on Tuesday
  assert.equal(tue.cells[2].busyNames[0], 'Omar');
  assert.equal(wed.cells[1].state, 'busy'); // club meeting
  assert.equal(wed.cells[0].best, false); // Mariam has no class on Wednesday
  assert.equal(tue.cells[1].score, 3);

  const [today] = buildGrid({ people, dates: ['2026-12-08'], slots: SLOTS, today: '2026-12-08', nowMinutes: 11 * 60 });
  assert.equal(today.cells[0].state, 'past');
  assert.equal(today.cells[1].state, 'free'); // 10:15–11:45 is still running
});

test('a dated study session makes the person busy only on that date', () => {
  const people = [{ id: 'a', name: 'A', isYou: true, weekly: [], sessions: [{ date: '2026-12-08', startTime: '10:15', endTime: '11:45' }] }];
  const [tue, wed] = buildGrid({ people, dates: ['2026-12-08', '2026-12-09'], slots: SLOTS, today: '2026-12-07', nowMinutes: 0 });
  assert.equal(tue.cells[1].state, 'busy');
  assert.equal(wed.cells[1].state, 'free');
});

test('free window: free until the next class, or in class until it ends', () => {
  const blocks = [{ start: 600, end: 690 }, { start: 735, end: 825 }];
  assert.deepEqual(freeWindow(blocks, 500), { freeNow: true, until: '10:00' });
  assert.deepEqual(freeWindow(blocks, 620), { freeNow: false, until: '11:30' });
  assert.deepEqual(freeWindow(blocks, 900), { freeNow: true, until: null });
});

const OFFERING_SLOTS = [
  { type: 'tutorial', day: 'Tuesday', startTime: '08:30', endTime: '10:00', room: 'c7.201', maxCapacity: 25 },
  { type: 'tutorial', day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C7.201', maxCapacity: 30 },
  { type: 'lecture', day: 'Tuesday', startTime: '08:30', endTime: '10:00', room: 'H1', maxCapacity: 250 },
  { type: 'tutorial', day: 'Sunday', startTime: '10:15', endTime: '11:45', room: 'B2.105', maxCapacity: 2 },
  { type: 'lab', day: 'Tuesday', startTime: '10:15', endTime: '11:45', room: 'C6.LAB', maxCapacity: 20 }
];

test('rooms: built from offerings, labs excluded, largest capacity kept', () => {
  const rooms = roomsFromOfferings(OFFERING_SLOTS);
  assert.deepEqual(rooms.map((r) => r.code), ['B2.105', 'C7.201', 'H1']);
  assert.equal(rooms.find((r) => r.code === 'C7.201').seats, 30);
  assert.equal(rooms.find((r) => r.code === 'H1').typeLabel, 'Lecture hall');
});

test('free rooms: class, club meeting and booking block a room; capacity and nearby building rank', () => {
  const rooms = roomsFromOfferings(OFFERING_SLOTS);
  const near = nearBuildingsFor(
    [{ isYou: true, name: 'A', weekly: [{ day: 'Tuesday', startTime: '08:30', endTime: '10:00', room: 'H1', kind: 'class' }] }],
    '2026-12-08', '10:15', '11:45'
  );
  let free = freeRoomsFor({ rooms, date: '2026-12-08', start: '10:15', end: '11:45', size: 3, extraWeekly: [], sessions: [], nearBuildings: near });
  assert.deepEqual(free.map((r) => r.code), ['H1', 'C7.201']); // B2.105 has 2 seats; H1 is where you just were
  assert.equal(free[0].note, 'Same building as your 08:30 class');
  assert.equal(free.find((r) => r.code === 'C7.201').freeUntil, '12:00');

  free = freeRoomsFor({
    rooms, date: '2026-12-08', start: '10:15', end: '11:45', size: 3,
    extraWeekly: [{ room: 'H1', day: 'Tuesday', startTime: '10:00', endTime: '11:00' }],
    sessions: [{ id: 's1', room: 'C7.201', date: '2026-12-08', startTime: '10:15', endTime: '11:45' }]
  });
  assert.deepEqual(free.map((r) => r.code), []);
  // the session being re-checked does not block itself
  free = freeRoomsFor({ rooms, date: '2026-12-08', start: '10:15', end: '11:45', size: 3, extraWeekly: [], sessions: [{ id: 's1', room: 'C7.201', date: '2026-12-08', startTime: '10:15', endTime: '11:45' }], ignoreSessionId: 's1' });
  assert.ok(free.some((r) => r.code === 'C7.201'));
});

test('suggestion: first slot where everyone and a room are free', () => {
  const rooms = roomsFromOfferings(OFFERING_SLOTS);
  const people = [{ id: 'a', name: 'A', isYou: true, weekly: [{ day: 'Tuesday', startTime: '10:15', endTime: '11:45', kind: 'class' }], sessions: [] }];
  const s = findSuggestion({
    people, dates: ['2026-12-08'], slots: SLOTS, rooms, size: 1, extraWeekly: [], sessions: [], today: '2026-12-07', nowMinutes: 0
  });
  assert.equal(s.date, '2026-12-08');
  assert.ok(['08:30', '12:00'].includes(s.startTime));
  assert.ok(s.room);
});

test('lock keys: one for the room and one per person', () => {
  assert.deepEqual(lockKeysFor({ room: 'c7.201', date: '2026-12-08', startTime: '10:15', userIds: ['u1', 'u2'] }), [
    'room:C7.201:2026-12-08:10:15', 'user:u1:2026-12-08:10:15', 'user:u2:2026-12-08:10:15'
  ]);
});

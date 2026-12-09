import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXAM_RULES, analyse, assignSeats, examPeriod, firstExamDayFrom, gapAfter, hardestFirst, moveOptions, randomFrom, scheduleExams
} from '../src/services/examSchedulerCore.js';

const START = '2027-02-06'; // a Saturday

// Random but repeatable registrations: `students` students, each in `perStudent` of the given courses.
function makeExams(courses, students, perStudent, seed = 1) {
  const random = randomFrom(seed);
  const exams = courses.map(([code, creditHours]) => ({ id: code, code, creditHours, students: [] }));
  for (let s = 0; s < students; s += 1) {
    const picked = new Set();
    while (picked.size < Math.min(perStudent, exams.length)) picked.add(Math.floor(random() * exams.length));
    for (const i of picked) exams[i].students.push(`s${s}`);
  }
  return exams;
}

const COURSES = [['MATH301', 8], ['DMET702', 7], ['CSEN301', 6], ['CSEN502', 6], ['CSEN701', 5], ['PHYS301', 5],
  ['CSEN503', 4], ['CSEN901', 4], ['DMET704', 4], ['MATH501', 4], ['DMET602', 3], ['PHYSp', 2], ['MNGT601', 2]];

function perStudentDates(exams, placements) {
  const date = new Map(placements.map((p) => [p.id, p]));
  const map = new Map();
  for (const exam of exams) {
    if (!date.has(exam.id)) continue;
    for (const s of exam.students) {
      if (!map.has(s)) map.set(s, []);
      map.get(s).push({ ...date.get(exam.id), creditHours: exam.creditHours });
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.offset - b.offset);
  return map;
}

test('the period is two weeks and Fridays are never exam days', () => {
  const period = examPeriod(START);
  assert.equal(period.length, 14);
  assert.equal(period[0].date, START);
  assert.equal(period[13].date, '2027-02-19');
  assert.deepEqual(period.filter((d) => !d.isExamDay).map((d) => d.day), ['Friday', 'Friday']);
  assert.equal(firstExamDayFrom('2027-02-05'), '2027-02-06'); // Friday -> Saturday
});

test('hardest first: credit hours descending, equal credit hours shuffled', () => {
  const exams = [['A', 4], ['B', 6], ['C', 4], ['D', 2], ['E', 4], ['F', 6]].map(([id, creditHours]) => ({ id, creditHours }));
  const orders = new Set();
  for (let seed = 1; seed <= 30; seed += 1) {
    const order = hardestFirst(exams, randomFrom(seed));
    assert.deepEqual(order.map((e) => e.creditHours), [6, 6, 4, 4, 4, 2]);
    orders.add(order.map((e) => e.id).join(''));
  }
  assert.ok(orders.size > 1, 'ties should not always come out in the same order');
});

test('never two exams on the same day, never back to back, never on Friday', () => {
  // Dense random registrations (many cannot fit at all): the hard rules must still hold.
  for (let seed = 1; seed <= 4; seed += 1) {
    const exams = makeExams(COURSES, 60, 5, seed);
    const result = scheduleExams({ exams, startDate: START, seed });
    for (const p of result.placements) assert.notEqual(p.day, 'Friday');
    for (const list of perStudentDates(exams, result.placements).values()) {
      for (let i = 1; i < list.length; i += 1) {
        assert.ok(list[i].offset - list[i - 1].offset >= EXAM_RULES.minGapDays, `gap ${list[i].offset - list[i - 1].offset} for seed ${seed}`);
      }
    }
    assert.equal(result.analysis.violations.length, 0);
  }
});

// Like the real data: each cohort (major + semester) takes its own courses; a few students also retake one course
// of another cohort.
function cohortExams(seed, retakeChance = 0.15) {
  const random = randomFrom(seed);
  const cohorts = [
    [['MATH301', 8], ['CSEN301', 6], ['PHYS301', 5], ['DMET602', 3]],
    [['CSEN502', 6], ['CSEN503', 4], ['MATH501', 4], ['PHYSp', 2]],
    [['DMET702', 7], ['CSEN701', 5], ['DMET704', 4], ['MNGT601', 2]]
  ];
  const exams = cohorts.flat().map(([code, creditHours]) => ({ id: code, code, creditHours, students: [] }));
  const find = (code) => exams.find((e) => e.id === code);
  let n = 0;
  cohorts.forEach((courses, c) => {
    for (let i = 0; i < 15; i += 1) {
      const student = `s${n += 1}`;
      courses.forEach(([code]) => find(code).students.push(student));
      if (random() < retakeChance) find(cohorts[(c + 1) % 3][Math.floor(random() * 4)][0]).students.push(student);
    }
  });
  return exams;
}

test('recovery gaps: 3 days after a heavy exam, 2 after a lighter one, when the period allows it', () => {
  // Separate cohorts with 4 exams each always fit with the full gaps.
  for (let seed = 1; seed <= 10; seed += 1) {
    const exams = cohortExams(seed, 0);
    const result = scheduleExams({ exams, startDate: START, seed });
    assert.equal(result.unplaced.length, 0);
    assert.equal(result.analysis.shortened.length, 0, `seed ${seed} shortened a gap`);
    for (const list of perStudentDates(exams, result.placements).values()) {
      for (let i = 1; i < list.length; i += 1) {
        assert.ok(list[i].offset - list[i - 1].offset >= gapAfter(list[i - 1].creditHours));
      }
    }
  }
});

// Exhaustive search: can every exam be placed with only the hard rules (no same day, no back to back, no Friday)?
function placeableAtAll(exams) {
  const days = examPeriod(START).filter((d) => d.isExamDay).map((d) => d.offset);
  const clash = exams.map((a) => exams.map((b) => a !== b && a.students.some((s) => b.students.includes(s))));
  const order = exams.map((_, i) => i).sort((a, b) => clash[b].filter(Boolean).length - clash[a].filter(Boolean).length);
  const at = new Array(exams.length).fill(null);
  const fill = (k) => {
    if (k === order.length) return true;
    const i = order[k];
    for (const d of days) {
      if (at.some((o, j) => o !== null && clash[i][j] && Math.abs(o - d) < 2)) continue;
      at[i] = d;
      if (fill(k + 1)) return true;
      at[i] = null;
    }
    return false;
  };
  return fill(0);
}

test('with retakes linking the cohorts: everything is placed whenever that is possible, and no gap is ever below 2 days', () => {
  let possible = 0;
  for (let seed = 1; seed <= 10; seed += 1) {
    const exams = cohortExams(seed);
    const result = scheduleExams({ exams, startDate: START, seed });
    if (placeableAtAll(exams)) {
      possible += 1;
      assert.equal(result.unplaced.length, 0, `seed ${seed} can be fully placed`);
    } else {
      assert.ok(result.unplaced.length >= 1, `seed ${seed} cannot be fully placed`);
    }
    assert.equal(result.analysis.violations.length, 0);
    assert.ok(result.analysis.shortened.every((item) => item.gap >= 2));
  }
  assert.ok(possible >= 5);
});

test('a student\'s hardest exam is never after a lighter exam of the same student (cohorts)', () => {
  for (let seed = 1; seed <= 10; seed += 1) {
    const exams = cohortExams(seed, 0);
    const result = scheduleExams({ exams, startDate: START, seed });
    for (const list of perStudentDates(exams, result.placements).values()) {
      const top = Math.max(...list.map((e) => e.creditHours));
      const firstTop = list.findIndex((e) => e.creditHours === top);
      assert.ok(list.slice(0, firstTop).every((e) => e.creditHours === top), `seed ${seed}`);
    }
  }
});

test('heavier exams of a student come before lighter ones', () => {
  const exams = [
    { id: 'H8', code: 'H8', creditHours: 8, students: ['a', 'b'] },
    { id: 'L2', code: 'L2', creditHours: 2, students: ['a'] },
    { id: 'M5', code: 'M5', creditHours: 5, students: ['a', 'b'] },
    { id: 'L3', code: 'L3', creditHours: 3, students: ['b'] }
  ];
  const result = scheduleExams({ exams, startDate: START, seed: 3 });
  const at = Object.fromEntries(result.placements.map((p) => [p.id, p.offset]));
  assert.ok(at.H8 < at.M5 && at.M5 < at.L2 && at.M5 < at.L3);
  assert.equal(at.H8, 0, 'the hardest exam opens the period');
});

test('when five heavy exams cannot all get 3 days, only the heavy gap is shortened (to 2), never below', () => {
  const exams = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id, code: id, creditHours: 6, students: ['s'] }));
  const result = scheduleExams({ exams, startDate: START, seed: 9 });
  assert.equal(result.unplaced.length, 0);
  assert.ok(result.analysis.shortened.length >= 1);
  assert.ok(result.analysis.shortened.every((item) => item.gap === 2 && item.required === 3));
  assert.equal(result.analysis.violations.length, 0);
});

test('an exam that cannot fit at all is reported with a reason instead of breaking a rule', () => {
  const exams = Array.from({ length: 8 }, (_, i) => ({ id: `C${i}`, code: `C${i}`, creditHours: 4, students: ['s'] }));
  const result = scheduleExams({ exams, startDate: START, seed: 1 });
  assert.ok(result.unplaced.length >= 1);
  assert.match(result.unplaced[0].reason, /same day as, or the day next to/);
  assert.equal(result.analysis.violations.length, 0);
});

test('the same seed gives the same timetable', () => {
  // (A solvable input: on an impossible one the search stops on a time budget, so its result can depend on speed.)
  const exams = cohortExams(4, 0);
  const a = scheduleExams({ exams, startDate: START, seed: 42 });
  const b = scheduleExams({ exams, startDate: START, seed: 42 });
  assert.deepEqual(a.placements, b.placements);
});

test('move options mark same-day and back-to-back days as blocked and short heavy gaps as shortened', () => {
  const exams = [
    { id: 'H', code: 'H', creditHours: 6, students: ['s'] },
    { id: 'X', code: 'X', creditHours: 2, students: ['s'] }
  ];
  const period = examPeriod(START);
  const offsets = new Map([['H', 0], ['X', 5]]);
  const options = moveOptions({ exam: exams[1], exams, offsets, period });
  const level = (offset) => options[offset].level;
  assert.equal(level(0), 'blocked'); // same day as H
  assert.equal(level(1), 'blocked'); // back to back
  assert.equal(level(2), 'shortened'); // 2 days after a heavy exam
  assert.equal(level(3), 'ok');
  assert.equal(level(6), 'blocked'); // Friday
});

test('analyse finds shortened gaps and hard violations', () => {
  const exams = [
    { id: 'H', creditHours: 5, students: ['s'] },
    { id: 'L', creditHours: 2, students: ['s'] },
    { id: 'M', creditHours: 2, students: ['s'] }
  ];
  const out = analyse(exams, new Map([['H', 0], ['L', 2], ['M', 3]]));
  assert.equal(out.shortened.length, 1);
  assert.equal(out.violations.length, 1);
});

// ---------- rooms and seats ----------
const people = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, sortKey: `${prefix}${String(i).padStart(3, '0')}` }));

function checkSeating(exams, rooms, result) {
  const capacity = new Map(rooms.map((r) => [r.code, r.seats]));
  const seatTaken = new Set();
  const roomExam = new Map();
  for (const exam of exams) {
    const seated = result.byExam.get(exam.id);
    const ids = seated.seating.map((s) => s.student);
    assert.equal(new Set(ids).size, ids.length, `${exam.id}: a student has two seats`);
    assert.equal(ids.length + seated.unseated, exam.students.length);
    for (const s of seated.seating) {
      const key = `${exam.date}|${s.room}|${s.seat}`;
      assert.ok(!seatTaken.has(key), `seat used twice: ${key}`);
      seatTaken.add(key);
      assert.ok(s.seat >= 1 && s.seat <= capacity.get(s.room), `${key} is outside the room`);
      const dayRoom = `${exam.date}|${s.room}`;
      assert.ok(!roomExam.has(dayRoom) || roomExam.get(dayRoom) === exam.id, `${dayRoom} holds two exams`);
      roomExam.set(dayRoom, exam.id);
    }
    for (const r of seated.rooms) assert.ok(r.count <= r.capacity);
  }
}

test('seats: no seat is ever used twice, a room holds one exam a day, and full rooms overflow into others', () => {
  const rooms = [{ code: 'H1', seats: 100 }, { code: 'C3.101', seats: 25 }, { code: 'C3.102', seats: 25 }, { code: 'C2.105', seats: 20 }, { code: 'LAB1', seats: 5 }];
  const exams = [
    { id: 'big', code: 'BIG', date: '2027-02-06', students: people('a', 130) },
    { id: 'small', code: 'SMALL', date: '2027-02-06', students: people('b', 18) },
    { id: 'other', code: 'OTHER', date: '2027-02-08', students: people('c', 40) }
  ];
  const result = assignSeats(exams, rooms);
  checkSeating(exams, rooms, result);
  assert.deepEqual(result.problems, []);
  // 130 students: the 100-seat hall is full, the rest go on in other rooms.
  const big = result.byExam.get('big');
  assert.equal(big.rooms[0].room, 'H1');
  assert.equal(big.rooms[0].count, 100);
  assert.equal(big.rooms.reduce((n, r) => n + r.count, 0), 130);
  assert.ok(big.rooms.length >= 2);
  // A small exam gets one room of its own (the overflow took the 20-seat one); the lab (under 10 seats) is never used.
  assert.equal(result.byExam.get('small').rooms.length, 1);
  assert.equal(result.byExam.get('small').rooms[0].room, 'C3.102');
  assert.ok(![...result.byExam.values()].some((x) => x.rooms.some((r) => r.room === 'LAB1')));
  // Another day starts with every room free again.
  assert.equal(result.byExam.get('other').rooms[0].room, 'H1');
});

test('seats: when a day runs out of seats, the missing students are reported', () => {
  const rooms = [{ code: 'A', seats: 20 }, { code: 'B', seats: 10 }];
  const exams = [{ id: 'x', code: 'X', date: '2027-02-06', students: people('x', 25) }, { id: 'y', code: 'Y', date: '2027-02-06', students: people('y', 12) }];
  const result = assignSeats(exams, rooms);
  checkSeating(exams, rooms, result);
  // X fills both rooms; Y has no room left that day.
  assert.deepEqual(result.problems, [{ id: 'y', code: 'Y', date: '2027-02-06', unseated: 12 }]);
});

test('seats: random days and room sets never double-book a seat', () => {
  const random = randomFrom(7);
  for (let round = 0; round < 30; round++) {
    const rooms = Array.from({ length: 3 + Math.floor(random() * 6) }, (_, i) => ({ code: `R${i}`, seats: 10 + Math.floor(random() * 60) }));
    const exams = Array.from({ length: 2 + Math.floor(random() * 6) }, (_, i) => ({
      id: `e${i}`, code: `E${i}`, date: `2027-02-0${6 + Math.floor(random() * 3)}`, students: people(`s${i}-`, 1 + Math.floor(random() * 90))
    }));
    checkSeating(exams, rooms, assignSeats(exams, rooms));
  }
});

// Exam scheduling engine. Pure logic (no database), so every rule can be unit-tested.
// Dates are calendar days "YYYY-MM-DD"; a day's "offset" is its distance in days from the first day of the period.
//
// The university's rules:
//   1. Hardest exams first: exams are placed in order of credit hours, highest first. Exams with the same credit
//      hours are placed in a random order.
//   2. A student never has two exams on the same day.
//   3. The exam period is two weeks long. Fridays are the weekend, so no exams on Fridays.
//   4. After an exam of 4 or more credit hours a student gets at least 3 days before the next exam (recovery and
//      study time); after a lighter exam, at least 2 days.
//   5. Never back to back: two exams of the same student are never on consecutive days.
// Rules 2, 3 and 5 are never broken. When rule 4 cannot be met for a student (too many heavy exams to fit in two
// weeks), the gap after a heavy exam is shortened to 2 days for that student only, and the draft reports it.

import { addDays, dayOfDate } from './studyPlannerCore.js';

export const EXAM_RULES = Object.freeze({
  periodDays: 14,
  examDays: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
  heavyCreditHours: 4,     // an exam with at least this many credit hours is "heavy"
  heavyGapDays: 3,         // days from a heavy exam to the student's next exam
  normalGapDays: 2,        // days from a lighter exam to the student's next exam
  minGapDays: 2,           // never less than this: 0 = same day, 1 = back to back
  startTime: '09:00',
  heavyDurationMinutes: 180,
  normalDurationMinutes: 120,
  attempts: 80,            // random tie orders tried; the best result is kept
  timeBudgetMs: 1500       // stop trying more tie orders after this long
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (value) => DATE_RE.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const toMinutes = (time) => { const [h, m] = String(time).split(':').map(Number); return h * 60 + m; };

export const isHeavy = (creditHours, rules = EXAM_RULES) => Number(creditHours) >= rules.heavyCreditHours;
// Days a student needs after an exam before the next one.
export const gapAfter = (creditHours, rules = EXAM_RULES) => (isHeavy(creditHours, rules) ? rules.heavyGapDays : rules.normalGapDays);

export function examTimes(creditHours, rules = EXAM_RULES) {
  const start = toMinutes(rules.startTime);
  const length = isHeavy(creditHours, rules) ? rules.heavyDurationMinutes : rules.normalDurationMinutes;
  return { startTime: rules.startTime, endTime: toTime(start + length) };
}

// The two-week period: every calendar day, with whether exams can be held on it.
export function examPeriod(startDate, rules = EXAM_RULES) {
  if (!isDate(startDate)) throw Error('A valid start date (YYYY-MM-DD) is required.');
  return Array.from({ length: rules.periodDays }, (_, offset) => {
    const date = addDays(startDate, offset);
    const day = dayOfDate(date);
    return { offset, date, day, isExamDay: rules.examDays.includes(day) };
  });
}

// First exam day on or after a date (used for the default start: the day after teaching ends).
export function firstExamDayFrom(date, rules = EXAM_RULES) {
  let d = date;
  for (let i = 0; i < 7 && !rules.examDays.includes(dayOfDate(d)); i += 1) d = addDays(d, 1);
  return d;
}

// Small seeded random generator, so a result can be reproduced from its seed.
export function randomFrom(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Rule 1: credit hours, highest first; equal credit hours in random order.
export function hardestFirst(exams, random) {
  const byHours = new Map();
  for (const exam of exams) {
    const hours = Number(exam.creditHours) || 0;
    if (!byHours.has(hours)) byHours.set(hours, []);
    byHours.get(hours).push(exam);
  }
  return [...byHours.keys()].sort((a, b) => b - a).flatMap((hours) => {
    const group = [...byHours.get(hours)];
    for (let i = group.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    return group;
  });
}

// Checks one exam on one day against the exams its students already have.
//   strict:  the full recovery gaps (rule 4)
//   relaxed: only the hard minimum (no same day, no back to back)
// Returns null when the day works, otherwise what blocks it.
function blockersFor(exam, offset, placedByStudent, rules, strict) {
  const blocking = [];
  for (const student of exam.students) {
    for (const other of placedByStudent.get(student) || []) {
      if (other.id === exam.id) continue;
      const diff = offset - other.offset;
      const need = diff === 0 ? 1 : strict ? gapAfter(diff > 0 ? other.creditHours : exam.creditHours, rules) : rules.minGapDays;
      if (Math.abs(diff) < need) blocking.push({ student, other: other.id, diff });
    }
  }
  return blocking.length ? blocking : null;
}

function addPlacement(placedByStudent, exam, offset) {
  for (const student of exam.students) {
    if (!placedByStudent.has(student)) placedByStudent.set(student, []);
    placedByStudent.get(student).push({ id: exam.id, offset, creditHours: exam.creditHours });
  }
}

function removePlacement(placedByStudent, exam) {
  for (const student of exam.students) {
    const list = placedByStudent.get(student) || [];
    placedByStudent.set(student, list.filter((item) => item.id !== exam.id));
  }
}

// The smallest number of days between this exam and any other exam of its students (bigger = more rest).
function restAround(exam, offset, placedByStudent) {
  let total = 0;
  for (const student of exam.students) {
    let nearest = Infinity;
    for (const other of placedByStudent.get(student) || []) {
      if (other.id !== exam.id) nearest = Math.min(nearest, Math.abs(offset - other.offset));
    }
    if (nearest !== Infinity) total += Math.min(nearest, 7);
  }
  return total;
}

function describeBlock(exam, period, placedByStudent, rules, codeOf) {
  const students = new Set();
  const courses = new Set();
  for (const day of period) {
    if (!day.isExamDay) continue;
    for (const hit of blockersFor(exam, day.offset, placedByStudent, rules, false) || []) {
      students.add(hit.student);
      courses.add(codeOf(hit.other));
    }
  }
  const list = [...courses].slice(0, 4).join(', ');
  return `Every exam day in the two weeks is the same day as, or the day next to, another exam of ${students.size} of its ${exam.students.length} student${exam.students.length === 1 ? '' : 's'}${list ? ` (they also sit ${list}${courses.size > 4 ? ', …' : ''})` : ''}. Move one of those exams, or schedule this one outside the period.`;
}

// When no day is free for an exam, tries to make room: on each day, the (at most 2) exams that block it are moved
// to other days where they still meet the rules. Returns the freed day, or null (nothing is changed then).
// To keep the hardest exams first, a heavier blocking exam may only move EARLIER; one with the same credit hours
// (a tie, whose order is random anyway) may move anywhere. anyDirection lifts that limit: it is the last resort before
// leaving an exam out of the timetable.
function repair(exam, examDays, placedByStudent, offsetOf, byId, rules, strict, anyDirection = false) {
  for (const day of examDays) {
    const hits = blockersFor(exam, day.offset, placedByStudent, rules, strict) || [];
    const blocking = [...new Set(hits.map((hit) => hit.other))].map((id) => byId.get(id));
    if (!blocking.length || blocking.length > 2) continue;
    const moved = [];
    for (const other of blocking) { removePlacement(placedByStudent, other); }
    addPlacement(placedByStudent, exam, day.offset);
    let ok = true;
    for (const other of blocking) {
      const from = offsetOf.get(other.id);
      const allowed = (d) => d.offset !== from && (anyDirection || other.creditHours === exam.creditHours || d.offset < from);
      const target = examDays.find((d) => allowed(d) && !blockersFor(other, d.offset, placedByStudent, rules, true))
        || (!strict && examDays.find((d) => allowed(d) && !blockersFor(other, d.offset, placedByStudent, rules, false)));
      if (!target) { ok = false; break; }
      addPlacement(placedByStudent, other, target.offset);
      moved.push([other, target.offset]);
    }
    removePlacement(placedByStudent, exam);
    if (ok) {
      for (const [other, offset] of moved) offsetOf.set(other.id, offset);
      return day;
    }
    // Undo: put the blocking exams back where they were.
    for (const [other] of moved) removePlacement(placedByStudent, other);
    for (const other of blocking) addPlacement(placedByStudent, other, offsetOf.get(other.id));
  }
  return null;
}

// Last resort for exams that still have no day: put the exam on the day with the fewest exams in its way, send
// those exams back to the queue, and repeat (a recently left day is not taken back straight away). Only the hard
// rules are checked here. The state with the fewest exams left out is kept. Returns the ids still left out.
function ejectionChains(ids, examDays, placedByStudent, offsetOf, byId, rules, random, maxSteps = 500) {
  const queue = [...ids];
  const tabu = new Map();
  let best = { offsets: new Map(offsetOf), left: [...queue] };
  for (let step = 0; step < maxSteps && queue.length; step += 1) {
    const exam = byId.get(queue.shift());
    const options = examDays
      .filter((d) => (tabu.get(`${exam.id}@${d.offset}`) ?? -1) < step)
      .map((d) => ({ d, blocking: [...new Set((blockersFor(exam, d.offset, placedByStudent, rules, false) || []).map((hit) => hit.other))], r: random() }))
      .sort((a, b) => a.blocking.length - b.blocking.length || a.r - b.r);
    if (!options.length) { queue.push(exam.id); continue; }
    const { d, blocking } = options[0];
    for (const id of blocking) {
      const other = byId.get(id);
      tabu.set(`${id}@${offsetOf.get(id)}`, step + 12);
      removePlacement(placedByStudent, other);
      offsetOf.delete(id);
      queue.push(id);
    }
    offsetOf.set(exam.id, d.offset);
    addPlacement(placedByStudent, exam, d.offset);
    if (queue.length < best.left.length) best = { offsets: new Map(offsetOf), left: [...queue] };
  }
  // Restore the best state found.
  offsetOf.clear();
  placedByStudent.clear();
  for (const [id, offset] of best.offsets) {
    offsetOf.set(id, offset);
    addPlacement(placedByStudent, byId.get(id), offset);
  }
  return best.left;
}

// One full placement for one tie order.
function placeOnce(exams, period, rules, random, codeOf) {
  const order = hardestFirst(exams, random);
  const placedByStudent = new Map();
  const offsetOf = new Map();
  const unplaced = [];
  const examDays = period.filter((day) => day.isExamDay);

  const byId = new Map(exams.map((exam) => [exam.id, exam]));
  for (const exam of order) {
    // Earliest day that keeps the full recovery gaps; if there is none, earliest day that keeps the hard minimum.
    // Order of preference: a free day with full gaps; make room with full gaps; a free day with the hard minimum;
    // make room with the hard minimum.
    let day = examDays.find((d) => !blockersFor(exam, d.offset, placedByStudent, rules, true));
    if (!day) day = repair(exam, examDays, placedByStudent, offsetOf, byId, rules, true);
    if (!day) day = examDays.find((d) => !blockersFor(exam, d.offset, placedByStudent, rules, false));
    if (!day) day = repair(exam, examDays, placedByStudent, offsetOf, byId, rules, false);
    if (!day) day = repair(exam, examDays, placedByStudent, offsetOf, byId, rules, false, true);
    if (!day) {
      unplaced.push({ id: exam.id, reason: describeBlock(exam, period, placedByStudent, rules, codeOf) });
      continue;
    }
    offsetOf.set(exam.id, day.offset);
    addPlacement(placedByStudent, exam, day.offset);
  }

  if (unplaced.length) {
    const left = ejectionChains(unplaced.map((item) => item.id), examDays, placedByStudent, offsetOf, byId, rules, random);
    const reasons = new Map(unplaced.map((item) => [item.id, item.reason]));
    unplaced.length = 0;
    for (const id of left) unplaced.push({ id, reason: reasons.get(id) || describeBlock(byId.get(id), period, placedByStudent, rules, codeOf) });
  }

  // Balance: lighter exams may move LATER (never earlier, so heavier exams keep coming first) when that gives their
  // students more rest, while every gap stays at least what it was required to be.
  for (let round = 0; round < 2; round += 1) {
    for (const exam of [...order].reverse()) {
      if (!offsetOf.has(exam.id)) continue;
      const current = offsetOf.get(exam.id);
      const strictNow = !blockersFor(exam, current, placedByStudent, rules, true);
      let best = current;
      let bestRest = restAround(exam, current, placedByStudent);
      for (const d of examDays) {
        if (d.offset <= current) continue;
        if (blockersFor(exam, d.offset, placedByStudent, rules, strictNow)) continue;
        const rest = restAround(exam, d.offset, placedByStudent);
        if (rest > bestRest) { best = d.offset; bestRest = rest; }
      }
      if (best !== current) {
        removePlacement(placedByStudent, exam);
        offsetOf.set(exam.id, best);
        addPlacement(placedByStudent, exam, best);
      }
    }
  }
  return { offsetOf, unplaced };
}

// Looks at a finished timetable: rest gaps per student, and every place where rule 4 had to be shortened.
export function analyse(exams, offsetOf, rules = EXAM_RULES) {
  const byId = new Map(exams.map((exam) => [exam.id, exam]));
  const perStudent = new Map();
  for (const exam of exams) {
    if (!offsetOf.has(exam.id)) continue;
    for (const student of exam.students) {
      if (!perStudent.has(student)) perStudent.set(student, []);
      perStudent.get(student).push({ id: exam.id, offset: offsetOf.get(exam.id) });
    }
  }
  const shortened = [];
  const violations = [];
  const gaps = [];
  const students = [];
  for (const [student, list] of perStudent) {
    list.sort((a, b) => a.offset - b.offset);
    let minGap = null;
    for (let i = 1; i < list.length; i += 1) {
      const prev = byId.get(list[i - 1].id);
      const gap = list[i].offset - list[i - 1].offset;
      gaps.push(gap);
      minGap = minGap === null ? gap : Math.min(minGap, gap);
      if (gap < rules.minGapDays) violations.push({ student, from: prev.id, to: list[i].id, gap });
      else if (gap < gapAfter(prev.creditHours, rules)) shortened.push({ student, from: prev.id, to: list[i].id, gap, required: gapAfter(prev.creditHours, rules) });
    }
    students.push({ student, exams: list.map((item) => item.id), minGap });
  }
  return { students, shortened, violations, gaps };
}

// Score of one attempt: fewer unplaced exams, then fewer shortened gaps, then more rest overall.
const scoreOf = (result) => [result.unplaced.length, result.analysis.shortened.length, -result.analysis.gaps.reduce((s, g) => s + Math.min(g, 7), 0)];
const better = (a, b) => { for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

// exams: [{ id, code, creditHours, students: [studentId] }]
export function scheduleExams({ exams, startDate, seed = Date.now(), rules = EXAM_RULES }) {
  const period = examPeriod(startDate, rules);
  const clean = exams.map((exam) => ({ ...exam, id: String(exam.id), creditHours: Number(exam.creditHours) || 0, students: [...new Set((exam.students || []).map(String))] }));
  const codeOf = (id) => clean.find((exam) => exam.id === id)?.code || id;
  let best = null;
  const started = Date.now();
  for (let attempt = 0; attempt < Math.max(1, rules.attempts); attempt += 1) {
    const random = randomFrom(Number(seed) + attempt * 7919);
    const placed = placeOnce(clean, period, rules, random, codeOf);
    const result = { ...placed, analysis: analyse(clean, placed.offsetOf, rules), attempt };
    result.score = scoreOf(result);
    if (!best || better(result.score, best.score)) best = result;
    if (!best.unplaced.length && !best.analysis.shortened.length && attempt >= 10) break;
    if (Date.now() - started > rules.timeBudgetMs) break;
  }

  const placements = clean
    .filter((exam) => best.offsetOf.has(exam.id))
    .map((exam) => {
      const day = period[best.offsetOf.get(exam.id)];
      return { id: exam.id, date: day.date, day: day.day, offset: day.offset, heavy: isHeavy(exam.creditHours, rules), ...examTimes(exam.creditHours, rules) };
    })
    .sort((a, b) => a.offset - b.offset);

  return { seed: Number(seed), period, placements, unplaced: best.unplaced, analysis: best.analysis, attempts: best.attempt + 1 };
}

// Every day of the period for one exam, as the coordinator moves it by hand:
//   ok        all rules hold
//   shortened only the recovery gap after a heavy exam is shorter than 3 days
//   blocked   same day or back to back for a student, or not an exam day
export function moveOptions({ exam, exams, offsets, period, rules = EXAM_RULES }) {
  const placedByStudent = new Map();
  for (const other of exams) {
    if (other.id === exam.id || !offsets.has(other.id)) continue;
    addPlacement(placedByStudent, other, offsets.get(other.id));
  }
  const codeOf = (id) => exams.find((item) => item.id === id)?.code || id;
  return period.map((day) => {
    if (!day.isExamDay) return { ...day, level: 'blocked', reason: `${day.day} is not an exam day.` };
    const hard = blockersFor(exam, day.offset, placedByStudent, rules, false);
    if (hard) {
      const count = new Set(hard.map((hit) => hit.student)).size;
      const courses = [...new Set(hard.map((hit) => codeOf(hit.other)))].slice(0, 3).join(', ');
      return { ...day, level: 'blocked', reason: `${count} student${count === 1 ? '' : 's'} would have ${courses} on the same or the next day.` };
    }
    const soft = blockersFor(exam, day.offset, placedByStudent, rules, true);
    if (soft) {
      const count = new Set(soft.map((hit) => hit.student)).size;
      return { ...day, level: 'shortened', reason: `${count} student${count === 1 ? '' : 's'} would get only 2 days after a heavy exam.` };
    }
    return { ...day, level: 'ok', reason: 'All rules are met.' };
  });
}

// ---------- rooms and seats ----------
// Every exam starts at the same time, so on one day a room holds one exam only. Inside a room each seat number goes to
// exactly one student. An exam that does not fit into one room fills the largest free rooms and goes on in the next.
//   exams: [{ id, code, date, students: [{ id, sortKey }] }]   rooms: [{ code, seats }]
// Returns { byExam: Map(id -> { rooms: [{ room, capacity, count }], seating: [{ student, room, seat }], unseated }),
//           problems: [{ id, code, date, unseated }] }
export const MIN_EXAM_ROOM_SEATS = 10;

export function assignSeats(exams, rooms) {
  const usable = rooms
    .filter((room) => Number(room.seats) >= MIN_EXAM_ROOM_SEATS)
    .map((room) => ({ code: room.code, seats: Number(room.seats) }))
    .sort((a, b) => b.seats - a.seats || a.code.localeCompare(b.code));
  const byDate = new Map();
  for (const exam of exams) {
    if (!byDate.has(exam.date)) byDate.set(exam.date, []);
    byDate.get(exam.date).push(exam);
  }
  const byExam = new Map();
  const problems = [];
  for (const [date, dayExams] of [...byDate].sort((a, b) => a[0].localeCompare(b[0]))) {
    let free = [...usable];
    // Biggest exams pick first, so they get the big halls.
    const ordered = [...dayExams].sort((a, b) => b.students.length - a.students.length || String(a.code).localeCompare(String(b.code)));
    for (const exam of ordered) {
      const students = [...exam.students].sort((a, b) => String(a.sortKey).localeCompare(String(b.sortKey)) || String(a.id).localeCompare(String(b.id)));
      const chosen = [];
      let remaining = students.length;
      while (remaining > 0 && free.length) {
        // The smallest free room that holds everyone left; otherwise the largest one, and carry on in the next.
        const fit = [...free].reverse().find((room) => room.seats >= remaining);
        const room = fit || free[0];
        chosen.push(room);
        free = free.filter((r) => r !== room);
        remaining -= room.seats;
      }
      const seating = [];
      const used = [];
      let next = 0;
      for (const room of chosen) {
        const take = students.slice(next, next + room.seats);
        take.forEach((student, i) => seating.push({ student: student.id, room: room.code, seat: i + 1 }));
        used.push({ room: room.code, capacity: room.seats, count: take.length });
        next += take.length;
      }
      const unseated = students.length - seating.length;
      byExam.set(exam.id, { rooms: used, seating, unseated });
      if (unseated) problems.push({ id: exam.id, code: exam.code, date, unseated });
    }
  }
  return { byExam, problems };
}

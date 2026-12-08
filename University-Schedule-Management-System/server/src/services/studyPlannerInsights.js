import { StudySession } from '../models/StudySession.js';
import { loadContext } from './studyPlannerService.js';
import { presentTerm } from './clubHelpers.js';
import { addDays, dateLabel, dayOfDate, toMinutes, weekStartOf, SHORT_DAY } from './studyPlannerCore.js';
import config from '../config/studyPlanner.js';

// What the Study Planner gives the university, from the study sessions of the current term:
// how much otherwise-empty room time students used, how many students it reached, when and where demand peaks.

const BOOKED = ['pending', 'confirmed', 'completed'];        // a room was held or used
const USED = ['confirmed', 'completed'];                    // the session went ahead (or will)
const hoursOf = (s) => Math.max(0, toMinutes(s.endTime) - toMinutes(s.startTime)) / 60;
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const committed = (s) => s.participants.filter((p) => ['organizer', 'accepted'].includes(p.status));

function summarise(list) {
  const booked = list.filter((s) => BOOKED.includes(s.status));
  const used = list.filter((s) => USED.includes(s.status));
  const students = new Set(booked.flatMap((s) => committed(s).map((p) => String(p.user))));
  const groups = booked.filter((s) => committed(s).length > 1);
  return {
    bookings: booked.length,
    students: students.size,
    roomHours: round1(used.reduce((t, s) => t + hoursOf(s), 0)),
    studentHours: round1(used.reduce((t, s) => t + hoursOf(s) * committed(s).length, 0)),
    groupShare: pct(groups.length, booked.length),
    avgGroupSize: booked.length ? round1(booked.reduce((t, s) => t + committed(s).length, 0) / booked.length) : 0
  };
}

const delta = (now, before) => (before ? Math.round(((now - before) / before) * 100) : (now ? 100 : 0));

export async function insights({ period = 'week' } = {}) {
  const ctx = await loadContext();
  const all = await StudySession.find({ term: ctx.term._id }).select('-lockKeys').lean();
  const today = ctx.now.date;

  // Range of session dates this view covers, and the range it is compared with.
  let from; let to; let prevFrom; let prevTo; let label;
  if (period === 'term') {
    const dates = all.map((s) => s.date).sort();
    from = dates[0] || today; to = dates[dates.length - 1] || today; label = 'This term';
  } else {
    from = weekStartOf(today); to = addDays(from, 6); prevFrom = addDays(from, -7); prevTo = addDays(from, -1); label = 'This week';
  }
  const inRange = all.filter((s) => s.date >= from && s.date <= to);
  const prev = prevFrom ? all.filter((s) => s.date >= prevFrom && s.date <= prevTo) : [];
  const kpis = summarise(inRange);
  const before = summarise(prev);

  // Daily bookings: the 14 days ending on the last day of the range (or today for the term view).
  const end = period === 'term' ? (to > today ? to : today) : to;
  const trend = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(end, i - 13);
    const day = all.filter((s) => s.date === date && BOOKED.includes(s.status));
    return { date, label: dateLabel(date), day: SHORT_DAY[dayOfDate(date)], bookings: day.length, hours: round1(day.reduce((t, s) => t + hoursOf(s), 0)), isToday: date === today, isFriday: dayOfDate(date) === 'Friday' };
  });

  // Peak times: campus day × grid slot.
  const booked = inRange.filter((s) => BOOKED.includes(s.status));
  const heat = config.campusDays.map((day) => ({
    day,
    short: SHORT_DAY[day],
    cells: ctx.slots.map((slot) => {
      const here = booked.filter((s) => s.day === day && s.startTime === slot.start);
      return { slot: slot.label, start: slot.start, bookings: here.length, students: here.reduce((t, s) => t + committed(s).length, 0) };
    })
  }));
  const maxHeat = Math.max(0, ...heat.flatMap((d) => d.cells.map((c) => c.bookings)));
  let peak = null;
  for (const d of heat) for (const c of d.cells) if (c.bookings && (!peak || c.bookings > peak.bookings)) peak = { day: d.day, slot: c.slot, bookings: c.bookings };

  // Rooms: most used, and how many of the bookable rooms students used at all.
  const roomMap = new Map();
  for (const s of booked) {
    const r = roomMap.get(s.room) || { room: s.room, bookings: 0, hours: 0, students: 0 };
    r.bookings += 1; r.hours += hoursOf(s); r.students += committed(s).length;
    roomMap.set(s.room, r);
  }
  const roomInfo = new Map(ctx.rooms.map((r) => [r.code, r]));
  const rooms = [...roomMap.values()].sort((a, b) => b.bookings - a.bookings || b.hours - a.hours).slice(0, 6)
    .map((r) => ({ ...r, hours: round1(r.hours), type: roomInfo.get(r.room)?.typeLabel || 'Room', seats: roomInfo.get(r.room)?.seats || 0, building: roomInfo.get(r.room)?.building || '' }));

  // Courses students study together for most.
  const courseMap = new Map();
  for (const s of booked.filter((x) => x.courseCode)) {
    const c = courseMap.get(s.courseCode) || { code: s.courseCode, name: s.courseName, bookings: 0, students: new Set() };
    c.bookings += 1; committed(s).forEach((p) => c.students.add(String(p.user)));
    courseMap.set(s.courseCode, c);
  }
  const courses = [...courseMap.values()].sort((a, b) => b.bookings - a.bookings).slice(0, 5)
    .map((c) => ({ code: c.code, name: c.name, bookings: c.bookings, students: c.students.size }));

  // How sessions ended up, and how many clashes the planner caught and recovered on its own.
  const statuses = ['confirmed', 'completed', 'pending', 'invalidated', 'cancelled', 'expired']
    .map((status) => ({ status, count: inRange.filter((s) => s.status === status).length }));
  const invalidated = inRange.filter((s) => s.status === 'invalidated');
  const recovered = invalidated.filter((s) => s.rebookedTo).length;

  // Plain-language takeaways for the administrator.
  const notes = [];
  if (peak) notes.push({ kind: 'peak', text: `${peak.day} ${peak.slot} is the busiest study time (${peak.bookings} booking${peak.bookings > 1 ? 's' : ''}). Keeping rooms free then serves the most students.` });
  if (rooms[0]) notes.push({ kind: 'room', text: `${rooms[0].room} is the most requested room, with ${rooms[0].hours} hours booked.` });
  const unused = ctx.rooms.length - roomMap.size;
  if (ctx.rooms.length) notes.push({ kind: 'space', text: `${roomMap.size} of ${ctx.rooms.length} bookable rooms were used for study${unused > 0 ? `; ${unused} still sit empty between classes` : ''}.` });
  if (invalidated.length) notes.push({ kind: 'recover', text: `${invalidated.length} session${invalidated.length > 1 ? 's' : ''} clashed with a timetable change and ${recovered} ${recovered === 1 ? 'was' : 'were'} rebooked in one click, with no staff involved.` });

  return {
    term: presentTerm(ctx.term),
    period, label, from, to, fromLabel: dateLabel(from), toLabel: dateLabel(to),
    kpis,
    deltas: prevFrom ? {
      bookings: delta(kpis.bookings, before.bookings),
      students: delta(kpis.students, before.students),
      roomHours: delta(kpis.roomHours, before.roomHours),
      groupShare: kpis.groupShare - before.groupShare
    } : null,
    trend,
    heat, maxHeat, peak,
    rooms, roomsUsed: roomMap.size, roomsTotal: ctx.rooms.length,
    courses,
    statuses, recovered, invalidated: invalidated.length,
    notes
  };
}

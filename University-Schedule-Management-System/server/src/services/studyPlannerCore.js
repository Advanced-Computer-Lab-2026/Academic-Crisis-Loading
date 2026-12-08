// Pure Study Planner logic (no database), so it can be unit-tested.
// Times are "HH:MM" strings; dates are Cairo calendar days "YYYY-MM-DD".

export const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SHORT_DAY = { Saturday: 'Sat', Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const toMinutes = (time) => {
  const [h, m] = String(time || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
};
export const fromMinutes = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && aEnd > bStart;

// ---------- dates ----------

export const dayOfDate = (date) => WEEK_DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export function dateLabel(date) {
  const d = new Date(`${date}T12:00:00Z`);
  return `${SHORT_DAY[dayOfDate(date)]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// The Saturday that starts the week (Saturday to Friday) a date is in, used for the weekly cap.
export function weekStartOf(date) {
  const back = (new Date(`${date}T12:00:00Z`).getUTCDay() + 1) % 7; // Saturday -> 0, Sunday -> 1 ... Friday -> 6
  return addDays(date, -back);
}

// Current Cairo date and time of day.
const cairoParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export function cairoNow(now = new Date()) {
  const p = Object.fromEntries(cairoParts.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// Dates shown in the grid: from today on, `count` campus days, never past the last bookable date.
export function planDates({ today, count, lastDate, firstDate = today, campusDays }) {
  const dates = [];
  let date = firstDate > today ? firstDate : today;
  for (let i = 0; dates.length < count && i < 31; i += 1, date = addDays(date, 1)) {
    if (lastDate && date > lastDate) break;
    if (campusDays.includes(dayOfDate(date))) dates.push(date);
  }
  return dates;
}

// ---------- slots ----------

// The grid's slots: the start/end pairs that published lectures and tutorials use the most,
// without overlaps. Falls back to the configured slots when there are none.
// Only slots inside campus hours and of a normal length count, so odd data (e.g. a slot at 01:45) never
// becomes a column of the grid.
export function deriveSlots(offeringSlots = [], fallback = [], types = ['lecture', 'tutorial'], { dayStart = '08:00', dayEnd = '20:00', minLength = 45, maxLength = 180 } = {}) {
  const counts = new Map();
  const open = toMinutes(dayStart);
  const close = toMinutes(dayEnd);
  for (const s of offeringSlots) {
    if (types.length && !types.includes(s.type)) continue;
    const start = toMinutes(s.startTime);
    const end = toMinutes(s.endTime);
    if (!(end > start) || start < open || end > close) continue;
    if (end - start < minLength || end - start > maxLength) continue;
    const key = `${start}-${end}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const picked = [];
  for (const [key] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const [start, end] = key.split('-').map(Number);
    if (picked.some((p) => overlaps(start, end, p.start, p.end))) continue;
    picked.push({ start, end });
  }
  const slots = picked.length ? picked : fallback.map((s) => ({ start: toMinutes(s.start), end: toMinutes(s.end) }));
  return slots
    .sort((a, b) => a.start - b.start)
    .map((s) => ({ start: fromMinutes(s.start), end: fromMinutes(s.end), label: `${fromMinutes(s.start)}–${fromMinutes(s.end)}` }));
}

// ---------- people ----------

// Busy blocks of one person on one date: weekly classes and club meetings on that weekday,
// plus their study sessions on that date. Each block: { start, end, label, kind }.
export function personBlocksOn(person, date) {
  const day = dayOfDate(date);
  const weekly = (person.weekly || []).filter((b) => b.day === day);
  const dated = (person.sessions || []).filter((s) => s.date === date);
  return [...weekly, ...dated].map((b) => ({
    start: toMinutes(b.startTime), end: toMinutes(b.endTime), label: b.label || '', kind: b.kind || 'class'
  }));
}

export const clashesOf = (blocks, start, end) => blocks.filter((b) => overlaps(start, end, b.start, b.end));

// Builds the "when you're all free" grid.
//   people: [{ id, name, isYou, weekly: [{ day, startTime, endTime, label, kind }], sessions: [{ date, startTime, endTime }] }]
// A cell is free when nobody has a block overlapping it. A free cell is "best" when every person has a class that
// day (everyone is on campus anyway) and it sits right after or before someone's class.
export function buildGrid({ people, dates, slots, today, nowMinutes }) {
  const days = dates.map((date) => {
    const perPerson = people.map((p) => ({ p, blocks: personBlocksOn(p, date) }));
    const everyoneOnCampus = perPerson.every(({ blocks }) => blocks.some((b) => b.kind === 'class'));
    const cells = slots.map((slot, slotIndex) => {
      const start = toMinutes(slot.start);
      const end = toMinutes(slot.end);
      if (date === today && end <= nowMinutes) return { slotIndex, state: 'past' };
      // Who is busy and why: "class" (weekly schedule), "club" (club meeting) or "study" (a booked study session).
      const busy = perPerson
        .map(({ p, blocks }) => ({ p, kinds: [...new Set(clashesOf(blocks, start, end).map((b) => b.kind || 'class'))] }))
        .filter((x) => x.kinds.length);
      if (busy.length) {
        const kinds = [...new Set(busy.flatMap((x) => x.kinds))];
        return {
          slotIndex,
          state: 'busy',
          busyCount: busy.length,
          busyNames: busy.map(({ p }) => (p.isYou ? 'You' : firstName(p.name))),
          busyKinds: kinds,
          busyKind: kinds.includes('class') ? 'class' : kinds.includes('club') ? 'club' : 'study',
          busyPeople: busy.map(({ p, kinds: k }) => ({ name: p.isYou ? 'You' : firstName(p.name), kinds: k }))
        };
      }
      const nextToClass = perPerson.some(({ blocks }) => blocks.some((b) => b.kind === 'class' && (Math.abs(b.end - start) <= 30 || Math.abs(end - b.start) <= 30)));
      // "Best": everyone is on campus that day anyway, and the slot sits right before or after a class.
      return { slotIndex, state: 'free', best: everyoneOnCampus && nextToClass, score: (everyoneOnCampus ? 2 : 0) + (nextToClass ? 1 : 0) };
    });
    return { date, day: dayOfDate(date), label: dateLabel(date), everyoneOnCampus, cells };
  });
  return days;
}

export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'Classmate';

// When the person is free from `minutes` on (today): { freeNow, until } where until is the start of the next
// block (or null for the rest of the day), or, when busy now, the end of the current block.
export function freeWindow(blocks, minutes) {
  const current = blocks.filter((b) => b.start <= minutes && b.end > minutes);
  if (current.length) return { freeNow: false, until: fromMinutes(Math.max(...current.map((b) => b.end))) };
  const next = blocks.filter((b) => b.start > minutes).sort((a, b) => a.start - b.start)[0];
  return { freeNow: true, until: next ? fromMinutes(next.start) : null };
}

// ---------- rooms ----------

export const buildingOf = (room) => String(room || '').toUpperCase().split(/[.\s-]/)[0];

const TYPE_LABEL = { lecture: 'Lecture hall', tutorial: 'Tutorial room', lab: 'Lab' };

// Rooms from the term's offering slots: { code, building, type, typeLabel, seats, weekly: [{ day, start, end }] }.
// seats is the largest capacity any slot in that room uses.
export function roomsFromOfferings(offeringSlots = [], { types = ['lecture', 'tutorial'], excluded = [] } = {}) {
  const rooms = new Map();
  const typeCounts = new Map();
  const skip = new Set(excluded.map((r) => String(r).toUpperCase()));
  for (const s of offeringSlots) {
    const code = String(s.room || '').trim().toUpperCase();
    if (!code || skip.has(code)) continue;
    if (!rooms.has(code)) rooms.set(code, { code, building: buildingOf(code), seats: 0, weekly: [] });
    const room = rooms.get(code);
    room.seats = Math.max(room.seats, Number(s.maxCapacity) || 0);
    room.weekly.push({ day: s.day, start: toMinutes(s.startTime), end: toMinutes(s.endTime), label: s.label || 'Class', kind: 'class' });
    const tc = typeCounts.get(code) || {};
    tc[s.type] = (tc[s.type] || 0) + 1;
    typeCounts.set(code, tc);
  }
  const result = [];
  for (const room of rooms.values()) {
    const tc = typeCounts.get(room.code);
    const type = Object.entries(tc).sort((a, b) => b[1] - a[1])[0][0];
    if (types.length && !types.includes(type)) continue;
    result.push({ ...room, type, typeLabel: TYPE_LABEL[type] || 'Room' });
  }
  return result.sort((a, b) => a.code.localeCompare(b.code));
}

// Busy blocks of a room on a date: its weekly classes, club meetings held there, and booked study sessions.
//   extraWeekly: [{ room, day, startTime, endTime, label, kind }]   sessions: [{ room, date, startTime, endTime, id }]
export function roomBlocksOn(room, date, { extraWeekly = [], sessions = [], ignoreSessionId = null } = {}) {
  const day = dayOfDate(date);
  return [
    ...room.weekly.filter((b) => b.day === day),
    ...extraWeekly.filter((b) => b.room === room.code && b.day === day)
      .map((b) => ({ start: toMinutes(b.startTime), end: toMinutes(b.endTime), label: b.label || 'Club meeting', kind: b.kind || 'club' })),
    ...sessions.filter((s) => s.room === room.code && s.date === date && String(s.id) !== String(ignoreSessionId))
      .map((s) => ({ start: toMinutes(s.startTime), end: toMinutes(s.endTime), label: 'Study session', kind: 'study' }))
  ].sort((a, b) => a.start - b.start);
}

// The rooms free for [start, end) with at least `size` seats, best first.
// Rooms in a building where one of the people has a class right before or after come first, then smaller rooms
// that still fit (so a pair does not take a 250-seat hall).
//   nearBuildings: Map building -> note ("Same building as your 10:15 class")
export function freeRoomsFor({ rooms, date, start, end, size, extraWeekly, sessions, nearBuildings = new Map(), ignoreSessionId = null, dayEnd = 20 * 60 }) {
  const s = toMinutes(start);
  const e = toMinutes(end);
  const list = [];
  for (const room of rooms) {
    if (room.seats && room.seats < size) continue;
    const blocks = roomBlocksOn(room, date, { extraWeekly, sessions, ignoreSessionId });
    if (clashesOf(blocks, s, e).length) continue;
    const next = blocks.filter((b) => b.start >= e).sort((a, b) => a.start - b.start)[0];
    const near = nearBuildings.get(room.building) || '';
    list.push({
      code: room.code,
      building: room.building,
      type: room.type,
      typeLabel: room.typeLabel,
      seats: room.seats,
      freeUntil: next ? fromMinutes(next.start) : null,
      note: near,
      near: Boolean(near),
      dayBlocks: blocks.map((b) => ({ start: fromMinutes(b.start), end: fromMinutes(Math.min(b.end, dayEnd)), kind: b.kind }))
    });
  }
  return list.sort((a, b) => (Number(b.near) - Number(a.near)) || ((a.seats || 999) - (b.seats || 999)) || a.code.localeCompare(b.code));
}

// Buildings where someone has a class that ends right before, or starts right after, the slot.
export function nearBuildingsFor(people, date, start, end) {
  const s = toMinutes(start);
  const e = toMinutes(end);
  const day = dayOfDate(date);
  const notes = new Map();
  for (const p of people) {
    for (const b of (p.weekly || []).filter((x) => x.day === day && x.kind === 'class' && x.room)) {
      const bs = toMinutes(b.startTime);
      const be = toMinutes(b.endTime);
      const building = buildingOf(b.room);
      const who = p.isYou ? 'your' : `${firstName(p.name)}'s`;
      if (be <= s && s - be <= 45 && !notes.has(building)) notes.set(building, `Same building as ${who} ${b.startTime} class`);
      else if (bs >= e && bs - e <= 45 && !notes.has(building)) notes.set(building, `Same building as ${who} ${b.startTime} class`);
    }
  }
  return notes;
}

// ---------- booking keys ----------

// The keys a session holds while it is active (see StudySession.lockKeys).
export function lockKeysFor({ room, date, startTime, userIds }) {
  return [`room:${String(room).toUpperCase()}:${date}:${startTime}`, ...userIds.map((id) => `user:${id}:${date}:${startTime}`)];
}

// The first free date/slot (from `from` on) where all people and some room are free.
export function findSuggestion({ people, dates, slots, rooms, size, extraWeekly, sessions, today, nowMinutes, ignoreSessionId }) {
  const grid = buildGrid({ people, dates, slots, today, nowMinutes });
  const cells = [];
  for (const d of grid) for (const c of d.cells) if (c.state === 'free') cells.push({ d, c });
  cells.sort((a, b) => (a.d.date.localeCompare(b.d.date)) || (b.c.score - a.c.score) || (a.c.slotIndex - b.c.slotIndex));
  for (const { d, c } of cells) {
    const slot = slots[c.slotIndex];
    const near = nearBuildingsFor(people, d.date, slot.start, slot.end);
    const free = freeRoomsFor({ rooms, date: d.date, start: slot.start, end: slot.end, size, extraWeekly, sessions, nearBuildings: near, ignoreSessionId });
    if (free.length) return { date: d.date, day: d.day, startTime: slot.start, endTime: slot.end, room: free[0].code };
  }
  return null;
}

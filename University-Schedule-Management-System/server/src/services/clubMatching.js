// Pure helpers (no database) that decide how a club session fits a student weekly schedule.

export const toMinutes = (time) => {
  const [h, m] = String(time).split(":").map(Number);
  return h * 60 + m;
};

// Turns the weekly schedule ({ week: [{ day, sessions: [...] }] }) into a Map: day -> busy blocks.
export function busyBlocksFromWeek(week = [], extraBlocks = []) {
  const busy = new Map();
  const add = (day, startTime, endTime, label) => {
    if (!day || !startTime || !endTime) return;
    if (!busy.has(day)) busy.set(day, []);
    busy.get(day).push({ start: toMinutes(startTime), end: toMinutes(endTime), label });
  };
  for (const d of week) {
    for (const s of d.sessions || []) {
      add(d.day, s.startTime, s.endTime, [s.courseCode, s.type].filter(Boolean).join(" ") || "a class");
    }
  }
  for (const b of extraBlocks) add(b.day, b.startTime, b.endTime, b.label);
  return busy;
}

// fit: "conflict" | "day-off" | "after-hours" | "before-classes" | "free-slot"
export function classifySession(session, busyByDay) {
  const busy = busyByDay.get(session.day) || [];
  const start = toMinutes(session.startTime);
  const end = toMinutes(session.endTime);

  const clashes = busy.filter((b) => start < b.end && end > b.start);
  if (clashes.length) return { fit: "conflict", conflictWith: [...new Set(clashes.map((b) => b.label))] };
  if (!busy.length) return { fit: "day-off", conflictWith: [] };

  const lastEnd = Math.max(...busy.map((b) => b.end));
  const firstStart = Math.min(...busy.map((b) => b.start));
  if (start >= lastEnd) return { fit: "after-hours", conflictWith: [] };
  if (end <= firstStart) return { fit: "before-classes", conflictWith: [] };
  return { fit: "free-slot", conflictWith: [] };
}

// Classifies every session of a club. match: "fits" | "conflict" | "unknown".
export function matchClub(sessions = [], busyByDay) {
  if (!busyByDay) {
    return { match: "unknown", sessions: sessions.map((s) => ({ ...s, fit: "unknown", conflictWith: [] })) };
  }
  const result = sessions.map((s) => ({ ...s, ...classifySession(s, busyByDay) }));
  const match = result.some((s) => s.fit === "conflict") ? "conflict" : "fits";
  return { match, sessions: result };
}

export function canRequestTrackHead(match, hasActiveRequest) {
  return match === "fits" && !hasActiveRequest;
}

// Checks one club own sessions: start before end, and no two sessions overlap on the same day.
export function validateSessions(sessions = []) {
  for (const s of sessions) {
    if (toMinutes(s.startTime) >= toMinutes(s.endTime)) {
      return `${s.day}: the session must end after it starts`;
    }
  }
  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i];
      const b = sessions[j];
      if (a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(a.endTime) > toMinutes(b.startTime)) {
        return `Two sessions overlap on ${a.day}`;
      }
    }
  }
  return null;
}

const WEEK_DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
const byStart = (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime);

// The student week with one club track added, so the student can see it before applying.
//   week            the student weekly classes: [{ day, sessions: [{ startTime, endTime, courseCode, type, location }] }]
//   trackSessions   the sessions of the track: [{ day, startTime, endTime, location }]
//   otherClubBlocks sessions of the clubs the student already joined: [{ day, startTime, endTime, location, label }]
// A "day off" is a day (Saturday to Thursday) with no class and no session of a joined club.
export function previewWeek(week = [], trackSessions = [], otherClubBlocks = []) {
  const classesByDay = new Map(week.map((d) => [d.day, d.sessions || []]));
  const busy = busyBlocksFromWeek(week, otherClubBlocks);

  const days = [...WEEK_DAYS, "Friday"].map((day) => {
    const items = [
      ...(classesByDay.get(day) || []).map((s) => ({
        kind: "class",
        title: [s.courseCode, s.type].filter(Boolean).join(" ") || "Class",
        courseCode: s.courseCode || "",
        courseName: s.courseName || "",
        type: s.type || "",
        groupNumber: s.groupNumber || "",
        startTime: s.startTime, endTime: s.endTime, location: s.location || "", fit: "ok", conflictWith: []
      })),
      ...otherClubBlocks.filter((b) => b.day === day).map((b) => ({
        kind: "my-club", title: b.label || "Your club",
        courseCode: b.label || "Your club", type: "club",
        startTime: b.startTime, endTime: b.endTime, location: b.location || "", fit: "ok", conflictWith: []
      })),
      ...trackSessions.filter((s) => s.day === day).map((s) => {
        const { fit, conflictWith } = classifySession(s, busy);
        return {
          kind: "new-club", title: "This club", courseCode: "This club", courseName: "Club session", type: "club",
          startTime: s.startTime, endTime: s.endTime, location: s.location || "", fit, conflictWith
        };
      })
    ].sort(byStart);
    return { day, sessions: items };
  });

  const hadSomething = (day) => (classesByDay.get(day) || []).length > 0 || otherClubBlocks.some((b) => b.day === day);
  const daysOffBefore = WEEK_DAYS.filter((day) => !hadSomething(day));
  const newDaysUsed = daysOffBefore.filter((day) => trackSessions.some((s) => s.day === day));
  const daysOffAfter = daysOffBefore.filter((day) => !newDaysUsed.includes(day));

  const clashes = [];
  for (const d of days) {
    for (const s of d.sessions) {
      if (s.kind === "new-club" && s.fit === "conflict") {
        clashes.push(`${d.day} ${s.startTime}-${s.endTime} clashes with ${s.conflictWith.join(", ")}`);
      }
    }
  }
  return { hasClash: clashes.length > 0, clashes, newDaysUsed, daysOffBefore, daysOffAfter, week: days };
}

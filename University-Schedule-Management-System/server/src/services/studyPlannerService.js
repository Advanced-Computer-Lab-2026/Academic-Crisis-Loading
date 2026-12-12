import mongoose from 'mongoose';
import config from '../config/studyPlanner.js';
import { StudySession } from '../models/StudySession.js';
import { CourseOffering } from '../models/CourseOffering.js';
import { Registration } from '../models/Registration.js';
import { User } from '../models/User.js';
import { Club } from '../models/Club.js';
import { ClubSchedule } from '../models/ClubSchedule.js';
import { ClubApplication } from '../models/ClubApplication.js';
import { buildWeeklySchedule } from '../controllers/weeklyScheduleController.js';
import { resolveTerm, sessionsOfTrack, presentTerm } from './clubHelpers.js';
import { registeredCoursesForStudent } from './registeredCoursesService.js';
import { notifyMany } from './notificationService.js';
import { cairoDayStart } from '../utils/cairoDay.js';
import {
  addDays, buildGrid, cairoNow, clashesOf, dateLabel, dayOfDate, deriveSlots, findSuggestion, firstName,
  freeRoomsFor, freeWindow, lockKeysFor, nearBuildingsFor, personBlocksOn, planDates, roomBlocksOn,
  roomsFromOfferings, toMinutes, weekStartOf
} from './studyPlannerCore.js';

const ACTIVE = ['pending', 'confirmed'];
const IN_SESSION = ['organizer', 'invited', 'accepted'];
const NOTIFICATION_TYPE = 'study-session';
const STUDENT_DB_ROLES = ['normal_student', 'normal-student', 'advising_student', 'advising-student'];
// Same spellings the weekly schedule treats as a final (processed) advising schedule.
const PROCESSED_STATUSES = ['Processed', 'Final Processed', 'final_processed'];

export class PlannerError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

const personName = (u) => u?.fullName || u?.name || u?.email || 'Student';
const isId = (value) => mongoose.isValidObjectId(value);
const sessionEnd = (s) => new Date(cairoDayStart(s.date).getTime() + toMinutes(s.endTime) * 60000);
const sessionStart = (s) => new Date(cairoDayStart(s.date).getTime() + toMinutes(s.startTime) * 60000);
const safely = async (task) => { try { await task(); } catch (err) { console.error('Study planner notification failed:', err.message); } };

// ---------- term, slots, rooms ----------

// Everything the planner needs about the current term. Built once per request.
export async function loadContext() {
  const { term, error, status } = await resolveTerm();
  if (!term) throw new PlannerError(error || 'No academic term exists yet', status || 404);

  const years = [...new Set([term.academicYear, String(term.academicYear).replace('-', '/'), String(term.academicYear).replace('/', '-')])];
  const offerings = await CourseOffering.find({ term: term.season, academicYear: { $in: years }, status: 'published' })
    .select('courseCode slots').lean();
  const offeringSlots = offerings.flatMap((o) => (o.slots || []).map((s) => ({ ...s, label: `${o.courseCode || 'Class'} ${s.type}` })));

  // Club meetings with a location block that room (published club schedules of this term).
  const clubSchedules = await ClubSchedule.find({ term: term._id, status: 'published' }).select('club trackSessions').lean();
  const clubNames = new Map((await Club.find({ _id: { $in: clubSchedules.map((c) => c.club) } }).select('name').lean())
    .map((c) => [String(c._id), c.name]));
  const clubRoomBlocks = clubSchedules.flatMap((cs) => (cs.trackSessions || []).flatMap((ts) => (ts.sessions || [])
    .filter((s) => s.location)
    .map((s) => ({
      room: String(s.location).trim().toUpperCase(), day: s.day, startTime: s.startTime, endTime: s.endTime,
      label: `${clubNames.get(String(cs.club)) || 'Club'} meeting`, kind: 'club'
    }))));

  const now = cairoNow();
  const dateOf = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
  let firstDate = now.date;
  let lastDate = addDays(now.date, config.bookingWindowDays - 1);
  if (config.respectTeachingDates && term.teachingStart && term.teachingEnd) {
    const ts = dateOf(term.teachingStart);
    const te = dateOf(term.teachingEnd);
    if (ts > firstDate) firstDate = ts;
    if (te < lastDate) lastDate = te;
  }

  return {
    term,
    now,
    firstDate,
    lastDate,
    bookableDates: firstDate <= lastDate ? planDates({ today: now.date, firstDate, count: 31, lastDate, campusDays: config.campusDays }) : [],
    slots: deriveSlots(offeringSlots, config.defaultSlots, config.bookableSlotTypes, { dayStart: config.campusHours.start, dayEnd: config.campusHours.end }),
    rooms: roomsFromOfferings(offeringSlots, { types: config.bookableSlotTypes, excluded: config.excludedRooms }),
    clubRoomBlocks
  };
}

// Active study sessions in the window, in the shape the core functions use.
async function activeSessionsInWindow(ctx) {
  const docs = await StudySession.find({ active: true, date: { $gte: ctx.now.date } })
    .select('room date startTime endTime participants').lean();
  return docs.map((s) => ({ id: String(s._id), room: s.room, date: s.date, startTime: s.startTime, endTime: s.endTime, participants: s.participants }));
}

// ---------- people ----------

// The planner's rule for using it: a processed schedule. Advising students need a Processed schedule; normal
// students need published weekly classes (a study group with a schedule). Returns { eligible, body }.
async function scheduleEligibility(userId, studentType) {
  const key = String(userId);
  const { body } = await buildWeeklySchedule({ params: { studentId: key }, user: { id: key }, query: {} });
  const hasClasses = (body?.week || []).some((d) => (d.sessions || []).length);
  let eligible = body?.available !== false && hasClasses;
  if (studentType === 'advising' && body?.scheduleKind !== 'processed') eligible = false;
  return { eligible, body };
}

// One student's week for the planner: weekly classes and joined club meetings, plus their active study sessions.
// eligible is false until the student has a processed schedule.
export async function loadPerson(userId, ctx, { isYou = false, cache } = {}) {
  const key = String(userId);
  if (cache?.has(key)) return { ...cache.get(key), isYou };

  const user = await User.findById(userId).select('fullName name email role studentType studentId isActive').lean();
  if (!user || !STUDENT_DB_ROLES.includes(user.role) || user.isActive === false) {
    throw new PlannerError('Student not found', 404);
  }

  const { eligible, body } = await scheduleEligibility(key, user.studentType);

  const weekly = eligible
    ? body.week.flatMap((d) => (d.sessions || []).map((s) => ({
      day: d.day, startTime: s.startTime, endTime: s.endTime, room: s.room || '',
      label: [s.courseCode, s.type].filter(Boolean).join(' ') || 'Class', kind: 'class'
    })))
    : [];

  // Club meetings of the clubs this student joined this term.
  const approved = await ClubApplication.find({ student: user._id, term: ctx.term._id, status: 'approved' }).select('club track').lean();
  if (approved.length) {
    const schedules = await ClubSchedule.find({ club: { $in: approved.map((a) => a.club) }, term: ctx.term._id, status: 'published' }).lean();
    const byClub = new Map(schedules.map((s) => [String(s.club), s]));
    for (const a of approved) {
      for (const s of sessionsOfTrack(byClub.get(String(a.club)), a.track)) {
        weekly.push({ day: s.day, startTime: s.startTime, endTime: s.endTime, room: s.location || '', label: 'Club meeting', kind: 'club' });
      }
    }
  }

  const mine = await StudySession.find({
    active: true, date: { $gte: ctx.now.date },
    participants: { $elemMatch: { user: user._id, status: { $in: IN_SESSION } } }
  }).select('date startTime endTime courseCode').lean();

  // Why the planner is locked, so the page can explain the next step.
  let blockedReason = '';
  if (!eligible) {
    if (user.studentType === 'advising') blockedReason = body?.scheduleKind === 'review-ready-draft' ? 'review' : 'draft';
    else blockedReason = 'no-schedule';
  }

  const person = {
    id: key,
    name: personName(user),
    scheduleStatus: body?.status || '',
    blockedReason,
    blockedDetail: eligible ? '' : (body?.message || ''),
    studentCode: user.studentId || '',
    studentType: user.studentType,
    eligible,
    // Shown when someone you added can no longer join (e.g. their schedule was reopened). Their schedule status stays private.
    problem: eligible ? '' : (isYou ? 'You can use the Study Planner once your schedule is processed.' : `${personName(user)} can’t join study sessions right now. Remove them to continue.`),
    weekly,
    sessions: mine.map((s) => ({ id: String(s._id), date: s.date, startTime: s.startTime, endTime: s.endTime, label: 'Study session', kind: 'study' }))
  };
  cache?.set(key, person);
  return { ...person, isYou };
}

const withoutSession = (person, sessionId) => ({ ...person, sessions: person.sessions.filter((s) => s.id !== String(sessionId)) });

async function loadPeople(meId, withIds, ctx, cache = new Map()) {
  const ids = [...new Set((withIds || []).map(String))].filter((id) => id !== String(meId));
  if (ids.some((id) => !isId(id))) throw new PlannerError('Choose classmates from the list');
  if (ids.length > config.maxParticipants - 1) {
    throw new PlannerError(`A session can have at most ${config.maxParticipants} people, you included`);
  }
  const me = await loadPerson(meId, ctx, { isYou: true, cache });
  const others = await Promise.all(ids.map((id) => loadPerson(id, ctx, { cache })));
  return [me, ...others];
}

// ---------- housekeeping ----------

// Ends sessions whose time is over and pending holds that ran out. Cheap: runs before every planner request.
async function sweep(ctx) {
  const now = new Date();
  await StudySession.updateMany(
    { active: true, status: 'pending', holdExpiresAt: { $lte: now } },
    { $set: { active: false, status: 'expired', statusReason: 'Nobody accepted before the room hold ran out', lockKeys: [] } }
  );
  await StudySession.updateMany(
    { active: true, status: 'confirmed', date: { $lt: ctx.now.date } },
    { $set: { active: false, lockKeys: [], status: 'completed' } }
  );
  await StudySession.updateMany(
    { active: true, date: { $lt: ctx.now.date } },
    { $set: { active: false, lockKeys: [], status: 'expired', statusReason: 'Nobody accepted before the session time' } }
  );
  const today = await StudySession.find({ active: true, date: ctx.now.date }).select('date endTime status');
  for (const s of today) {
    if (sessionEnd(s) <= now) {
      await StudySession.updateOne({ _id: s._id, active: true }, {
        $set: { active: false, lockKeys: [], status: s.status === 'confirmed' ? 'completed' : 'expired' }
      });
    }
  }
}

// Re-checks the viewer's active sessions against the current timetable: a slot edited into the room, a reopened
// or changed schedule, an approved slot change, a completed swap or a new club meeting can now clash.
// A clashing session becomes Invalidated with a suggested new time and room.
async function revalidateSessions(meId, ctx) {
  const sessions = await StudySession.find({ active: true, 'participants.user': meId });
  if (!sessions.length) return;
  const cache = new Map();
  const allSessions = await activeSessionsInWindow(ctx);

  for (const session of sessions) {
    const room = ctx.rooms.find((r) => r.code === session.room);
    let reason = '';
    if (room) {
      const blocks = roomBlocksOn(room, session.date, { extraWeekly: ctx.clubRoomBlocks })
        .filter((b) => b.kind !== 'study');
      const clash = clashesOf(blocks, toMinutes(session.startTime), toMinutes(session.endTime))[0];
      if (clash) reason = clash.kind === 'club' ? 'The room now has a club meeting then' : 'The room now has a class then';
    }
    const committed = session.participants.filter((p) => ['organizer', 'accepted'].includes(p.status));
    if (!reason) {
      for (const p of committed) {
        let person;
        try { person = await loadPerson(p.user, ctx, { cache }); } catch { continue; }
        if (!person.eligible) { reason = `${firstName(person.name)}'s schedule was reopened`; break; }
        const blocks = personBlocksOn({ weekly: person.weekly }, session.date);
        const clash = clashesOf(blocks, toMinutes(session.startTime), toMinutes(session.endTime))[0];
        if (clash) {
          reason = `${String(p.user) === String(meId) ? 'You now have' : `${firstName(person.name)} now has`} ${clash.kind === 'club' ? 'a club meeting' : 'a class'} then`;
          break;
        }
      }
    }
    if (!reason) continue;

    // Suggest the first time all committed people and a room are free.
    let suggestion = null;
    try {
      const people = [];
      for (const p of committed) {
        const person = await loadPerson(p.user, ctx, { cache, isYou: String(p.user) === String(meId) });
        if (person.eligible) people.push(withoutSession(person, session._id));
      }
      if (people.length) {
        suggestion = findSuggestion({
          people, dates: ctx.bookableDates, slots: ctx.slots, rooms: ctx.rooms, size: people.length,
          extraWeekly: ctx.clubRoomBlocks, sessions: allSessions, today: ctx.now.date, nowMinutes: ctx.now.minutes,
          ignoreSessionId: session._id
        });
      }
    } catch (err) { console.error('Study planner suggestion failed:', err.message); }

    const updated = await StudySession.findOneAndUpdate(
      { _id: session._id, active: true },
      { $set: { active: false, status: 'invalidated', statusReason: reason, suggestion, lockKeys: [] } },
      { new: true }
    );
    if (updated) {
      const recipients = session.participants.filter((p) => IN_SESSION.includes(p.status)).map((p) => p.user);
      await safely(() => notifyMany(recipients, {
        type: NOTIFICATION_TYPE,
        title: 'Study session needs a new time',
        message: `${session.courseCode || 'Your'} study session on ${dateLabel(session.date)} at ${session.startTime} in ${session.room} no longer works: ${reason.toLowerCase()}.${suggestion ? ` Suggested: ${dateLabel(suggestion.date)} ${suggestion.startTime} in ${suggestion.room}.` : ''}`
      }));
    }
  }
}

// Full check (used when listing or changing sessions): housekeeping plus re-validation of the viewer's sessions.
// ---------- rebook suggestions ----------

// The people a suggestion must suit: the organizer and classmates who accepted, with the session itself ignored.
async function committedPeople(session, ctx, meId, cache) {
  const people = [];
  for (const p of session.participants.filter((x) => ['organizer', 'accepted'].includes(x.status))) {
    try {
      const person = await loadPerson(p.user, ctx, { cache, isYou: String(p.user) === String(meId) });
      if (person.eligible) people.push(withoutSession(person, session._id));
    } catch { /* a removed account just doesn't count */ }
  }
  return people;
}

// Is a suggested { date, startTime, room } still bookable for these people right now?
function suggestionWorks(sg, people, ctx, sessions, ignoreSessionId) {
  if (!sg?.date || !ctx.bookableDates.includes(sg.date)) return false;
  const slot = ctx.slots.find((x) => x.start === sg.startTime);
  if (!slot) return false;
  const s = toMinutes(slot.start);
  const e = toMinutes(slot.end);
  if (sg.date === ctx.now.date && e <= ctx.now.minutes) return false;
  if (people.some((p) => clashesOf(personBlocksOn(p, sg.date), s, e).length)) return false;
  const room = ctx.rooms.find((r) => r.code === String(sg.room || '').toUpperCase());
  if (!room || (room.seats && room.seats < people.length)) return false;
  return !clashesOf(roomBlocksOn(room, sg.date, { extraWeekly: ctx.clubRoomBlocks, sessions, ignoreSessionId }), s, e).length;
}

// Keeps every invalidated session's suggestion pointing at a time that is free for everyone, with a free room.
// A suggestion that no longer works (or is missing) is replaced by the first one that does, and saved.
async function refreshSuggestions(meId, ctx) {
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const list = await StudySession.find({
    status: 'invalidated', rebookedTo: null, date: { $gte: ctx.now.date }, updatedAt: { $gte: weekAgo },
    participants: { $elemMatch: { user: meId, status: { $in: IN_SESSION } } }
  });
  if (!list.length) return;
  const cache = new Map();
  const sessions = await activeSessionsInWindow(ctx);
  for (const session of list) {
    const people = await committedPeople(session, ctx, meId, cache);
    if (!people.length || suggestionWorks(session.suggestion, people, ctx, sessions, session._id)) continue;
    const suggestion = findSuggestion({
      people, dates: ctx.bookableDates, slots: ctx.slots, rooms: ctx.rooms, size: people.length,
      extraWeekly: ctx.clubRoomBlocks, sessions, today: ctx.now.date, nowMinutes: ctx.now.minutes, ignoreSessionId: session._id
    });
    // updateOne with timestamps off, so a refreshed suggestion doesn't keep an old session in the list for longer.
    await StudySession.updateOne({ _id: session._id }, { $set: { suggestion } }, { timestamps: false });
  }
}

async function prepare(meId) {
  const ctx = await loadContext();
  await sweep(ctx);
  await revalidateSessions(meId, ctx);
  return ctx;
}

// Light check for the grid and room lists, which are requested on every click.
async function prepareLight() {
  const ctx = await loadContext();
  await sweep(ctx);
  return ctx;
}

// ---------- read endpoints ----------

export async function overview(meId) {
  const ctx = await loadContext();
  const me = await loadPerson(meId, ctx, { isYou: true });
  const user = await User.findById(meId).select('studentType').lean();
  const courses = me.eligible ? await registeredCoursesForStudent(meId, user?.studentType) : [];
  return {
    term: presentTerm(ctx.term),
    me: { id: me.id, name: me.name },
    eligible: me.eligible,
    message: me.eligible ? '' : 'You can use the Study Planner once your schedule is processed.',
    studentType: user?.studentType || me.studentType || '',
    scheduleStatus: me.scheduleStatus,
    blockedReason: me.blockedReason,
    blockedDetail: me.blockedDetail,
    courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
    slots: ctx.slots,
    bookable: { from: ctx.bookableDates[0] || null, to: ctx.bookableDates[ctx.bookableDates.length - 1] || null },
    rules: {
      maxParticipants: config.maxParticipants,
      weeklyCap: config.weeklyCapPerStudent,
      holdHours: config.holdHours,
      bookingWindowDays: config.bookingWindowDays
    }
  };
}

// Classmates registered in the course this term (search by name or student ID).
export async function classmates(meId, courseId, q = '') {
  if (!isId(courseId)) throw new PlannerError('Choose a course first');
  const regs = await Registration.find({
    course: courseId,
    student: { $ne: new mongoose.Types.ObjectId(String(meId)) },
    $or: [{ isFailed: { $ne: true } }, { isFailed: true, advisorApproved: true }]
  }).select('student').lean();
  // Only classmates who can join a study session are listed, read straight from the stored schedule status:
  //   advising students: workflowStatus / scheduleStatus is Processed
  //   normal students:   a study group is assigned (their schedule comes from the group's template)
  // So nobody is offered who would be refused, and nobody learns another student's schedule status.
  const filter = {
    _id: { $in: regs.map((r) => r.student) },
    role: { $in: STUDENT_DB_ROLES },
    isActive: { $ne: false },
    $and: [{
      $or: [
        { studentType: 'advising', $or: [{ workflowStatus: { $in: PROCESSED_STATUSES } }, { scheduleStatus: { $in: PROCESSED_STATUSES } }] },
        { studentType: 'normal', studyGroup: { $nin: [null, ''] } }
      ]
    }]
  };
  const text = String(q || '').trim();
  if (text) {
    const re = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$and.push({ $or: [{ fullName: re }, { name: re }, { studentId: re }, { email: re }] });
  }
  const users = await User.find(filter).select('fullName name email studentId').sort({ fullName: 1 }).limit(25).lean();
  return users.map((u) => ({ id: String(u._id), name: personName(u), studentCode: u.studentId || '' }));
}

// The "when you're all free" grid. when: 'week' (next 6 campus days) or 'today' (with "free until"; 'now' is treated as today).
export async function availability(meId, { withIds = [], when = 'week', excludeId = null } = {}) {
  const ctx = await prepareLight();
  // While a session is being edited, its own time must not count as busy for the people in it.
  const people = (await loadPeople(meId, withIds, ctx)).map((p) => (excludeId ? withoutSession(p, excludeId) : p));
  const participants = people.map((p) => ({ id: p.id, name: p.name, isYou: p.isYou, eligible: p.eligible, problem: p.problem }));
  const base = { participants, slots: ctx.slots, term: presentTerm(ctx.term), today: ctx.now.date };
  if (!people[0].eligible) return { ...base, days: [], message: 'You can use the Study Planner once your schedule is processed.' };
  const blocked = people.filter((p) => !p.eligible);
  if (blocked.length) return { ...base, days: [], message: blocked.map((p) => p.problem).join('. ') };

  const todayOnly = when === 'today' || when === 'now';
  const dates = todayOnly
    ? ctx.bookableDates.filter((d) => d === ctx.now.date)
    : ctx.bookableDates.slice(0, 6);
  if (!dates.length) {
    return {
      ...base,
      days: [],
      message: todayOnly
        ? 'Study sessions can’t be booked today (it’s not a teaching day). Switch to This week.'
        : 'No dates can be booked right now. Sessions can be booked during the term’s teaching weeks.'
    };
  }

  const days = buildGrid({ people, dates, slots: ctx.slots, today: ctx.now.date, nowMinutes: ctx.now.minutes });
  const result = { ...base, days };

  // Today: when you are free from now on, and the slot to show rooms for (the current one if you're free, else the next free one).
  if (todayOnly && days[0]?.date === ctx.now.date) {
    const me = people[0];
    const window = freeWindow(personBlocksOn(me, ctx.now.date), ctx.now.minutes);
    const today = days[0];
    const current = today?.cells.find((c) => {
      const slot = ctx.slots[c.slotIndex];
      return toMinutes(slot.start) <= ctx.now.minutes && toMinutes(slot.end) > ctx.now.minutes;
    });
    const pick = current?.state === 'free' ? current : today?.cells.find((c) => c.state === 'free');
    result.now = {
      time: `${String(Math.floor(ctx.now.minutes / 60)).padStart(2, '0')}:${String(ctx.now.minutes % 60).padStart(2, '0')}`,
      freeNow: window.freeNow,
      until: window.until,
      slotIndex: pick ? pick.slotIndex : null,
      inProgress: Boolean(pick && pick === current)
    };
  }
  return result;
}

// Rooms free for one date and slot, with enough seats for the group, best first.
export async function freeRooms(meId, { date, start, withIds = [], excludeId = null }) {
  const ctx = await prepareLight();
  const slot = ctx.slots.find((s) => s.start === start);
  if (!slot) throw new PlannerError('Choose a time from the grid');
  if (!ctx.bookableDates.includes(date)) throw new PlannerError('That date can’t be booked');
  const people = await loadPeople(meId, withIds, ctx);
  const sessions = await activeSessionsInWindow(ctx);
  const rooms = freeRoomsFor({
    rooms: ctx.rooms, date, start: slot.start, end: slot.end, size: people.length,
    extraWeekly: ctx.clubRoomBlocks, sessions, nearBuildings: nearBuildingsFor(people, date, slot.start, slot.end),
    ignoreSessionId: excludeId
  });
  return { date, dateLabel: dateLabel(date), day: dayOfDate(date), startTime: slot.start, endTime: slot.end, size: people.length, rooms };
}

// ---------- sessions ----------

function presentSession(s, meId) {
  const me = s.participants.find((p) => String(p.user) === String(meId));
  const others = s.participants; // declined classmates are kept so everyone can see who said no
  const holdLeftMs = s.status === 'pending' && s.holdExpiresAt ? new Date(s.holdExpiresAt).getTime() - Date.now() : 0;
  return {
    id: String(s._id),
    courseCode: s.courseCode,
    courseName: s.courseName,
    date: s.date,
    dateLabel: dateLabel(s.date),
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    room: s.room,
    status: s.status,
    statusReason: s.statusReason || '',
    isOrganizer: String(s.organizer) === String(meId),
    myStatus: me?.status || null,
    organizerName: firstName(s.participants.find((p) => p.status === 'organizer')?.name),
    participants: others.map((p) => ({ id: String(p.user), name: p.name, status: p.status, isYou: String(p.user) === String(meId) })),
    declinedCount: s.participants.filter((p) => p.status === 'declined').length,
    courseId: s.course ? String(s.course) : null,
    acceptedCount: s.participants.filter((p) => p.status === 'accepted').length,
    invitedCount: s.participants.filter((p) => ['invited', 'accepted', 'declined'].includes(p.status)).length,
    holdHoursLeft: holdLeftMs > 0 ? Math.max(1, Math.round(holdLeftMs / 3600000)) : 0,
    suggestion: s.suggestion?.date ? { ...s.suggestion, dateLabel: dateLabel(s.suggestion.date) } : null,
    rebooked: Boolean(s.rebookedTo)
  };
}

export async function mySessions(meId) {
  const ctx = await prepare(meId);
  await refreshSuggestions(meId, ctx);
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const docs = await StudySession.find({
    participants: { $elemMatch: { user: meId, status: { $in: IN_SESSION } } },
    $or: [
      { active: true },
      { status: { $in: ['invalidated', 'expired', 'cancelled'] }, updatedAt: { $gte: weekAgo }, rebookedTo: null, date: { $gte: ctx.now.date } }
    ]
  }).sort({ date: 1, startTime: 1 }).lean();
  const list = docs.map((s) => presentSession(s, meId));
  return {
    invitations: list.filter((s) => ACTIVE.includes(s.status) && s.myStatus === 'invited'),
    upcoming: list.filter((s) => ACTIVE.includes(s.status) && s.myStatus !== 'invited'),
    attention: list.filter((s) => !ACTIVE.includes(s.status))
  };
}

async function weeklyCount(userId, date, excludeId = null) {
  const start = weekStartOf(date);
  const filter = {
    date: { $gte: start, $lte: addDays(start, 6) },
    status: { $in: ['pending', 'confirmed', 'completed'] },
    participants: { $elemMatch: { user: userId, status: { $in: ['organizer', 'accepted'] } } }
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return StudySession.countDocuments(filter);
}

// Books a session. Alone: confirmed at once. With classmates: the room is held (pending) and they are invited.
export async function book(meId, { courseId = null, withIds = [], date, start, room }, { ctx: givenCtx } = {}) {
  const ctx = givenCtx || await prepare(meId);
  const slot = ctx.slots.find((s) => s.start === start);
  if (!slot) throw new PlannerError('Choose a time from the grid');
  if (!ctx.bookableDates.includes(date)) throw new PlannerError('That date can’t be booked');
  if (date === ctx.now.date && toMinutes(slot.end) <= ctx.now.minutes) throw new PlannerError('That time has already passed');

  const people = await loadPeople(meId, withIds, ctx);
  const [me, ...invitees] = people;
  for (const p of people) if (!p.eligible) throw new PlannerError(p.isYou ? 'You can use the Study Planner once your schedule is processed.' : p.problem, 409);
  if (invitees.length && !courseId) throw new PlannerError('Choose the course you will study together');

  // The course must be one of the organizer's registered courses, and every invitee must take it.
  let course = null;
  if (courseId) {
    if (!isId(courseId)) throw new PlannerError('Choose one of your registered courses');
    const user = await User.findById(meId).select('studentType').lean();
    const mine = await registeredCoursesForStudent(meId, user?.studentType);
    course = mine.find((c) => c.id === String(courseId));
    if (!course) throw new PlannerError('Choose one of your registered courses');
    for (const p of invitees) {
      const reg = await Registration.exists({ student: p.id, course: courseId });
      if (!reg) throw new PlannerError(`${p.name} is not registered in ${course.code}`, 409);
    }
  }

  const s = toMinutes(slot.start);
  const e = toMinutes(slot.end);
  for (const p of people) {
    const clash = clashesOf(personBlocksOn(p, date), s, e)[0];
    if (clash) throw new PlannerError(`${p.isYou ? 'You are' : `${firstName(p.name)} is`} busy then (${clash.label})`, 409);
  }

  const roomCode = String(room || '').trim().toUpperCase();
  const roomInfo = ctx.rooms.find((r) => r.code === roomCode);
  if (!roomInfo) throw new PlannerError('That room can’t be booked');
  if (roomInfo.seats && roomInfo.seats < people.length) throw new PlannerError(`${roomCode} has only ${roomInfo.seats} seats`);
  const sessions = await activeSessionsInWindow(ctx);
  const roomClash = clashesOf(roomBlocksOn(roomInfo, date, { extraWeekly: ctx.clubRoomBlocks, sessions }), s, e)[0];
  if (roomClash) throw new PlannerError(`${roomCode} is no longer free then (${roomClash.label})`, 409);

  if (await weeklyCount(meId, date) >= config.weeklyCapPerStudent) {
    throw new PlannerError(`You already have ${config.weeklyCapPerStudent} study sessions that week`, 409);
  }

  const solo = invitees.length === 0;
  const startsAt = sessionStart({ date, startTime: slot.start });
  const holdUntil = new Date(Math.min(Date.now() + config.holdHours * 3600000, startsAt.getTime()));
  let session;
  try {
    session = await StudySession.create({
      term: ctx.term._id,
      course: course ? course.id : null,
      courseCode: course?.code || '',
      courseName: course?.name || '',
      organizer: meId,
      participants: [
        { user: meId, name: me.name, status: 'organizer' },
        ...invitees.map((p) => ({ user: p.id, name: p.name, status: 'invited' }))
      ],
      date,
      day: dayOfDate(date),
      startTime: slot.start,
      endTime: slot.end,
      room: roomCode,
      status: solo ? 'confirmed' : 'pending',
      holdExpiresAt: solo ? null : holdUntil,
      active: true,
      lockKeys: lockKeysFor({ room: roomCode, date, startTime: slot.start, userIds: people.map((p) => p.id) })
    });
  } catch (err) {
    if (err?.code === 11000) throw new PlannerError('Someone just booked that room or one of you at that time. Pick another room or time.', 409);
    throw err;
  }

  if (!solo) {
    await safely(() => notifyMany(invitees.map((p) => p.id), {
      type: NOTIFICATION_TYPE,
      title: 'Study session invitation',
      message: `${me.name} invited you to study ${course.code} on ${dateLabel(date)} ${slot.start}–${slot.end} in ${roomCode}. Accept it in the Study Planner.`
    }));
  }
  return presentSession(session.toObject(), meId);
}

async function loadMine(meId, id) {
  if (!isId(id)) throw new PlannerError('Session not found', 404);
  const session = await StudySession.findById(id);
  if (!session || !session.participants.some((p) => String(p.user) === String(meId))) throw new PlannerError('Session not found', 404);
  return session;
}

export async function accept(meId, id) {
  const ctx = await prepare(meId);
  const session = await loadMine(meId, id);
  const me = session.participants.find((p) => String(p.user) === String(meId));
  if (!session.active || !ACTIVE.includes(session.status)) throw new PlannerError('This session is no longer open', 409);
  if (me.status !== 'invited') throw new PlannerError('You have already answered this invitation', 409);

  const person = withoutSession(await loadPerson(meId, ctx, { isYou: true }), session._id);
  if (!person.eligible) throw new PlannerError('You can use the Study Planner once your schedule is processed.', 409);
  const clash = clashesOf(personBlocksOn(person, session.date), toMinutes(session.startTime), toMinutes(session.endTime))[0];
  if (clash) throw new PlannerError(`You are busy then (${clash.label})`, 409);
  if (await weeklyCount(meId, session.date, session._id) >= config.weeklyCapPerStudent) {
    throw new PlannerError(`You already have ${config.weeklyCapPerStudent} study sessions that week`, 409);
  }

  const updated = await StudySession.findOneAndUpdate(
    { _id: session._id, active: true, participants: { $elemMatch: { user: meId, status: 'invited' } } },
    { $set: { 'participants.$.status': 'accepted', 'participants.$.respondedAt': new Date(), status: 'confirmed', holdExpiresAt: null } },
    { new: true }
  );
  if (!updated) throw new PlannerError('This session is no longer open', 409);
  await safely(() => notifyMany([session.organizer], {
    type: NOTIFICATION_TYPE,
    title: 'Study session confirmed',
    message: `${person.name} accepted your ${session.courseCode} study session on ${dateLabel(session.date)} at ${session.startTime} in ${session.room}.`
  }));
  return presentSession(updated.toObject(), meId);
}

// Declining an invitation, or leaving a session you accepted.
export async function decline(meId, id) {
  await prepare(meId);
  const session = await loadMine(meId, id);
  const me = session.participants.find((p) => String(p.user) === String(meId));
  if (!session.active) throw new PlannerError('This session is no longer open', 409);
  if (me.status === 'organizer') throw new PlannerError('Cancel the session instead', 400);
  if (!['invited', 'accepted'].includes(me.status)) throw new PlannerError('You are not in this session', 409);

  const key = `user:${meId}:${session.date}:${session.startTime}`;
  const wasAccepted = me.status === 'accepted';
  let updated = await StudySession.findOneAndUpdate(
    { _id: session._id, active: true, participants: { $elemMatch: { user: meId, status: me.status } } },
    { $set: { 'participants.$.status': 'declined', 'participants.$.respondedAt': new Date() }, $pull: { lockKeys: key } },
    { new: true }
  );
  if (!updated) throw new PlannerError('This session is no longer open', 409);

  // Nobody left to study with while the room was still on hold: release it.
  const stillIn = updated.participants.filter((p) => ['invited', 'accepted'].includes(p.status));
  if (updated.status === 'pending' && !stillIn.length) {
    updated = await StudySession.findByIdAndUpdate(updated._id,
      { $set: { active: false, status: 'cancelled', statusReason: 'Every classmate declined', lockKeys: [] } }, { new: true });
  }
  await safely(() => notifyMany([session.organizer], {
    type: NOTIFICATION_TYPE,
    title: wasAccepted ? 'A classmate left your study session' : 'Study session invitation declined',
    message: `${me.name} ${wasAccepted ? 'left' : 'declined'} your ${session.courseCode} study session on ${dateLabel(session.date)} at ${session.startTime}.${updated.status === 'cancelled' ? ' The room was released.' : ''}`
  }));
  return presentSession(updated.toObject(), meId);
}

export async function cancel(meId, id) {
  await prepare(meId);
  const session = await loadMine(meId, id);
  if (String(session.organizer) !== String(meId)) throw new PlannerError('Only the organizer can cancel the session', 403);
  if (!session.active) throw new PlannerError('This session is no longer active', 409);
  const updated = await StudySession.findOneAndUpdate(
    { _id: session._id, active: true },
    { $set: { active: false, status: 'cancelled', statusReason: 'Cancelled by the organizer', lockKeys: [] } },
    { new: true }
  );
  if (!updated) throw new PlannerError('This session is no longer active', 409);
  const others = session.participants.filter((p) => ['invited', 'accepted'].includes(p.status)).map((p) => p.user);
  if (others.length) {
    await safely(() => notifyMany(others, {
      type: NOTIFICATION_TYPE,
      title: 'Study session cancelled',
      message: `The ${session.courseCode} study session on ${dateLabel(session.date)} at ${session.startTime} in ${session.room} was cancelled.`
    }));
  }
  return presentSession(updated.toObject(), meId);
}

// Edit: the organizer moves an active session to another date, slot and/or room. Same session, same people.
// Everyone still in it (organizer, accepted and invited) must be free then; the room must be free and big enough.
export async function reschedule(meId, id, { date, start, room }) {
  const ctx = await prepare(meId);
  const session = await loadMine(meId, id);
  if (String(session.organizer) !== String(meId)) throw new PlannerError('Only the organizer can edit the session', 403);
  if (!session.active || !ACTIVE.includes(session.status)) throw new PlannerError('This session can no longer be edited', 409);

  const slot = ctx.slots.find((s) => s.start === start);
  if (!slot) throw new PlannerError('Choose a time from the grid');
  if (!ctx.bookableDates.includes(date)) throw new PlannerError('That date can’t be booked');
  if (date === ctx.now.date && toMinutes(slot.end) <= ctx.now.minutes) throw new PlannerError('That time has already passed');
  const roomCode = String(room || '').trim().toUpperCase();
  if (date === session.date && slot.start === session.startTime && roomCode === session.room) {
    throw new PlannerError('Pick a different time or room to move the session');
  }

  const stillIn = session.participants.filter((p) => IN_SESSION.includes(p.status));
  const cache = new Map();
  const people = [];
  for (const p of stillIn) {
    const person = withoutSession(await loadPerson(p.user, ctx, { cache, isYou: String(p.user) === String(meId) }), session._id);
    if (!person.eligible) throw new PlannerError(person.problem, 409);
    people.push(person);
  }
  const s = toMinutes(slot.start);
  const e = toMinutes(slot.end);
  for (const p of people) {
    const clash = clashesOf(personBlocksOn(p, date), s, e)[0];
    if (clash) throw new PlannerError(`${p.isYou ? 'You are' : `${firstName(p.name)} is`} busy then (${clash.label})`, 409);
  }
  const roomInfo = ctx.rooms.find((r) => r.code === roomCode);
  if (!roomInfo) throw new PlannerError('That room can’t be booked');
  if (roomInfo.seats && roomInfo.seats < people.length) throw new PlannerError(`${roomCode} has only ${roomInfo.seats} seats`);
  const sessions = await activeSessionsInWindow(ctx);
  const roomClash = clashesOf(roomBlocksOn(roomInfo, date, { extraWeekly: ctx.clubRoomBlocks, sessions, ignoreSessionId: session._id }), s, e)[0];
  if (roomClash) throw new PlannerError(`${roomCode} is no longer free then (${roomClash.label})`, 409);
  if (weekStartOf(date) !== weekStartOf(session.date) && await weeklyCount(meId, date, session._id) >= config.weeklyCapPerStudent) {
    throw new PlannerError(`You already have ${config.weeklyCapPerStudent} study sessions that week`, 409);
  }

  const update = {
    date, day: dayOfDate(date), startTime: slot.start, endTime: slot.end, room: roomCode,
    lockKeys: lockKeysFor({ room: roomCode, date, startTime: slot.start, userIds: people.map((p) => p.id) })
  };
  if (session.status === 'pending') {
    const startsAt = sessionStart({ date, startTime: slot.start });
    update.holdExpiresAt = new Date(Math.min(Date.now() + config.holdHours * 3600000, startsAt.getTime()));
  }
  let updated;
  try {
    updated = await StudySession.findOneAndUpdate({ _id: session._id, active: true }, { $set: update }, { new: true });
  } catch (err) {
    if (err?.code === 11000) throw new PlannerError('Someone just booked that room or one of you at that time. Pick another room or time.', 409);
    throw err;
  }
  if (!updated) throw new PlannerError('This session can no longer be edited', 409);

  const others = stillIn.filter((p) => String(p.user) !== String(meId)).map((p) => p.user);
  if (others.length) {
    await safely(() => notifyMany(others, {
      type: NOTIFICATION_TYPE,
      title: 'Study session moved',
      message: `${firstName(people.find((p) => p.isYou)?.name)} moved the ${session.courseCode || 'study'} session from ${dateLabel(session.date)} ${session.startTime} (${session.room}) to ${dateLabel(date)} ${slot.start} in ${roomCode}.`
    }));
  }
  return presentSession(updated.toObject(), meId);
}

// One click on an invalidated session: books its suggested time and room for the same people.
export async function rebook(meId, id) {
  const ctx = await prepare(meId);
  const session = await loadMine(meId, id);
  if (String(session.organizer) !== String(meId)) throw new PlannerError('Only the organizer can rebook the session', 403);
  if (session.status !== 'invalidated' || !session.suggestion?.date) throw new PlannerError('This session has no suggestion to rebook', 409);
  if (session.rebookedTo) throw new PlannerError('This session was already rebooked', 409);
  const people = await committedPeople(session, ctx, meId, new Map());
  const sessions = await activeSessionsInWindow(ctx);
  if (!suggestionWorks(session.suggestion, people, ctx, sessions, session._id)) {
    const fresh = findSuggestion({
      people, dates: ctx.bookableDates, slots: ctx.slots, rooms: ctx.rooms, size: people.length,
      extraWeekly: ctx.clubRoomBlocks, sessions, today: ctx.now.date, nowMinutes: ctx.now.minutes, ignoreSessionId: session._id
    });
    await StudySession.updateOne({ _id: session._id }, { $set: { suggestion: fresh } }, { timestamps: false });
    throw new PlannerError(fresh
      ? `That time is no longer free, so we found a new one: ${dateLabel(fresh.date)} ${fresh.startTime} in ${fresh.room}. Check it and rebook.`
      : 'That time is no longer free, and no other free time was found this week. Pick a new time above.', 409);
  }
  const withIds = session.participants.filter((p) => ['invited', 'accepted'].includes(p.status)).map((p) => String(p.user));
  const created = await book(meId, {
    courseId: session.course ? String(session.course) : null,
    withIds,
    date: session.suggestion.date,
    start: session.suggestion.startTime,
    room: session.suggestion.room
  }, { ctx });
  await StudySession.updateOne({ _id: session._id }, { $set: { rebookedTo: created.id } });
  return created;
}

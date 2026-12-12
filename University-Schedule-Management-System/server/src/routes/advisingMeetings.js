import { Router } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import { AdvisingMeeting } from '../models/AdvisingMeeting.js';
import { AdvisingMessage } from '../models/AdvisingMessage.js';
import { AdvisorGoogleAuth } from '../models/AdvisorGoogleAuth.js';
import { AdvisorHours } from '../models/AdvisorHours.js';
import { notifyUser } from '../services/notificationService.js';

const router = Router();

// ---------- settings ----------
const SLOT_MINUTES = 30;
const DEFAULT_HOURS = { openDays: [0, 2, 3], from: '08:00', to: '17:00' };
const ALL_DAY_HOURS = { openDays: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '24:00' };
const MAX_DAYS_AHEAD = 60;

// Why a time cannot be picked. Sent to the page so the grey hours can explain themselves accurately.
const REASON_TEXT = {
  past: 'This time has already passed.',
  'too-far': `Too far ahead: meetings can be booked up to ${MAX_DAYS_AHEAD} days ahead.`,
  taken: 'Already booked: another meeting is scheduled at this time.',
  outside: 'Outside the available meeting hours.',
  'not-workday': 'This day is not an office day.'
};

const SECRET = () => process.env.JWT_SECRET || 'supersecretkey123';
const TZ = () => process.env.UNIVERSITY_TIMEZONE || 'Africa/Cairo';
const FRONT = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const REDIRECT = () =>
  `${(process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')}/api/advising-meetings/google/callback`;
const STUDENT_ROLES = ['advising-student'];

const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const h = fn => (req, res, next) =>
  fn(req, res).catch(e => {
    if (e?.code === 11000) return res.status(409).json({ message: REASON_TEXT.taken, code: 'taken' });
    return e.status ? res.status(e.status).json({ message: e.message, code: e.code }) : next(e);
  });

// ---------- time helpers (the university time zone, DST-safe) ----------
function zoneParts(date) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return o;
}
const zoneOffset = t => {
  const p = zoneParts(new Date(t));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
};
// "2026-12-06" + "10:30" in the university time zone -> a real Date
function zonedToUtc(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess;
  for (let i = 0; i < 3; i++) t = guess - zoneOffset(t);
  return new Date(t);
}
const todayLocal = () => { const p = zoneParts(new Date()); return `${p.year}-${p.month}-${p.day}`; };
const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const weekday = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const toMin = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
const fmtMin = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const slotTimes = (from, to) => {
  const out = [];
  for (let m = toMin(from); m + SLOT_MINUTES <= toMin(to); m += SLOT_MINUTES) out.push(fmtMin(m));
  return out;
};
const hoursFor = async advisorId => {
  const doc = await AdvisorHours.findOne({ advisor: advisorId }).select('openDays from to').lean();
  if (!doc) return DEFAULT_HOURS;
  const openDays = [...new Set((doc.openDays || []).map(Number))].filter(d => d >= 0 && d <= 4);
  const fromMin = toMin(doc.from || '');
  const toMinValue = toMin(doc.to || '');
  return {
    openDays: openDays.length ? openDays : DEFAULT_HOURS.openDays,
    from: fromMin >= 480 && fromMin <= 990 ? doc.from : DEFAULT_HOURS.from,
    to: toMinValue >= 510 && toMinValue <= 1020 && toMinValue > fromMin ? doc.to : DEFAULT_HOURS.to
  };
};
const niceTime = d =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ(), weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));

function resolveSlot(date, time, hours = ALL_DAY_HOURS) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(time || ''))) {
    throw fail(400, 'Choose a day and a time.');
  }
  if (!hours.openDays.includes(weekday(date))) throw fail(400, REASON_TEXT['not-workday'], 'not-workday');
  const minute = toMin(time);
  if (minute < toMin(hours.from) || minute + SLOT_MINUTES > toMin(hours.to)) throw fail(400, REASON_TEXT.outside, 'outside');
  const start = zonedToUtc(date, time);
  const end = new Date(start.getTime() + SLOT_MINUTES * 60000);
  if (start.getTime() < Date.now()) throw fail(400, REASON_TEXT.past, 'past');
  if (start.getTime() > Date.now() + MAX_DAYS_AHEAD * 86400000) throw fail(400, REASON_TEXT['too-far'], 'too-far');
  return { start, end };
}

// A time is taken if ANY student already has a pending or accepted meeting there.
async function ensureFree(advisorId, start, end, exceptId, statuses = ['pending', 'accepted']) {
  const clash = await AdvisingMeeting.exists({
    advisor: advisorId, status: { $in: statuses }, startsAt: { $lt: end }, endsAt: { $gt: start },
    ...(exceptId ? { _id: { $ne: exceptId } } : {})
  });
  if (clash) throw fail(409, REASON_TEXT.taken, 'taken');
}

// ---------- Google (Calendar event with a Meet link) ----------
const googleReady = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const notConnected = msg => fail(409, msg || 'Connect your Google account before accepting meetings.', 'GOOGLE_NOT_CONNECTED');

async function accessTokenFor(advisorId) {
  if (!googleReady()) throw fail(503, 'Google Calendar is not set up on the server yet.');
  const rec = await AdvisorGoogleAuth.findOne({ advisor: advisorId });
  if (!rec) throw notConnected();
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: rec.refreshToken, grant_type: 'refresh_token'
    })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (d.error === 'invalid_grant') {
      await AdvisorGoogleAuth.deleteOne({ _id: rec._id });
      throw notConnected('Your Google connection expired. Please connect your Google account again.');
    }
    throw fail(502, 'Could not reach Google. Please try again.');
  }
  return d.access_token;
}

async function gcal(path, token, options = {}) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  });
  const data = await r.json().catch(() => ({}));
  const gone = options.method === 'DELETE' && [404, 410].includes(r.status);
  if (!r.ok && !gone) throw fail(502, data?.error?.message || 'Google Calendar request failed.');
  return data;
}

const timing = (start, end) => ({
  start: { dateTime: start.toISOString(), timeZone: TZ() },
  end: { dateTime: end.toISOString(), timeZone: TZ() }
});

// Creates the event (with a Meet link) or moves the existing one. Sets meetLink / googleEventId on the meeting.
async function syncGoogleEvent(meeting, start, end) {
  const token = await accessTokenFor(meeting.advisor);
  if (meeting.googleEventId) {
    await gcal(`/calendars/primary/events/${meeting.googleEventId}?sendUpdates=all`, token, {
      method: 'PATCH', body: JSON.stringify(timing(start, end))
    });
    return;
  }
  const student = await User.findById(meeting.student).select('name fullName email studentId').lean();
  const who = student?.fullName || student?.name || 'Student';
  const event = await gcal('/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', token, {
    method: 'POST',
    body: JSON.stringify({
      summary: `Advising meeting: ${who}`,
      description: `${meeting.description}\n\nStudent: ${who}${student?.studentId ? ` (${student.studentId})` : ''}`,
      ...timing(start, end),
      attendees: student?.email ? [{ email: student.email }] : [],
      conferenceData: { createRequest: { requestId: `${meeting._id}-${Date.now()}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } }
    })
  });
  const link = event.hangoutLink || event.conferenceData?.entryPoints?.find(e => e.entryPointType === 'video')?.uri;
  if (!link) throw fail(502, 'Google did not return a Meet link. Please try again.');
  meeting.googleEventId = event.id;
  meeting.meetLink = link;
}

async function removeGoogleEvent(meeting) {
  if (!meeting.googleEventId) return;
  try {
    const token = await accessTokenFor(meeting.advisor);
    await gcal(`/calendars/primary/events/${meeting.googleEventId}?sendUpdates=all`, token, { method: 'DELETE' });
  } catch (e) {
    console.error('Could not remove the Google event:', e.message);
  }
}

// ---------- notifications (never break the request) ----------
async function tell(recipient, title, message) {
  try {
    await notifyUser(recipient, { type: 'advising-meeting', title, message });
  } catch (e) {
    console.error('Advising meeting notification failed:', e.message);
  }
}

// ---------- Google connect (public callback, so it comes BEFORE protect) ----------
const donePage = (ok, text) => `<!doctype html><meta charset="utf-8"><title>Google Calendar</title>
<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0">
<p style="max-width:28rem;text-align:center;line-height:1.5">${text}<br>You can close this window.</p>
<script>try{window.opener&&window.opener.postMessage({type:'advising-meet-google',ok:${ok}},'${FRONT()}')}catch(e){}setTimeout(function(){window.close()},1200)</script></body>`;

router.get('/google/callback', async (req, res) => {
  try {
    const { code, state, error } = req.query;
    if (error) return res.status(200).send(donePage(false, 'Google access was not granted.'));
    const payload = jwt.verify(String(state || ''), SECRET());
    if (payload.purpose !== 'advising-meet') throw new Error('Wrong state');
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code || ''), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: REDIRECT(), grant_type: 'authorization_code'
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.refresh_token) throw new Error(d.error_description || 'No refresh token returned');
    await AdvisorGoogleAuth.findOneAndUpdate({ advisor: payload.uid }, { refreshToken: d.refresh_token }, { upsert: true, new: true });
    res.status(200).send(donePage(true, 'Google Calendar is connected.'));
  } catch (e) {
    console.error('Advising meeting Google callback failed:', e.message);
    res.status(200).send(donePage(false, 'We could not connect Google. Please try again.'));
  }
});

// ---------- everything below needs a signed-in, active user ----------
router.use(protect, async (req, res, next) => {
  try {
    const me = await User.findById(req.user.id).select('name fullName email role assignedAdvisor advisor isActive');
    if (!me || me.isActive === false) return res.status(403).json({ message: 'Account not available.' });
    req.me = me;
    req.role = String(me.role || '').replace(/_/g, '-');
    next();
  } catch (e) { next(e); }
});
const only = (...roles) => (req, res, next) =>
  roles.includes(req.role) ? next() : res.status(403).json({ message: 'This page is not available for your role.' });

const person = 'name fullName email studentId';
const present = id => AdvisingMeeting.findById(id).populate('student', person).populate('advisor', person).lean();

// ----- Google status / connect / disconnect (advisor) -----
router.get('/google/status', only('advisor'), h(async (req, res) => {
  res.json({ configured: googleReady(), connected: Boolean(await AdvisorGoogleAuth.exists({ advisor: req.me._id })) });
}));

router.get('/google/connect', only('advisor'), h(async (req, res) => {
  if (!googleReady()) throw fail(503, 'Google Calendar is not set up on the server yet.');
  const state = jwt.sign({ uid: String(req.me._id), purpose: 'advising-meet' }, SECRET(), { expiresIn: '30m' });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: REDIRECT(), response_type: 'code',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    access_type: 'offline', prompt: 'consent', state
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
}));

router.delete('/google', only('advisor'), h(async (req, res) => {
  await AdvisorGoogleAuth.deleteOne({ advisor: req.me._id });
  res.json({ connected: false });
}));

// ----- days and times that are still free (taken times and full days are left out) -----
// Response keeps `days` (free times only) and ALSO says why every other time is unavailable:
//   //   reasons: { '2026-12-09': { '12:30': 'taken' } }
//   reasonText: { taken: '...', ... }    rules: { firstSlot, lastSlotEnd, ... }
router.get('/availability', h(async (req, res) => {
  const isAdvisor = req.role === 'advisor';
  const advisorId = isAdvisor ? req.me._id : (req.me.assignedAdvisor || req.me.advisor);
  if (!advisorId) throw fail(409, 'You do not have an advisor assigned yet.');
  const hours = isAdvisor ? ALL_DAY_HOURS : await hoursFor(advisorId);
  const times = slotTimes(hours.from, hours.to);
  const now = Date.now();
  const latest = now + MAX_DAYS_AHEAD * 86400000;
  const today = todayLocal();
  const winStart = zonedToUtc(today, times[0]);
  const winEnd = new Date(zonedToUtc(addDays(today, MAX_DAYS_AHEAD), times[times.length - 1]).getTime() + SLOT_MINUTES * 60000);
  const exclude = mongoose.isValidObjectId(req.query.exclude) ? req.query.exclude : null;
  const taken = await AdvisingMeeting.find({
    advisor: advisorId, status: { $in: ['pending', 'accepted'] }, startsAt: { $lt: winEnd }, endsAt: { $gt: winStart },
    ...(exclude ? { _id: { $ne: exclude } } : {})
  }).select('startsAt endsAt').lean();

  const whyNot = (s0, e0) => {
    if (s0.getTime() < now) return 'past';
    if (s0.getTime() > latest) return 'too-far';
    if (taken.some(m => m.startsAt < e0 && m.endsAt > s0)) return 'taken';
    return null;
  };

  const days = [];
  const reasons = {};
  for (let i = 0; i <= MAX_DAYS_AHEAD; i++) {
    const date = addDays(today, i);
    if (!hours.openDays.includes(weekday(date))) continue;
    const free = [];
    const blocked = {};
    for (const time of times) {
      const s0 = zonedToUtc(date, time);
      const e0 = new Date(s0.getTime() + SLOT_MINUTES * 60000);
      const why = whyNot(s0, e0);
      if (why) blocked[time] = why; else free.push(time);
    }
    if (free.length) days.push({ date, times: free });
    if (Object.keys(blocked).length) reasons[date] = blocked;
  }
  res.json({
    timezone: TZ(), days, reasons, reasonText: REASON_TEXT,
    rules: {
      firstSlot: hours.from, lastSlotEnd: hours.to, slotMinutes: SLOT_MINUTES,
      leadHours: 0, maxDaysAhead: MAX_DAYS_AHEAD, workDays: hours.openDays
    }
  });
}));

// ----- coordinator: every meeting request of one student, with all details -----
const displayStatus = m => {
  if (m.status === 'accepted') {
    if (new Date(m.endsAt) < new Date()) return 'held';          // accepted and the time has passed
    if (m.rescheduledByAdvisor) return 'rescheduled';            // accepted at a time the advisor changed
  }
  return m.status; // pending, accepted, rejected, cancelled
};

router.get('/coordinator/student/:student', only('coordinator'), h(async (req, res) => {
  const ref = req.params.student;
  const student = mongoose.isValidObjectId(ref)
    ? await User.findById(ref).select(`${person} assignedAdvisor advisor`).lean()
    : await User.findOne({ studentId: ref }).select(`${person} assignedAdvisor advisor`).lean();
  if (!student) throw fail(404, 'Student not found.');

  const meetings = await AdvisingMeeting.find({ student: student._id })
    .sort({ startsAt: -1 }).limit(300)
    .populate('advisor', person).lean();

  const advisorId = student.assignedAdvisor || student.advisor;
  const advisor = advisorId ? await User.findById(advisorId).select(person).lean() : null;

  res.json({
    student, advisor, timezone: TZ(),
    meetings: meetings.map(({ googleEventId, meetLink, ...m }) => ({ ...m, displayStatus: displayStatus(m) }))
  });
}));

// ----- list -----
router.get('/', only('advisor', ...STUDENT_ROLES), h(async (req, res) => {
  const mine = req.role === 'advisor' ? { advisor: req.me._id } : { student: req.me._id };
  const meetings = await AdvisingMeeting.find(mine).sort({ startsAt: -1 }).limit(300)
    .populate('student', person).populate('advisor', person).lean();
  const out = { meetings, timezone: TZ(), today: todayLocal(), maxDate: addDays(todayLocal(), MAX_DAYS_AHEAD), slotMinutes: SLOT_MINUTES };
  if (req.role === 'advisor') {
    out.google = { configured: googleReady(), connected: Boolean(await AdvisorGoogleAuth.exists({ advisor: req.me._id })) };
  } else {
    const advisorId = req.me.assignedAdvisor || req.me.advisor;
    out.advisor = advisorId ? await User.findById(advisorId).select('name fullName email').lean() : null;
  }
  res.json(out);
}));

// ----- student: request a meeting -----
router.post('/', only(...STUDENT_ROLES), h(async (req, res) => {
  const advisorId = req.me.assignedAdvisor || req.me.advisor;
  if (!advisorId) throw fail(409, 'You do not have an advisor assigned yet.');
  const description = String(req.body?.description || '').trim();
  if (description.length < 5) throw fail(400, 'Please write a few words about what the meeting is for.');
  if (description.length > 1000) throw fail(400, 'The description is too long (1000 characters at most).');
  const hours = await hoursFor(advisorId);
  const { start, end } = resolveSlot(req.body?.date, req.body?.time, hours);
  await ensureFree(advisorId, start, end);
  const duplicate = await AdvisingMeeting.exists({ student: req.me._id, status: { $in: ['pending', 'accepted'] }, startsAt: { $lt: end }, endsAt: { $gt: start } });
  if (duplicate) throw fail(409, 'You already have a meeting request at that time.');
  const meeting = await AdvisingMeeting.create({
    student: req.me._id, advisor: advisorId, description, requestedStart: start, startsAt: start, endsAt: end
  });
  await AdvisingMessage.create({ student: req.me._id, advisor: advisorId, sender: 'student', kind: 'meeting', text: description, meeting: meeting._id });
  await tell(advisorId, 'New meeting request',
    `${req.me.fullName || req.me.name} asked for an online meeting on ${niceTime(start)}.`);
  res.status(201).json({ meeting: await present(meeting._id) });
}));

// ----- advisor helpers -----
async function ownMeeting(req, allowed) {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid meeting.');
  const m = await AdvisingMeeting.findOne({ _id: req.params.id, advisor: req.me._id });
  if (!m) throw fail(404, 'Meeting not found.');
  if (!allowed.includes(m.status)) throw fail(409, `This meeting is already ${m.status}.`);
  return m;
}
const noteOf = body => String(body?.note || '').trim().slice(0, 500);

router.patch('/:id/accept', only('advisor'), h(async (req, res) => {
  const m = await ownMeeting(req, ['pending']);
  if (m.reschedule?.status === 'proposed') throw fail(409, 'Wait for the student to respond to the proposed time.');
  if (m.startsAt.getTime() < Date.now()) throw fail(409, 'This requested time has already passed. Suggest a new time instead.', 'past');
  await ensureFree(m.advisor, m.startsAt, m.endsAt, m._id, ['accepted']);
  await syncGoogleEvent(m, m.startsAt, m.endsAt);
  Object.assign(m, { status: 'accepted', decidedAt: new Date(), advisorNote: noteOf(req.body), rescheduledByAdvisor: false });
  await m.save();
  await tell(m.student, 'Meeting accepted', `Your meeting on ${niceTime(m.startsAt)} was accepted. The Google Meet link is on the Advising meeting page.`);
  res.json({ meeting: await present(m._id) });
}));

router.patch('/:id/reject', only('advisor'), h(async (req, res) => {
  const m = await ownMeeting(req, ['pending']);
  if (m.reschedule?.status === 'proposed') throw fail(409, 'Wait for the student to respond to the proposed time.');
  Object.assign(m, { status: 'rejected', decidedAt: new Date(), advisorNote: noteOf(req.body) });
  await m.save();
  await tell(m.student, 'Meeting declined', `Your meeting request for ${niceTime(m.startsAt)} was declined.${m.advisorNote ? ` Note: ${m.advisorNote}` : ''}`);
  res.json({ meeting: await present(m._id) });
}));

// Student cancels their own, or the advisor cancels an accepted one.
router.patch('/:id/cancel', only('advisor', ...STUDENT_ROLES), h(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid meeting.');
  const isAdvisor = req.role === 'advisor';
  const m = await AdvisingMeeting.findOne({ _id: req.params.id, [isAdvisor ? 'advisor' : 'student']: req.me._id });
  if (!m) throw fail(404, 'Meeting not found.');
  if (!['pending', 'accepted'].includes(m.status)) throw fail(409, `This meeting is already ${m.status}.`);
  if (isAdvisor && m.status !== 'accepted') throw fail(409, 'Reject a pending request instead of cancelling it.');
  if (!isAdvisor && m.reschedule?.status === 'proposed') throw fail(409, 'Respond to the proposed meeting time before cancelling this request.');
  await removeGoogleEvent(m);
  Object.assign(m, { status: 'cancelled', cancelledBy: isAdvisor ? 'advisor' : 'student', decidedAt: new Date(), meetLink: null, googleEventId: null });
  if (isAdvisor) {
    m.advisorNote = noteOf(req.body);
    m.reschedule = undefined;
  }
  await m.save();
  await tell(isAdvisor ? m.student : m.advisor, 'Meeting cancelled',
    `${isAdvisor ? 'Your advisor' : (req.me.fullName || req.me.name)} cancelled the meeting on ${niceTime(m.startsAt)}.`);
  res.json({ meeting: await present(m._id) });
}));

// Offer a new time for a pending request or an advisor-cancelled meeting. The student confirms it in chat.
router.patch('/:id/propose', only('advisor'), h(async (req, res) => {
  const m = await ownMeeting(req, ['pending', 'cancelled']);
  const pendingRequest = m.status === 'pending';
  if (!pendingRequest && m.cancelledBy !== 'advisor') throw fail(409, 'Only a pending request or an advisor-cancelled meeting can be offered a new time.');
  if (pendingRequest && m.reschedule?.status === 'proposed') throw fail(409, 'A proposed time is already waiting for the student.');
  const { start, end } = resolveSlot(req.body?.date, req.body?.time);
  await ensureFree(m.advisor, start, end, m._id);

  const note = noteOf(req.body);
  const now = new Date();
  m.reschedule = { status: 'proposed', pendingRequest, startsAt: start, endsAt: end, note, proposedAt: now, respondedAt: null, newMeeting: null };
  await m.save();

  await AdvisingMessage.findOneAndUpdate(
    { meeting: m._id, kind: 'reschedule' },
    {
      $set: {
        student: m.student, advisor: m.advisor, sender: 'advisor', kind: 'reschedule',
        text: note, readAt: null, createdAt: now,
        reschedule: {
          meetingId: m._id, oldStartsAt: m.startsAt, oldEndsAt: m.endsAt,
          startsAt: start, endsAt: end, pendingRequest, status: 'proposed'
        }
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await tell(m.student, 'New advising meeting time',
    `Your advisor suggested ${niceTime(start)} for your meeting. Please accept or reject it in chat.`);
  res.json({ meeting: await present(m._id) });
}));

// The student accepts or declines the advisor's latest proposed time.
router.patch('/:id/proposal/:action', only(...STUDENT_ROLES), h(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid meeting.');
  if (!['accept', 'decline'].includes(req.params.action)) throw fail(400, 'Choose accept or decline.');
  const m = await AdvisingMeeting.findOne({ _id: req.params.id, student: req.me._id });
  if (!m) throw fail(404, 'Meeting not found.');
  const pendingRequest = m.status === 'pending' && m.reschedule?.pendingRequest;
  const cancelledByAdvisor = m.status === 'cancelled' && m.cancelledBy === 'advisor';
  if ((!pendingRequest && !cancelledByAdvisor) || m.reschedule?.status !== 'proposed') {
    throw fail(409, 'There is no new time waiting for your response.');
  }

  const now = new Date();
  const accepted = req.params.action === 'accept';
  if (accepted) {
    const start = m.reschedule.startsAt;
    const end = m.reschedule.endsAt;
    if (!start || !end || start.getTime() <= now.getTime()) {
      throw fail(409, 'This offered time has passed. Ask your advisor to suggest another time.', 'past');
    }
    await ensureFree(m.advisor, start, end, m._id);
    await syncGoogleEvent(m, start, end);
    Object.assign(m, {
      startsAt: start, endsAt: end, status: 'accepted', cancelledBy: null,
      decidedAt: now, advisorNote: m.reschedule.note || '', rescheduledByAdvisor: true
    });
  }
  m.reschedule.status = accepted ? 'accepted' : 'declined';
  m.reschedule.respondedAt = now;
  if (accepted) m.reschedule.newMeeting = m._id;
  await m.save();

  await AdvisingMessage.updateOne(
    { meeting: m._id, kind: 'reschedule' },
    { $set: { 'reschedule.status': m.reschedule.status } }
  );
  await tell(m.advisor, accepted ? 'New advising time accepted' : 'New advising time declined',
    accepted
      ? `The student accepted the meeting time for ${niceTime(m.startsAt)}.`
      : 'The student declined the proposed meeting time.');
  res.json({ meeting: await present(m._id) });
}));

// ----- chat between a student and their advisor -----
async function chatPeer(req) {
  if (req.role === 'advisor') {
    const sid = req.query.student || req.body?.student;
    if (!mongoose.isValidObjectId(sid)) throw fail(400, 'Choose a student.');
    const st = await User.findById(sid).select('assignedAdvisor advisor');
    if (!st || String(st.assignedAdvisor || st.advisor || '') !== String(req.me._id)) throw fail(403, 'This student is not assigned to you.');
    return { studentId: st._id, advisorId: req.me._id, me: 'advisor', other: 'student' };
  }
  const advisorId = req.me.assignedAdvisor || req.me.advisor;
  if (!advisorId) throw fail(409, 'You do not have an advisor assigned yet.');
  return { studentId: req.me._id, advisorId, me: 'student', other: 'advisor' };
}

router.get('/chat/threads', only('advisor'), h(async (req, res) => {
  const students = await User.find({
    // Same rule as chatPeer: assignedAdvisor decides; the old advisor field only counts when it is empty.
    $or: [{ assignedAdvisor: req.me._id }, { assignedAdvisor: { $in: [null] }, advisor: req.me._id }],
    role: { $in: ['advising_student', 'advising-student'] }, isActive: { $ne: false }
  }).select('name fullName email studentId').lean();
  const stats = await AdvisingMessage.aggregate([
    { $match: { advisor: req.me._id, student: { $in: students.map(s => s._id) } } },
    { $sort: { createdAt: 1 } },
    { $group: { _id: '$student', last: { $last: '$$ROOT' }, unread: { $sum: { $cond: [{ $and: [{ $eq: ['$sender', 'student'] }, { $eq: [{ $ifNull: ['$readAt', null] }, null] }] }, 1, 0] } } } }
  ]);
  const byId = new Map(stats.map(x => [String(x._id), x]));
  const threads = students.map(student => {
    const x = byId.get(String(student._id));
    return { student, unread: x?.unread || 0, last: x ? { text: x.last.text, kind: x.last.kind, sender: x.last.sender, createdAt: x.last.createdAt } : null };
  }).sort((a, b) => (b.last ? +new Date(b.last.createdAt) : 0) - (a.last ? +new Date(a.last.createdAt) : 0)
    || personSort(a.student).localeCompare(personSort(b.student)));
  res.json({ threads });
}));
const personSort = p => String(p.fullName || p.name || '');

router.get('/chat', only('advisor', ...STUDENT_ROLES), h(async (req, res) => {
  const { studentId, advisorId, other } = await chatPeer(req);
  const found = await AdvisingMessage.find({ student: studentId, advisor: advisorId })
    .sort({ createdAt: -1 }).limit(200)
    .populate({ path: 'meeting', select: 'status startsAt endsAt meetLink advisorNote rescheduledByAdvisor requestedStart' }).lean();
  await AdvisingMessage.updateMany({ student: studentId, advisor: advisorId, sender: other, readAt: null }, { readAt: new Date() });
  res.json({ messages: found.reverse() });
}));

router.post('/chat', only('advisor', ...STUDENT_ROLES), h(async (req, res) => {
  const { studentId, advisorId, me } = await chatPeer(req);
  const text = String(req.body?.text || '').trim();
  if (!text) throw fail(400, 'Write a message first.');
  if (text.length > 1000) throw fail(400, 'The message is too long (1000 characters at most).');
  const message = await AdvisingMessage.create({ student: studentId, advisor: advisorId, sender: me, kind: 'text', text });
  await tell(me === 'student' ? advisorId : studentId, 'New message',
    `${req.me.fullName || req.me.name}: ${text.length > 80 ? `${text.slice(0, 80)}...` : text}`);
  res.status(201).json({ message });
}));

export default router;
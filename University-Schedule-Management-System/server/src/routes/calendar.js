import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import { Term } from '../models/Term.js';
import { buildWeeklySchedule } from '../controllers/weeklyScheduleController.js';

const router = Router();
const SECRET = () => process.env.JWT_SECRET || 'supersecretkey123';
const TZ = () => process.env.UNIVERSITY_TIMEZONE || 'Africa/Cairo';
const FRONT = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const REDIRECT = () =>
  `${(process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')}/api/calendar/callback`;
const STUDENTS = ['normal-student', 'normal_student', 'advising_student', 'advising-student'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86400000;

const localDate = (d) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
const ms = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const cap = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase());

// Teaching period running now, otherwise the next one.
async function pickTerm() {
  const now = new Date();
  return (await Term.findOne({ teachingStart: { $lte: now }, teachingEnd: { $gte: now } }).lean())
    || Term.findOne({ teachingStart: { $gt: now } }).sort({ teachingStart: 1 }).lean();
}

// One weekly recurring Google event per session (course code+name, slot type, time, room, instructor).
function buildEvents(week, term, uid) {
  const start = ms(localDate(term.teachingStart));
  const end = ms(localDate(term.teachingEnd));
  const out = [];
  for (const { day, sessions } of week) {
    const idx = DAYS.indexOf(day);
    if (idx < 0) continue;
    const first = start + ((idx - new Date(start).getUTCDay() + 7) % 7) * DAY_MS;
    if (first > end) continue;
    const count = Math.floor((end - first) / (7 * DAY_MS)) + 1;
    for (const s of sessions) {
      const name = [s.courseCode, s.courseName].filter(Boolean).join(' ');
      const type = cap(s.type);
      out.push({
        summary: `${name} - ${type}`,
        location: s.room || undefined,
        description: [
          `Course: ${[s.courseCode, s.courseName].filter(Boolean).join(' - ')}`,
          `Slot type: ${type}${s.groupNumber ? ` (group ${s.groupNumber})` : ''}`,
          `Time: ${s.startTime} - ${s.endTime}`,
          `Room: ${s.room || 'TBA'}`,
          s.instructor ? `Instructor: ${s.instructor}` : null
        ].filter(Boolean).join('\n'),
        start: { dateTime: `${iso(first)}T${s.startTime}:00`, timeZone: TZ() },
        end: { dateTime: `${iso(first)}T${s.endTime}:00`, timeZone: TZ() },
        recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${count}`],
        extendedProperties: { private: { ussmStudent: uid } } // lets a re-sync replace old events
      });
    }
  }
  return out;
}

async function google(path, token, options = {}) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok && ![404, 410].includes(r.status)) throw new Error(data?.error?.message || 'Google Calendar request failed');
  return data;
}

// Step 1: the page asks for the Google link (needs the login header, so it is a fetch, not a plain link).
router.get('/connect', protect, async (req, res, next) => {
  try {
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(503).json({ message: 'Google Calendar is not set up on the server yet.' });
    }
    const user = await User.findById(req.user.id).select('role');
    if (!user || !STUDENTS.includes(user.role)) {
      return res.status(403).json({ message: 'Only students can sync a schedule to a calendar.' });
    }
    // Check readiness BEFORE sending the student to Google (not needed for removing).
    if (req.query.action !== 'remove') {
      const uid = String(user._id);
      const { status, body } = await buildWeeklySchedule({ params: { studentId: uid }, user: { id: uid }, query: {} });
      if (status !== 200 || !body.available || !['processed', 'processed-standard'].includes(body.scheduleKind)) {
        return res.status(409).json({ message: 'Your schedule has not been processed yet, so it cannot be synchronized.' });
      }
      if (!(await pickTerm())) {
        return res.status(409).json({ message: 'No teaching period is defined yet, so the schedule cannot be synchronized.' });
      }
    }
    const state = jwt.sign({ uid: String(user._id), action: req.query.action === 'remove' ? 'remove' : 'sync' }, SECRET(), { expiresIn: '10m' });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: REDIRECT(),
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar.events',
      state
    });
    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  } catch (err) { next(err); }
});

// Step 2: Google sends the browser back here after the student approves.
router.get('/callback', async (req, res) => {
  const back = (p) => res.redirect(`${FRONT()}/?${new URLSearchParams(p)}`);
  let token;
  try {
    if (req.query.error) return back({ calendar: 'denied' });
    const { uid, action } = jwt.verify(String(req.query.state || ''), SECRET());

    const t = await (await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code || ''),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: REDIRECT(),
        grant_type: 'authorization_code'
      })
    })).json();
    token = t.access_token;
    if (!token) return back({ calendar: 'error' });

    // Remove only: delete the events this app added earlier, then stop.
    if (action === 'remove') {
      const mine = await google(`/calendars/primary/events?privateExtendedProperty=ussmStudent%3D${uid}&maxResults=250`, token);
      for (const e of mine.items || []) await google(`/calendars/primary/events/${e.id}`, token, { method: 'DELETE' });
      return back({ calendar: 'removed', count: (mine.items || []).length });
    }

    // The same processed schedule the student sees in "My weekly schedule".
    const { status, body } = await buildWeeklySchedule({ params: { studentId: uid }, user: { id: uid }, query: {} });
    if (status !== 200 || !body.available || !['processed', 'processed-standard'].includes(body.scheduleKind)) {
      return back({ calendar: 'not-ready' });
    }
    const term = await pickTerm();
    if (!term) return back({ calendar: 'no-term' });
    const events = buildEvents(body.week, term, uid);
    if (!events.length) return back({ calendar: 'not-ready' });

    // Replace events from an earlier sync, then add the new ones.
    const old = await google(`/calendars/primary/events?privateExtendedProperty=ussmStudent%3D${uid}&maxResults=250`, token);
    for (const e of old.items || []) await google(`/calendars/primary/events/${e.id}`, token, { method: 'DELETE' });
    for (const e of events) {
      const r = await google('/calendars/primary/events', token, { method: 'POST', body: JSON.stringify(e) });
      if (!r.id) throw new Error('Event was not created');
    }
    back({ calendar: 'synced', count: events.length });
  } catch (err) {
    console.error('Calendar sync failed:', err.message);
    back({ calendar: 'error' });
  } finally {
    // Nothing is kept: the temporary access is cancelled right away.
    if (token) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
  }
});

export default router;
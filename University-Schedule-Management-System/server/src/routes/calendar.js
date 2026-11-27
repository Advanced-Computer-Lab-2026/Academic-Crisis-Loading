import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import { Term } from '../models/Term.js';
import { buildWeeklySchedule } from '../controllers/weeklyScheduleController.js';

// "Connect Google Calendar" = the normal Google approval screen.
// Flow: click Connect -> Google asks permission -> we add the processed schedule as weekly
// recurring events -> done. No token is shown, saved or kept: the temporary access is used
// once and revoked. No calendar password is ever requested.

const router = Router();
const SECRET = () => process.env.JWT_SECRET || 'supersecretkey123';
const TZ = () => process.env.UNIVERSITY_TIMEZONE || 'Africa/Cairo';
const FRONT = () => (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const REDIRECT = () =>
  `${(process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')}/api/calendar/callback`;
const STUDENTS = ['normal-student', 'normal_student', 'advising_student', 'advising-student'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86400000;
const PROVIDERS = ['google', 'outlook'];

async function setCalendarConnection(userId, provider, connected) {
  if (!PROVIDERS.includes(provider)) throw new Error('Unsupported calendar provider');
  const result = await User.updateOne(
    { _id: userId },
    { $set: { [`calendarConnections.${provider}`]: connected } }
  );
  if (result.matchedCount !== 1) throw new Error('Student account no longer exists');
}

// How long the student has to finish the Google / Microsoft login after clicking Connect.
const STATE_TTL = '30m';

// Checks the OAuth "state" we signed in /connect. Never throws: returns { payload } on success,
// or { error } ('expired' when the login page was open too long, otherwise 'error').
function verifyState(raw) {
  try {
    return { payload: jwt.verify(String(raw || ''), SECRET()) };
  } catch (e) {
    console.warn('Calendar state invalid:', e.name);
    return { error: e.name === 'TokenExpiredError' ? 'expired' : 'error' };
  }
}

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
// Calendar cells show the title, the time and the location, so the short facts come first and everything is visible
// without opening the event: title = "CODE · Type · Name", location = "Room · Instructor: Name". The description repeats all of it.
export function buildEvents(week, term, uid) {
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
      const type = cap(s.type);
      out.push({
        summary: [s.courseCode, type, s.courseName].filter(Boolean).join(' · '),
        instructor: s.instructor || '',
        location: [s.room || 'Room TBA', s.instructor ? `Instructor: ${s.instructor}` : null].filter(Boolean).join(' · '),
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

router.get('/status', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('role calendarConnections');
    if (!user || !STUDENTS.includes(user.role)) {
      return res.status(403).json({ message: 'Only students can view calendar sync status.' });
    }
    res.json({
      connections: {
        google: Boolean(user.calendarConnections?.google),
        outlook: Boolean(user.calendarConnections?.outlook)
      }
    });
  } catch (err) { next(err); }
});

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
    const state = jwt.sign({ uid: String(user._id), action: req.query.action === 'remove' ? 'remove' : 'sync' }, SECRET(), { expiresIn: STATE_TTL });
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
    const st = verifyState(req.query.state);
    if (st.error) return back({ calendar: st.error });
    const { uid, action } = st.payload;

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
      await setCalendarConnection(uid, 'google', false);
      return back({ calendar: 'removed', count: (mine.items || []).length, provider: 'google' });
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
    await setCalendarConnection(uid, 'google', true);
    back({ calendar: 'synced', count: events.length, provider: 'google' });
  } catch (err) {
    console.error('Calendar sync failed:', err.message);
    back({ calendar: 'error' });
  } finally {
    // Nothing is kept: the temporary access is cancelled right away.
    if (token) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
  }
});

// ---------------------------------------------------------------------------
// Outlook Calendar (Microsoft Graph) - same flow as Google above.
// Events are tagged with a category so a re-sync / remove only touches ours.
// ---------------------------------------------------------------------------
const MS_REDIRECT = () =>
  `${(process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '')}/api/calendar/outlook/callback`;
const MS_AUTH = () => `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT || 'common'}/oauth2/v2.0`;
const msZone = () => (TZ() === 'Africa/Cairo' ? 'Egypt Standard Time' : TZ());
const tagOf = (uid) => `USSM-${uid}`;

async function graph(path, token, options = {}) {
  const url = path.startsWith('http') ? path : `https://graph.microsoft.com/v1.0${path}`;
  const r = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 404) throw new Error(data?.error?.message || 'Outlook Calendar request failed');
  return data;
}

// Google-style event -> Outlook weekly recurring event.
export function toOutlook(e, uid) {
  const date = e.start.dateTime.slice(0, 10);
  return {
    subject: e.summary, // the instructor is already in the location
    location: e.location ? { displayName: e.location } : undefined,
    body: { contentType: 'text', content: e.description },
    start: { dateTime: e.start.dateTime, timeZone: msZone() },
    end: { dateTime: e.end.dateTime, timeZone: msZone() },
    recurrence: {
      pattern: { type: 'weekly', interval: 1, daysOfWeek: [DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()].toLowerCase()] },
      range: { type: 'numbered', startDate: date, numberOfOccurrences: Number(/COUNT=(\d+)/.exec(e.recurrence[0])[1]) }
    },
    categories: [tagOf(uid)]
  };
}

async function deleteOldOutlook(token, uid) {
  let url = `/me/events?$filter=${encodeURIComponent(`categories/any(c:c eq '${tagOf(uid)}')`)}&$select=id&$top=100`;
  let n = 0;
  while (url) {
    const page = await graph(url, token);
    for (const e of page.value || []) { await graph(`/me/events/${e.id}`, token, { method: 'DELETE' }); n += 1; }
    url = page['@odata.nextLink'];
  }
  return n;
}

// Returns a message if the schedule cannot be synced yet, otherwise null.
async function notReadyMessage(uid) {
  const { status, body } = await buildWeeklySchedule({ params: { studentId: uid }, user: { id: uid }, query: {} });
  if (status !== 200 || !body.available || !['processed', 'processed-standard'].includes(body.scheduleKind)) {
    return 'Your schedule has not been processed yet, so it cannot be synchronized.';
  }
  if (!(await pickTerm())) return 'No teaching period is defined yet, so the schedule cannot be synchronized.';
  return null;
}

router.get('/outlook/connect', protect, async (req, res, next) => {
  try {
    if (!process.env.MICROSOFT_CLIENT_ID || !process.env.MICROSOFT_CLIENT_SECRET) {
      return res.status(503).json({ message: 'Outlook Calendar is not set up on the server yet.' });
    }
    const user = await User.findById(req.user.id).select('role');
    if (!user || !STUDENTS.includes(user.role)) {
      return res.status(403).json({ message: 'Only students can sync a schedule to a calendar.' });
    }
    const action = req.query.action === 'remove' ? 'remove' : 'sync';
    if (action === 'sync') {
      const msg = await notReadyMessage(String(user._id));
      if (msg) return res.status(409).json({ message: msg });
    }
    const state = jwt.sign({ uid: String(user._id), action }, SECRET(), { expiresIn: STATE_TTL });
    const params = new URLSearchParams({
      client_id: process.env.MICROSOFT_CLIENT_ID,
      response_type: 'code',
      redirect_uri: MS_REDIRECT(),
      response_mode: 'query',
      scope: 'Calendars.ReadWrite',
      state
    });
    res.json({ url: `${MS_AUTH()}/authorize?${params}` });
  } catch (err) { next(err); }
});

router.get('/outlook/callback', async (req, res) => {
  const back = (p) => res.redirect(`${FRONT()}/?${new URLSearchParams({ ...p, provider: 'outlook' })}`);
  try {
    if (req.query.error) return back({ calendar: 'denied' });
    const st = verifyState(req.query.state);
    if (st.error) return back({ calendar: st.error });
    const { uid, action } = st.payload;

    const t = await (await fetch(`${MS_AUTH()}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(req.query.code || ''),
        client_id: process.env.MICROSOFT_CLIENT_ID,
        client_secret: process.env.MICROSOFT_CLIENT_SECRET,
        redirect_uri: MS_REDIRECT(),
        grant_type: 'authorization_code',
        scope: 'Calendars.ReadWrite'
      })
    })).json();
    const token = t.access_token;
    if (!token) {
      console.warn('Outlook token exchange failed:', t.error, t.error_description);
      return back({ calendar: 'error' });
    }

    if (action === 'remove') {
      const count = await deleteOldOutlook(token, uid);
      await setCalendarConnection(uid, 'outlook', false);
      return back({ calendar: 'removed', count });
    }

    const msg = await notReadyMessage(uid);
    if (msg) return back({ calendar: msg.startsWith('No teaching') ? 'no-term' : 'not-ready' });
    const { body } = await buildWeeklySchedule({ params: { studentId: uid }, user: { id: uid }, query: {} });
    const events = buildEvents(body.week, await pickTerm(), uid);
    if (!events.length) return back({ calendar: 'not-ready' });

    await deleteOldOutlook(token, uid);
    for (const e of events) {
      const r = await graph('/me/events', token, { method: 'POST', body: JSON.stringify(toOutlook(e, uid)) });
      if (!r.id) throw new Error('Event was not created');
    }
    await setCalendarConnection(uid, 'outlook', true);
    back({ calendar: 'synced', count: events.length });
  } catch (err) {
    console.error('Outlook sync failed:', err.message);
    back({ calendar: 'error' });
  }
});

export default router;
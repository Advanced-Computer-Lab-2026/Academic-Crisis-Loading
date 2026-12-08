import Joi from 'joi';
import { Club, CLUB_DAYS } from '../models/Club.js';
import { ClubSchedule } from '../models/ClubSchedule.js';
import { ClubApplication } from '../models/ClubApplication.js';
import { notifyUser } from '../services/notificationService.js';
import { removeCvFile } from '../services/clubUploads.js';
import { validateSessions } from '../services/clubMatching.js';
import { buildClubEventsPdf } from '../services/clubEventsPdf.js';
import {
  isPastTerm, isCalendarDateInPast, PAST_CLUB_PUBLISH_MESSAGE, PAST_CLUBS_UNAVAILABLE_MESSAGE, PAST_CLUB_SCHEDULE_MESSAGE
} from '../utils/clubTermStatus.js';
import { tracksMissingSessions } from '../utils/clubScheduleValidation.js';
import {
  isId, roleOf, userId, resolveTerm, presentTerm, termName, presentClub, presentSchedule,
  memberCounts, pendingCounts, safely, notifyAdministrators, loadClub
} from '../services/clubHelpers.js';

const TIME = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).messages({
  'string.pattern.base': 'Times must be in HH:MM format (24 hours)'
});

const sessionSchema = Joi.object({
  day: Joi.string().valid(...CLUB_DAYS).required().messages({
    'any.only': 'Clubs can meet from Saturday to Thursday only (Friday is a day off)'
  }),
  startTime: TIME.required(),
  endTime: TIME.required(),
  location: Joi.string().trim().allow('').max(100).default('')
});

const trackSessionsSchema = Joi.object({
  trackId: Joi.string().hex().length(24).allow(null),
  sessions: Joi.array().items(sessionSchema).max(6).default([])
});

const eventSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required(),
  date: Joi.date().iso().required(),
  startTime: TIME.allow('').default(''),
  endTime: TIME.allow('').default('')
}).custom((event, helpers) => {
  if (isCalendarDateInPast(event.date)) return helpers.error('date.min');
  const hasStart = Boolean(event.startTime);
  const hasEnd = Boolean(event.endTime);
  if (hasStart !== hasEnd || (hasStart && event.startTime >= event.endTime)) {
    return helpers.error('any.invalid');
  }
  return event;
}).messages({
  'date.min': 'Event date cannot be in the past.',
  'any.invalid': 'Provide both event times and make sure the end time is later than the start time.'
});

const eventsSchema = Joi.array().items(eventSchema).max(30);

const scheduleBody = Joi.object({
  term: Joi.string().allow(''),
  trackSessions: Joi.array().items(trackSessionsSchema).max(40).default([]),
  events: eventsSchema.default([]),
  applicationDeadline: Joi.date().iso().allow(null).default(null)
});

// ---------- who may change what ----------

// A club schedule can be changed by the club president or by an administrator.
function accessOf(req, club) {
  if (roleOf(req) === 'administrator') return 'administrator';
  if (club.president && String(club.president._id || club.president) === String(userId(req))) return 'president';
  return null;
}

async function prelude(req, res) {
  if (!isId(req.params.id)) { res.status(400).json({ message: 'Invalid club id' }); return null; }
  const resolved = await resolveTerm(req.body?.term || req.query.term);
  if (resolved.error) { res.status(resolved.status || 400).json({ message: resolved.error }); return null; }
  const club = await loadClub(req.params.id);
  if (!club) { res.status(404).json({ message: 'Club not found' }); return null; }
  const access = accessOf(req, club);
  if (!access) { res.status(403).json({ message: 'Only the club president or an administrator can change this' }); return null; }
  if (access === 'president' && isPastTerm(resolved.term)) {
    res.status(409).json({ message: PAST_CLUB_SCHEDULE_MESSAGE });
    return null;
  }
  return { club, term: resolved.term, access };
}

// Deletes applications (and their CV files) of a club in a term.
async function removeApplications(filter) {
  const found = await ClubApplication.find(filter);
  for (const application of found) removeCvFile(application.cv?.storedName);
  await ClubApplication.deleteMany(filter);
  return found.length;
}

// Checks that every track belongs to the club, appears once, and has valid sessions.
function checkTrackSessions(club, trackSessions) {
  const seen = new Set();
  for (const ts of trackSessions) {
    const key = ts.trackId || 'none';
    if (seen.has(key)) return 'A track appears twice';
    seen.add(key);
    if (club.tracks.length) {
      if (!ts.trackId || !club.tracks.some((t) => String(t._id) === ts.trackId)) return 'One of the tracks does not belong to this club';
    } else if (ts.trackId) {
      return 'This club has no tracks';
    }
    const problem = validateSessions(ts.sessions);
    if (problem) {
      const track = club.tracks.find((t) => String(t._id) === ts.trackId);
      return track ? `${track.name}: ${problem}` : problem;
    }
  }
  return null;
}

// ---------- president ----------

// GET /api/clubs/managed?term=   (student). Clubs the student runs, with the term's schedule.
export async function managedClubs(req, res, next) {
  try {
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const clubs = await Club.find({ president: userId(req) }).populate('president', 'fullName name email')
      .sort({ name: 1 }).collation({ locale: 'en', strength: 2 });
    const ids = clubs.map((c) => c._id);
    const schedules = await ClubSchedule.find({ term: resolved.term._id, club: { $in: ids } });
    const byClub = new Map(schedules.map((s) => [String(s.club), s]));
    const members = await memberCounts(resolved.term._id, ids);
    const pending = await pendingCounts(resolved.term._id, ids);
    res.json({
      term: presentTerm(resolved.term),
      clubs: clubs.map((c) => presentClub(c, {
        schedule: presentSchedule(byClub.get(String(c._id))),
        memberCount: members.get(String(c._id)) || 0,
        pendingApplications: pending.get(String(c._id)) || 0
      }))
    });
  } catch (err) { next(err); }
}

// PUT /api/clubs/:id/schedule   body: { term, trackSessions: [{ trackId, sessions }], events: [{ name, date, startTime?, endTime? }] }
// The president saves a draft (only while it is a draft or was sent back). The administrator can
// save at any time: a draft the administrator saves becomes "submitted" (ready to publish).
export async function saveSchedule(req, res, next) {
  try {
    const ctx = await prelude(req, res);
    if (!ctx) return;
    const { value, error } = scheduleBody.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });
    const problem = checkTrackSessions(ctx.club, value.trackSessions);
    if (problem) return res.status(400).json({ message: problem });
    if (value.applicationDeadline) {
      const deadline = value.applicationDeadline.toISOString().slice(0, 10);
      const termStart = new Date(ctx.term.termStart).toISOString().slice(0, 10);
      const termEnd = new Date(ctx.term.termEnd).toISOString().slice(0, 10);
      if (deadline < termStart || deadline > termEnd) {
        return res.status(400).json({ message: 'The application deadline must fall within this term' });
      }
    }

    let schedule = await ClubSchedule.findOne({ club: ctx.club._id, term: ctx.term._id });
    if (ctx.access === 'president' && schedule) {
      if (schedule.status === 'submitted') {
        return res.status(409).json({ message: 'This schedule was already submitted. Withdraw it first to change it.' });
      }
      if (schedule.status === 'published') {
        return res.status(409).json({ message: 'The sessions are published. Ask the administrator to unpublish them first. You can still add events.' });
      }
    }
    if (!schedule) schedule = new ClubSchedule({ club: ctx.club._id, term: ctx.term._id });

    if (ctx.access === 'administrator' && schedule.status === 'published') {
      const applications = await ClubApplication.countDocuments({ club: ctx.club._id, term: ctx.term._id });
      if (applications && req.query.force !== 'true') {
        return res.status(409).json({
          message: `${applications} application(s) already exist. Changing the sessions can clash with those students' schedules.`,
          needsForce: true
        });
      }
    }

    schedule.trackSessions = value.trackSessions
      .filter((ts) => ts.sessions.length)
      .map((ts) => ({ track: ts.trackId || null, sessions: ts.sessions }));
    schedule.events = value.events;
    schedule.applicationDeadline = value.applicationDeadline;
    if (ctx.access === 'administrator' && schedule.status === 'draft') {
      schedule.status = 'submitted';
      schedule.submittedAt = new Date();
    }
    await schedule.save();
    res.json({ message: 'Saved', schedule: presentSchedule(schedule) });
  } catch (err) { next(err); }
}

// PUT /api/clubs/:id/events   body: { term, events: [{ name, date, startTime?, endTime? }] }   (president or administrator)
// Events can be changed at any time, even after the sessions are published.
export async function saveEvents(req, res, next) {
  try {
    const ctx = await prelude(req, res);
    if (!ctx) return;
    const { value, error } = Joi.object({ term: Joi.string().allow(''), events: eventsSchema.required() })
      .validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    let schedule = await ClubSchedule.findOne({ club: ctx.club._id, term: ctx.term._id });
    if (!schedule) schedule = new ClubSchedule({ club: ctx.club._id, term: ctx.term._id });
    schedule.events = value.events;
    await schedule.save();
    res.json({ message: 'Events saved', schedule: presentSchedule(schedule) });
  } catch (err) { next(err); }
}

// POST /api/clubs/:id/schedule/submit   body: { term }   (president or administrator)
export async function submitSchedule(req, res, next) {
  try {
    const ctx = await prelude(req, res);
    if (!ctx) return;
    const schedule = await ClubSchedule.findOne({ club: ctx.club._id, term: ctx.term._id });
    const missingTracks = tracksMissingSessions(ctx.club, schedule);
    if (missingTracks.length) {
      return res.status(409).json({
        message: `Add at least one session to every track before submitting. Missing: ${missingTracks.join(', ')}`
      });
    }
    if (schedule.status !== 'draft') return res.status(409).json({ message: `This schedule is already ${schedule.status}` });
    schedule.status = 'submitted';
    schedule.submittedAt = new Date();
    schedule.reviewNote = '';
    await schedule.save();
    await safely(() => notifyAdministrators({
      type: 'club-schedule',
      title: 'Club schedule submitted',
      message: `${ctx.club.name} submitted its sessions for ${termName(ctx.term)}. Review and publish them.`
    }));
    res.json({ message: 'Submitted to the administrator', schedule: presentSchedule(schedule) });
  } catch (err) { next(err); }
}

// POST /api/clubs/:id/schedule/withdraw   body: { term }   (president or administrator)
export async function withdrawSchedule(req, res, next) {
  try {
    const ctx = await prelude(req, res);
    if (!ctx) return;
    const schedule = await ClubSchedule.findOne({ club: ctx.club._id, term: ctx.term._id });
    if (!schedule || schedule.status !== 'submitted') {
      return res.status(409).json({ message: 'Only a submitted schedule can be withdrawn' });
    }
    schedule.status = 'draft';
    await schedule.save();
    res.json({ message: 'Withdrawn. You can edit it again.', schedule: presentSchedule(schedule) });
  } catch (err) { next(err); }
}

// ---------- administrator: publish ----------

async function adminContext(req, res) {
  if (!isId(req.params.id)) { res.status(400).json({ message: 'Invalid club id' }); return null; }
  const resolved = await resolveTerm(req.body?.term || req.query.term);
  if (resolved.error) { res.status(resolved.status || 400).json({ message: resolved.error }); return null; }
  const club = await loadClub(req.params.id);
  if (!club) { res.status(404).json({ message: 'Club not found' }); return null; }
  const schedule = await ClubSchedule.findOne({ club: club._id, term: resolved.term._id });
  return { club, term: resolved.term, schedule };
}

const hasSessions = (schedule) => Boolean(schedule?.trackSessions?.some((ts) => ts.sessions.length));

async function tellPresident(club, payload) {
  const to = club.president?._id || club.president;
  if (to) await safely(() => notifyUser(to, { type: 'club-schedule', ...payload }));
}

// PATCH /api/clubs/:id/publish   body: { term }   (administrator)
export async function publishClub(req, res, next) {
  try {
    const ctx = await adminContext(req, res);
    if (!ctx) return;
    if (isPastTerm(ctx.term)) return res.status(409).json({ message: PAST_CLUB_PUBLISH_MESSAGE });
    if (!ctx.club.president) {
      return res.status(409).json({ message: 'Assign a president before publishing this club' });
    }
    if (!hasSessions(ctx.schedule)) {
      return res.status(409).json({ message: 'The president must add the sessions of at least one track before this club is published' });
    }
    ctx.schedule.status = 'published';
    ctx.schedule.publishedAt = new Date();
    ctx.schedule.reviewNote = '';
    await ctx.schedule.save();
    await tellPresident(ctx.club, {
      title: 'Your club schedule is published',
      message: `${ctx.club.name} is now open for applications in ${termName(ctx.term)}.`
    });
    res.json({ message: `${ctx.club.name} published for ${termName(ctx.term)}`, schedule: presentSchedule(ctx.schedule) });
  } catch (err) { next(err); }
}

// PATCH /api/clubs/:id/unpublish   body: { term }   query: force=true   (administrator)
// Goes back to "submitted". Applications of that term are removed (needs force=true).
export async function unpublishClub(req, res, next) {
  try {
    const ctx = await adminContext(req, res);
    if (!ctx) return;
    if (!ctx.schedule || ctx.schedule.status !== 'published') {
      return res.status(409).json({ message: 'This club is not published in this term' });
    }
    const applications = await ClubApplication.countDocuments({ club: ctx.club._id, term: ctx.term._id });
    if (applications && req.query.force !== 'true') {
      return res.status(409).json({
        message: `${applications} application(s) exist for this club in this term. Unpublishing will delete them.`,
        applicationCount: applications,
        needsForce: true
      });
    }
    await removeApplications({ club: ctx.club._id, term: ctx.term._id });
    ctx.schedule.status = 'submitted';
    await ctx.schedule.save();
    res.json({ message: `${ctx.club.name} unpublished for ${termName(ctx.term)}`, removedApplications: applications });
  } catch (err) { next(err); }
}

// PATCH /api/clubs/:id/return   body: { term, note }   (administrator)
// Sends a submitted schedule back to the president as a draft, with a note.
export async function returnSchedule(req, res, next) {
  try {
    const ctx = await adminContext(req, res);
    if (!ctx) return;
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!ctx.schedule || ctx.schedule.status !== 'submitted') {
      return res.status(409).json({ message: 'Only a submitted schedule can be sent back' });
    }
    if (!note) return res.status(400).json({ message: 'Write a note so the president knows what to change' });
    ctx.schedule.status = 'draft';
    ctx.schedule.reviewNote = note;
    await ctx.schedule.save();
    await tellPresident(ctx.club, {
      title: 'Club schedule sent back',
      message: `The administrator sent the ${termName(ctx.term)} sessions of ${ctx.club.name} back to you. Note: ${note}`
    });
    res.json({ message: 'Sent back to the president', schedule: presentSchedule(ctx.schedule) });
  } catch (err) { next(err); }
}

// PATCH /api/clubs/term/:termId/publish   (administrator). Publishes every submitted schedule.
export async function publishTermClubs(req, res, next) {
  try {
    const resolved = await resolveTerm(req.params.termId);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    if (isPastTerm(resolved.term)) return res.status(409).json({ message: PAST_CLUB_PUBLISH_MESSAGE });
    const candidates = await ClubSchedule.find({ term: resolved.term._id, status: 'submitted', 'trackSessions.0': { $exists: true } });
    const clubs = await Club.find({ _id: { $in: candidates.map((schedule) => schedule.club) }, president: { $ne: null } })
      .select('president name').lean();
    const eligibleClubIds = new Set(clubs.map((club) => String(club._id)));
    const waiting = candidates.filter((schedule) => eligibleClubIds.has(String(schedule.club)));
    await ClubSchedule.updateMany(
      { _id: { $in: waiting.map((s) => s._id) } },
      { $set: { status: 'published', publishedAt: new Date(), reviewNote: '' } }
    );
    for (const club of clubs) {
      await tellPresident(club, {
        title: 'Your club schedule is published',
        message: `${club.name} is now open for applications in ${termName(resolved.term)}.`
      });
    }
    res.json({ message: `${waiting.length} club(s) published for ${termName(resolved.term)}`, published: waiting.length });
  } catch (err) { next(err); }
}

// PATCH /api/clubs/term/:termId/unpublish   query: force=true   (administrator)
export async function unpublishTermClubs(req, res, next) {
  try {
    const resolved = await resolveTerm(req.params.termId);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const applications = await ClubApplication.countDocuments({ term: resolved.term._id });
    if (applications && req.query.force !== 'true') {
      return res.status(409).json({
        message: `${applications} application(s) exist for this term. Unpublishing will delete them.`,
        applicationCount: applications,
        needsForce: true
      });
    }
    await removeApplications({ term: resolved.term._id });
    await ClubSchedule.updateMany({ term: resolved.term._id, status: 'published' }, { $set: { status: 'submitted' } });
    res.json({ message: `Clubs unpublished for ${termName(resolved.term)}` });
  } catch (err) { next(err); }
}

// ---------- events as a PDF ----------

// GET /api/clubs/:id/events/pdf?term=   (students and administrators)
// Only published clubs can be downloaded by students; the president and the administrator can always.
export async function clubEventsPdf(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const primaryColor = req.query.primaryColor;
    if (primaryColor !== undefined && (typeof primaryColor !== 'string' || !/^#[\da-f]{6}$/i.test(primaryColor))) {
      return res.status(400).json({ message: 'Invalid PDF theme color' });
    }
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const club = await Club.findById(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    const schedule = await ClubSchedule.findOne({ club: club._id, term: resolved.term._id });

    const privileged = roleOf(req) === 'administrator' || String(club.president || '') === String(userId(req));
    if (!privileged && isPastTerm(resolved.term)) {
      return res.status(409).json({ message: PAST_CLUBS_UNAVAILABLE_MESSAGE });
    }
    if (!privileged && schedule?.status !== 'published') {
      return res.status(404).json({ message: 'This club is not available in this term' });
    }
    const pdf = buildClubEventsPdf({
      clubName: club.name,
      termName: termName(resolved.term),
      events: schedule?.events || [],
      primaryColor
    });
    const safe = club.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'club';
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safe}-events.pdf"`,
      'Content-Length': pdf.length
    });
    res.send(pdf);
  } catch (err) { next(err); }
}

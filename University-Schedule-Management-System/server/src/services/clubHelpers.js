import mongoose from 'mongoose';
import { Club } from '../models/Club.js';
import { ClubSchedule } from '../models/ClubSchedule.js';
import { ClubApplication } from '../models/ClubApplication.js';
import { Term } from '../models/Term.js';
import { User } from '../models/User.js';
import { termFilter } from '../utils/resolveRef.js';
import { notifyMany } from './notificationService.js';
import { buildWeeklySchedule } from '../controllers/weeklyScheduleController.js';
import { busyBlocksFromWeek } from './clubMatching.js';

export const isId = (value) => mongoose.isValidObjectId(value);
export const roleOf = (req) => String(req.user?.role || '').replace(/_/g, '-');
export const userId = (req) => req.user?.id || req.user?._id;
export const STUDENT_ROLES = ['normal-student', 'advising-student'];
// Roles as they are stored in the users collection.
export const STUDENT_DB_ROLES = ['normal_student', 'normal-student', 'advising_student', 'advising-student'];

// ---------- people ----------

export const personName = (u) => u?.fullName || u?.name || u?.email || '';
export const presentPerson = (u) => (u && u._id ? { id: String(u._id), name: personName(u), email: u.email || '' } : null);

// ---------- terms ----------

// A term can be given as a Mongo id or as "2025-2026-Fall". Without one, use the current term:
// the term being taught now, else the next one that starts, else the most recent term.
export async function resolveTerm(ref) {
  if (ref) {
    const filter = termFilter(ref);
    if (!filter) return { error: 'Use a term id or the form 2025-2026-Fall' };
    const term = await Term.findOne(filter);
    return term ? { term } : { error: 'Term not found', status: 404 };
  }
  const now = new Date();
  const current = await Term.findOne({ teachingStart: { $lte: now }, teachingEnd: { $gte: now } });
  if (current) return { term: current };
  const upcoming = await Term.findOne({ termStart: { $gte: now } }).sort({ termStart: 1 });
  if (upcoming) return { term: upcoming };
  const latest = await Term.findOne().sort({ termStart: -1 });
  return latest ? { term: latest } : { error: 'No academic term exists yet', status: 404 };
}

export const presentTerm = (t) => ({ id: String(t._id), academicYear: t.academicYear, season: t.season });
export const termName = (t) => `${t.season} ${t.academicYear}`;

// ---------- presenting ----------

export const presentTracks = (tracks = []) => tracks.map((t) => ({
  id: String(t._id),
  name: t.name,
  committee: t.committee || '',
  description: t.description || ''
}));

export function presentClub(club, extra = {}) {
  return {
    id: String(club._id),
    name: club.name,
    category: club.category || '',
    establishedYear: club.establishedYear ?? null,
    about: club.about || '',
    vision: club.vision || '',
    mission: club.mission || '',
    achievements: club.achievements || [],
    contactEmail: club.contactEmail || '',
    maxMembers: club.maxMembers ?? null,
    tracks: presentTracks(club.tracks),
    president: presentPerson(club.president),
    ...extra
  };
}

export const presentSessions = (sessions = []) => sessions.map((s) => ({
  id: String(s._id),
  day: s.day,
  startTime: s.startTime,
  endTime: s.endTime,
  location: s.location || ''
}));

export const presentEvents = (events = []) => [...events]
  .sort((a, b) => new Date(a.date) - new Date(b.date))
  .map((e) => ({
    id: String(e._id),
    name: e.name,
    date: new Date(e.date).toISOString().slice(0, 10),
    startTime: e.startTime || '',
    endTime: e.endTime || ''
  }));

// status "none" = nobody has started a schedule for this club in this term.
export function presentSchedule(schedule) {
  if (!schedule) return { status: 'none', applicationDeadline: '', trackSessions: [], events: [], reviewNote: '' };
  return {
    status: schedule.status,
    applicationDeadline: schedule.applicationDeadline ? new Date(schedule.applicationDeadline).toISOString().slice(0, 10) : '',
    trackSessions: (schedule.trackSessions || []).map((ts) => ({
      trackId: ts.track ? String(ts.track) : null,
      sessions: presentSessions(ts.sessions)
    })),
    events: presentEvents(schedule.events),
    reviewNote: schedule.reviewNote || '',
    submittedAt: schedule.submittedAt || null,
    publishedAt: schedule.publishedAt || null
  };
}

// The sessions of one track in a schedule document (track = ObjectId, string, or null).
export function sessionsOfTrack(schedule, trackId) {
  const wanted = trackId ? String(trackId) : null;
  const found = (schedule?.trackSessions || []).find((ts) => (ts.track ? String(ts.track) : null) === wanted);
  return found?.sessions || [];
}

// Tracks that have at least one session, i.e. the ones students can apply to.
export function offeredTracks(club, schedule) {
  if (!club.tracks?.length) {
    const sessions = sessionsOfTrack(schedule, null);
    return sessions.length ? [{ id: null, name: 'General', committee: '', description: '', sessions }] : [];
  }
  return club.tracks
    .map((t) => ({
      id: String(t._id), name: t.name, committee: t.committee || '', description: t.description || '',
      sessions: sessionsOfTrack(schedule, t._id)
    }))
    .filter((t) => t.sessions.length);
}

// ---------- counts, notifications ----------

export async function memberCounts(termId, clubIds) {
  const rows = await ClubApplication.aggregate([
    { $match: { term: new mongoose.Types.ObjectId(String(termId)), club: { $in: clubIds }, status: 'approved' } },
    { $group: { _id: '$club', count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

export async function pendingCounts(termId, clubIds) {
  const rows = await ClubApplication.aggregate([
    { $match: { term: new mongoose.Types.ObjectId(String(termId)), club: { $in: clubIds }, status: 'pending' } },
    { $group: { _id: '$club', count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

// A notification must never make the request itself fail.
export async function safely(task) {
  try { await task(); } catch (err) { console.error('Club notification failed:', err.message); }
}

export async function notifyAdministrators(payload) {
  const admins = await User.find({ role: 'administrator' }).select('_id').lean();
  if (admins.length) await notifyMany(admins.map((a) => a._id), payload);
}

export const loadClub = (id) => Club.findById(id).populate('president', 'fullName name email');

// ---------- the student's own week ----------

// The student's classes for the week (from the weekly schedule) plus the clubs they already joined
// this term. scheduleAvailable is false while an advising schedule is not ready yet.
export async function studentContext(req, termId) {
  const me = userId(req);
  const { body } = await buildWeeklySchedule({ params: { studentId: String(me) }, user: req.user, query: {} });
  const scheduleAvailable = body?.available !== false;

  const approved = await ClubApplication.find({ student: me, term: termId, status: 'approved' }).lean();
  const clubs = approved.length ? await Club.find({ _id: { $in: approved.map((a) => a.club) } }).select('name').lean() : [];
  const names = new Map(clubs.map((c) => [String(c._id), c.name]));
  const schedules = approved.length
    ? await ClubSchedule.find({ club: { $in: approved.map((a) => a.club) }, term: termId, status: 'published' })
    : [];
  const byClub = new Map(schedules.map((s) => [String(s.club), s]));

  const clubBlocks = approved.flatMap((a) => sessionsOfTrack(byClub.get(String(a.club)), a.track).map((s) => ({
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    location: s.location || '',
    label: `your club ${names.get(String(a.club)) || ''}`.trim(),
    clubId: String(a.club)
  })));

  return {
    scheduleAvailable,
    message: scheduleAvailable ? '' : (body?.message || 'Your schedule is not available yet'),
    week: scheduleAvailable ? body.week : [],
    clubBlocks,
    // busy blocks of the classes and of the clubs already joined (null when the schedule is not available)
    busyFor: (excludeClubId) => (scheduleAvailable
      ? busyBlocksFromWeek(body.week, clubBlocks.filter((b) => b.clubId !== String(excludeClubId || '')))
      : null)
  };
}

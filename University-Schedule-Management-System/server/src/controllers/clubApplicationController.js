import fs from 'node:fs';
import Joi from 'joi';
import { Club } from '../models/Club.js';
import { ClubSchedule } from '../models/ClubSchedule.js';
import { ClubApplication } from '../models/ClubApplication.js';
import { User } from '../models/User.js';
import { notifyUser } from '../services/notificationService.js';
import { removeCvFile, cvPath } from '../services/clubUploads.js';
import { canRequestTrackHead, matchClub, previewWeek } from '../services/clubMatching.js';
import {
  isPastTerm, isClubApplicationDeadlinePassed, PAST_CLUBS_UNAVAILABLE_MESSAGE,
  CLUB_APPLICATION_DEADLINE_PASSED_MESSAGE
} from '../utils/clubTermStatus.js';
import {
  isId, roleOf, userId, resolveTerm, presentTerm, termName, presentClub, presentSessions, presentEvents,
  offeredTracks, sessionsOfTrack, memberCounts, safely, loadClub, studentContext, presentPerson
} from '../services/clubHelpers.js';

const presentApplication = (a, extra = {}) => ({
  id: String(a._id),
  clubId: String(a.club?._id || a.club),
  clubName: a.club?.name,
  track: a.track ? String(a.track) : null,
  trackName: a.trackName || '',
  status: a.status,
  decisionNote: a.decisionNote || '',
  clashesWithSchedule: Boolean(a.clashesWithSchedule),
  isTrackHead: Boolean(a.isTrackHead),
  createdAt: a.createdAt,
  decidedAt: a.decidedAt || null,
  ...extra
});

// ---------- students: browse ----------

// GET /api/clubs/available?term=   (student)
// Published clubs of the term. Every track says how its sessions fit the student weekly schedule:
// day-off, free-slot, after-hours, before-classes or conflict. Clubs that fit come first.
export async function listAvailableClubs(req, res, next) {
  try {
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const term = resolved.term;
    if (isPastTerm(term)) return res.status(409).json({ message: PAST_CLUBS_UNAVAILABLE_MESSAGE });
    const me = String(userId(req));

    const schedules = await ClubSchedule.find({ term: term._id, status: 'published' });
    const clubs = await Club.find({ _id: { $in: schedules.map((s) => s.club) } }).populate('president', 'fullName name email')
      .sort({ name: 1 }).collation({ locale: 'en', strength: 2 });
    const byClub = new Map(schedules.map((s) => [String(s.club), s]));
    const members = await memberCounts(term._id, clubs.map((c) => c._id));
    const mine = await ClubApplication.find({ student: me, term: term._id }).lean();
    const myByClub = new Map(mine.map((a) => [String(a.club), a]));
    const hasTrackHeadRole = mine.some((application) =>
      application.isTrackHead && ['pending', 'approved'].includes(application.status)
    );
    const context = await studentContext(req, term._id);

    const order = { fits: 0, unknown: 1, conflict: 2 };
    const list = [];
    for (const club of clubs) {
      const schedule = byClub.get(String(club._id));
      const tracks = offeredTracks(club, schedule);
      if (!tracks.length) continue;
      const busy = context.busyFor(club._id);

      const checked = tracks.map((t) => {
        const { match, sessions } = matchClub(presentSessions(t.sessions), busy);
        return {
          id: t.id,
          name: t.name,
          committee: t.committee,
          description: t.description,
          match,
          canRequestHead: canRequestTrackHead(match, hasTrackHeadRole),
          sessions
        };
      });
      const overall = checked.some((t) => t.match === 'fits') ? 'fits'
        : checked.every((t) => t.match === 'unknown') ? 'unknown' : 'conflict';

      const memberCount = members.get(String(club._id)) || 0;
      const application = myByClub.get(String(club._id));
      list.push(presentClub(club, {
        tracks: checked,
        match: overall,
        events: presentEvents(schedule.events),
        applicationDeadline: schedule.applicationDeadline ? new Date(schedule.applicationDeadline).toISOString().slice(0, 10) : '',
        isApplicationClosed: isClubApplicationDeadlinePassed(schedule.applicationDeadline),
        isPresident: String(club.president?._id || '') === me,
        myApplication: application
          ? {
              id: String(application._id),
              status: application.status,
              trackId: application.track ? String(application.track) : null,
              trackName: application.trackName,
              isTrackHead: Boolean(application.isTrackHead),
              note: application.decisionNote || ''
            }
          : null,
        memberCount,
        isFull: club.maxMembers ? memberCount >= club.maxMembers : false,
        spotsLeft: club.maxMembers ? Math.max(club.maxMembers - memberCount, 0) : null
      }));
    }
    list.sort((a, b) => (order[a.match] - order[b.match]) || a.name.localeCompare(b.name));

    const scheduleBlocks = context.scheduleAvailable
      ? [
          ...context.week.flatMap((day) => day.sessions.map((session) => ({
            day: day.day,
            startTime: session.startTime,
            endTime: session.endTime
          }))),
          ...context.clubBlocks.map(({ day, startTime, endTime }) => ({ day, startTime, endTime }))
        ]
      : [];
    res.json({
      term: presentTerm(term),
      scheduleAvailable: context.scheduleAvailable,
      scheduleBlocks,
      message: context.message,
      clubs: list
    });
  } catch (err) { next(err); }
}

// GET /api/clubs/:id/preview?term=&track=   (student)
// The student week before and after adding one track of the club, so they can see which of their
// days off get sessions and what clashes, before applying.
export async function previewClub(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    if (isPastTerm(resolved.term)) return res.status(409).json({ message: PAST_CLUBS_UNAVAILABLE_MESSAGE });
    const club = await Club.findById(req.params.id);
    const schedule = club && await ClubSchedule.findOne({ club: club._id, term: resolved.term._id, status: 'published' });
    if (!club || !schedule) return res.status(404).json({ message: 'This club is not available in this term' });

    const track = offeredTracks(club, schedule).find((t) => (t.id || '') === String(req.query.track || ''));
    if (!track) return res.status(400).json({ message: 'Choose one of the club tracks' });

    const context = await studentContext(req, resolved.term._id);
    const base = { club: { id: String(club._id), name: club.name }, track: { id: track.id, name: track.name }, term: presentTerm(resolved.term) };
    if (!context.scheduleAvailable) {
      return res.json({ ...base, scheduleAvailable: false, message: context.message });
    }
    const others = context.clubBlocks.filter((b) => b.clubId !== String(club._id));
    const preview = previewWeek(context.week, presentSessions(track.sessions), others);
    res.json({ ...base, scheduleAvailable: true, ...preview });
  } catch (err) { next(err); }
}

// ---------- students: apply ----------

// GET /api/clubs/application-defaults   (student). Pre-fills the application form.
export async function applicationDefaults(req, res, next) {
  try {
    const user = await User.findById(userId(req)).select('fullName name email major gpa academicHistory').lean();
    res.json({
      fullName: user?.fullName || user?.name || '',
      email: user?.email || '',
      major: user?.major || user?.academicHistory?.major || '',
      gpa: user?.gpa ?? user?.academicHistory?.gpa ?? ''
    });
  } catch (err) { next(err); }
}

const applicationSchema = Joi.object({
  term: Joi.string().allow(''),
  track: Joi.string().allow('', null),
  fullName: Joi.string().trim().min(2).max(100).required(),
  major: Joi.string().trim().min(1).max(100).required(),
  gpa: Joi.number().min(0).max(4).required().messages({ 'number.base': 'GPA must be a number', 'number.max': 'GPA cannot be more than 4' }),
  motivation: Joi.string().trim().min(20).max(2000).required().messages({
    'string.min': 'Tell the club in a few sentences why you want to join (at least 20 characters)'
  }),
  previousActivities: Joi.string().trim().allow('').max(2000).default(''),
  requestTrackHead: Joi.boolean().default(false)
});

// POST /api/clubs/:id/applications   (student). multipart/form-data with a "cv" file.
// Schedule clashes do not block regular applications, but a track-head request must be conflict-free.
// The president of the club cannot apply to it.
export async function applyToClub(req, res, next) {
  let kept = false;
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const { value, error } = applicationSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });
    if (!req.file) return res.status(400).json({ message: 'Upload your CV (PDF, DOC or DOCX)' });

    const resolved = await resolveTerm(value.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const term = resolved.term;
    if (isPastTerm(term)) return res.status(409).json({ message: PAST_CLUBS_UNAVAILABLE_MESSAGE });

    const club = await Club.findById(req.params.id);
    const schedule = club && await ClubSchedule.findOne({ club: club._id, term: term._id, status: 'published' });
    if (!club || !schedule) return res.status(404).json({ message: 'This club is not available in this term' });
    if (isClubApplicationDeadlinePassed(schedule.applicationDeadline)) {
      return res.status(409).json({ message: CLUB_APPLICATION_DEADLINE_PASSED_MESSAGE });
    }

    const me = userId(req);
    if (String(club.president || '') === String(me)) {
      return res.status(409).json({ message: 'You are the president of this club, so you cannot apply to it' });
    }
    const track = offeredTracks(club, schedule).find((t) => (t.id || '') === String(value.track || ''));
    if (!track) return res.status(400).json({ message: 'Choose one of the club tracks' });

    const existingApplication = await ClubApplication.findOne({ club: club._id, student: me, term: term._id });
    if (existingApplication && existingApplication.status !== 'rejected') {
      return res.status(409).json({ message: 'You already applied to this club in this term' });
    }
    if (existingApplication && String(existingApplication.track || '') === String(track.id || '')) {
      return res.status(409).json({ message: 'Choose a different track from the one you were rejected from' });
    }
    if (value.requestTrackHead) {
      const activeTrackHead = await ClubApplication.findOne({
        student: me,
        term: term._id,
        isTrackHead: true,
        status: { $in: ['pending', 'approved'] }
      }).select('_id').lean();
      if (activeTrackHead) {
        return res.status(409).json({ message: 'You already have a pending or approved track-head request for this term.' });
      }
    }
    const members = await memberCounts(term._id, [club._id]);
    if (club.maxMembers && (members.get(String(club._id)) || 0) >= club.maxMembers) {
      return res.status(409).json({ message: 'This club is full' });
    }

    // Does the track clash with the weekly classes? (only recorded for the president, never blocks)
    const context = await studentContext(req, term._id);
    const { match } = matchClub(presentSessions(track.sessions), context.busyFor(club._id));
    if (value.requestTrackHead && !canRequestTrackHead(match, false)) {
      return res.status(409).json({
        message: match === 'unknown'
          ? 'Your schedule is unavailable, so we cannot verify your eligibility to be a track head.'
          : 'You can only request to be a track head if every club session fits your schedule.'
      });
    }

    const previousCv = existingApplication?.cv?.storedName;
    const application = existingApplication || new ClubApplication();
    if (existingApplication) {
      existingApplication.previousRejections.push({
        trackName: existingApplication.trackName,
        note: existingApplication.decisionNote,
        decidedAt: existingApplication.decidedAt
      });
    }
    application.set({
      club: club._id,
      term: term._id,
      student: me,
      track: track.id,
      trackName: track.name,
      fullName: value.fullName,
      major: value.major,
      gpa: value.gpa,
      motivation: value.motivation,
      previousActivities: value.previousActivities,
      cv: { originalName: req.file.originalname, storedName: req.file.filename, mimeType: req.file.mimetype, size: req.file.size },
      clashesWithSchedule: match === 'conflict',
      isTrackHead: value.requestTrackHead,
      status: 'pending',
      decisionNote: '',
      decidedBy: null,
      decidedAt: null
    });
    await application.save();
    kept = true;
    if (previousCv) removeCvFile(previousCv);

    if (club.president) {
      await safely(() => notifyUser(club.president, {
        type: 'club-application',
        title: 'New club application',
        message: `${value.fullName} applied to ${club.name} (${track.name}) for ${termName(term)}.${value.requestTrackHead ? ' They requested to be the track head.' : ''}`
      }));
    }
    res.status(201).json({ message: `Your application to ${club.name} was sent to the club president`, applicationId: String(application._id) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'You already applied to this club in this term' });
    next(err);
  } finally {
    // Do not keep an uploaded CV when the application was not saved.
    if (!kept && req.file) removeCvFile(req.file.filename);
  }
}

// GET /api/clubs/applications/mine?term=   (student)
export async function myApplications(req, res, next) {
  try {
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const found = await ClubApplication.find({ student: userId(req), term: resolved.term._id })
      .populate({
        path: 'club',
        select: 'name president',
        populate: { path: 'president', select: 'fullName name email' }
      }).sort({ createdAt: -1 }).lean();
    res.json({
      term: presentTerm(resolved.term),
      applications: found.map((a) => presentApplication(a, {
        president: presentPerson(a.club?.president),
        fullName: a.fullName || '',
        major: a.major || '',
        gpa: a.gpa ?? null,
        motivation: a.motivation || '',
        previousActivities: a.previousActivities || '',
        previousRejections: a.previousRejections || []
      }))
    });
  } catch (err) { next(err); }
}

// GET /api/clubs/my-sessions?term=   (student)
export async function myClubSessions(req, res, next) {
  try {
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });

    const approved = await ClubApplication.find({
      student: userId(req),
      term: resolved.term._id,
      status: 'approved'
    }).populate('club', 'name').lean();
    const schedules = approved.length
      ? await ClubSchedule.find({
        club: { $in: approved.map((application) => application.club?._id).filter(Boolean) },
        term: resolved.term._id,
        status: 'published'
      }).lean()
      : [];
    const scheduleByClub = new Map(schedules.map((schedule) => [String(schedule.club), schedule]));
    const sessions = approved.flatMap((application) => sessionsOfTrack(
      scheduleByClub.get(String(application.club?._id)),
      application.track
    ).map((session) => ({
      id: String(session._id),
      clubId: String(application.club._id),
      clubName: application.club.name,
      trackName: application.trackName || '',
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      location: session.location || ''
    })));

    res.json({ term: presentTerm(resolved.term), sessions });
  } catch (err) { next(err); }
}

// DELETE /api/clubs/applications/:applicationId   (student). Withdraw an application or leave a club.
export async function withdrawApplication(req, res, next) {
  try {
    if (!isId(req.params.applicationId)) return res.status(400).json({ message: 'Invalid application id' });
    const application = await ClubApplication.findOne({ _id: req.params.applicationId, student: userId(req) });
    if (!application) return res.status(404).json({ message: 'Application not found' });
    removeCvFile(application.cv?.storedName);
    await application.deleteOne();
    res.json({ message: application.status === 'approved' ? 'You left the club' : 'Application withdrawn' });
  } catch (err) { next(err); }
}

// DELETE /api/clubs/applications/:applicationId/member (president or administrator)
export async function removeMember(req, res, next) {
  try {
    if (!isId(req.params.applicationId)) return res.status(400).json({ message: 'Invalid application id' });
    const application = await ClubApplication.findById(req.params.applicationId);
    if (!application) return res.status(404).json({ message: 'Application not found' });
    const club = await Club.findById(application.club);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    if (!mayReview(req, club)) return res.status(403).json({ message: 'Only the club president can remove members' });
    if (application.status !== 'approved') return res.status(409).json({ message: 'Only an approved member can be removed' });

    removeCvFile(application.cv?.storedName);
    await application.deleteOne();
    const removedBy = roleOf(req) === 'administrator' ? 'an administrator' : 'the club president';
    await safely(() => notifyUser(application.student, {
      type: 'club-application',
      title: 'Club membership ended',
      message: `Your membership in ${club.name} was ended by ${removedBy}.`
    }));
    res.json({ message: `${application.fullName} was removed from ${club.name}` });
  } catch (err) { next(err); }
}

// ---------- president: review applications ----------

function mayReview(req, club) {
  return roleOf(req) === 'administrator' || String(club.president?._id || club.president || '') === String(userId(req));
}

// GET /api/clubs/:id/applications?term=&status=   (president of the club or administrator)
export async function listApplications(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const club = await loadClub(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    if (!mayReview(req, club)) return res.status(403).json({ message: 'Only the club president can see the applications' });

    const filter = { club: club._id, term: resolved.term._id };
    if (['pending', 'approved', 'rejected'].includes(req.query.status)) filter.status = req.query.status;
    const found = await ClubApplication.find(filter).populate('student', 'fullName name email studentId').sort({ createdAt: -1 }).lean();
    res.json({
      term: presentTerm(resolved.term),
      applications: found.map((a) => presentApplication(a, {
        student: { ...presentPerson(a.student), studentId: a.student?.studentId || '' },
        fullName: a.fullName,
        major: a.major,
        gpa: a.gpa,
        motivation: a.motivation,
        previousActivities: a.previousActivities,
        cv: a.cv?.originalName ? { name: a.cv.originalName, size: a.cv.size } : null
      }))
    });
  } catch (err) { next(err); }
}

// GET /api/clubs/applications/:applicationId/cv   (the applicant, the club president, an administrator)
export async function downloadCv(req, res, next) {
  try {
    if (!isId(req.params.applicationId)) return res.status(400).json({ message: 'Invalid application id' });
    const application = await ClubApplication.findById(req.params.applicationId);
    if (!application?.cv?.storedName) return res.status(404).json({ message: 'CV not found' });
    const club = await Club.findById(application.club).select('president');
    const own = String(application.student) === String(userId(req));
    if (!own && !(club && mayReview(req, club))) return res.status(403).json({ message: 'Not allowed' });

    const file = cvPath(application.cv.storedName);
    if (!fs.existsSync(file)) return res.status(404).json({ message: 'The CV file is missing' });
    res.download(file, application.cv.originalName || 'cv');
  } catch (err) { next(err); }
}

// PATCH /api/clubs/applications/:applicationId/decision   body: { decision: "approved" | "rejected", note }
// (president of the club or administrator)
export async function decideApplication(req, res, next) {
  try {
    if (!isId(req.params.applicationId)) return res.status(400).json({ message: 'Invalid application id' });
    const { value, error } = Joi.object({
      decision: Joi.string().valid('approved', 'rejected').required(),
      note: Joi.string().trim().allow('').max(500).default('')
    }).validate(req.body, { stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    const application = await ClubApplication.findById(req.params.applicationId);
    if (!application) return res.status(404).json({ message: 'Application not found' });
    const club = await Club.findById(application.club);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    if (!mayReview(req, club)) return res.status(403).json({ message: 'Only the club president can decide on applications' });
    if (application.status !== 'pending') return res.status(409).json({ message: `This application was already ${application.status}` });

    if (value.decision === 'approved' && application.isTrackHead) {
      const activeTrackHead = await ClubApplication.findOne({
        _id: { $ne: application._id },
        student: application.student,
        term: application.term,
        isTrackHead: true,
        status: { $in: ['pending', 'approved'] }
      }).select('_id').lean();
      if (activeTrackHead) {
        return res.status(409).json({ message: 'This student already has another pending or approved track-head request for this term.' });
      }

      const context = await studentContext({ user: { id: String(application.student) } }, application.term);
      if (!context.scheduleAvailable) {
        return res.status(409).json({ message: 'The student schedule is unavailable, so track-head eligibility cannot be verified.' });
      }
      const schedule = await ClubSchedule.findOne({
        club: club._id,
        term: application.term,
        status: 'published'
      });
      const trackSessions = sessionsOfTrack(schedule, application.track);
      if (!trackSessions.length) {
        return res.status(409).json({ message: 'The published sessions for this track are no longer available.' });
      }
      const { match } = matchClub(presentSessions(trackSessions), context.busyFor(club._id));
      if (!canRequestTrackHead(match, false)) {
        return res.status(409).json({ message: 'The track now clashes with the student schedule, so this application cannot be approved as a track head.' });
      }
    }

    if (value.decision === 'approved' && club.maxMembers) {
      const members = await memberCounts(application.term, [club._id]);
      if ((members.get(String(club._id)) || 0) >= club.maxMembers) {
        return res.status(409).json({ message: 'The club is full. You cannot approve more members.' });
      }
    }
    application.status = value.decision;
    application.decisionNote = value.note;
    application.decidedBy = userId(req);
    application.decidedAt = new Date();
    await application.save();

    await safely(() => notifyUser(application.student, {
      type: 'club-application',
      title: value.decision === 'approved' ? 'Club application approved' : 'Club application rejected',
      message: value.decision === 'approved'
        ? `${application.isTrackHead
          ? `You were accepted as the head of ${application.trackName || 'this track'} in ${club.name}`
          : `You were accepted in ${club.name} (${application.trackName || 'general'})`}.${value.note ? ` Note: ${value.note}` : ''}`
        : `Your application to ${club.name} was rejected.${value.note ? ` Note: ${value.note}` : ''}`
    }));
    res.json({ message: `Application ${value.decision}` });
  } catch (err) { next(err); }
}

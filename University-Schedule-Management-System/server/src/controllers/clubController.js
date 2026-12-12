import Joi from 'joi';
import { Club } from '../models/Club.js';
import { ClubSchedule } from '../models/ClubSchedule.js';
import { ClubApplication } from '../models/ClubApplication.js';
import { User } from '../models/User.js';
import { notifyUser } from '../services/notificationService.js';
import {
  isId, resolveTerm, presentTerm, termName, presentClub, presentSchedule, memberCounts, pendingCounts,
  safely, loadClub, presentPerson, STUDENT_DB_ROLES
} from '../services/clubHelpers.js';

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/clubs?term=&q=   (administrator)
// Every club of the catalogue (the clubs already in the clubs collection) with its president and the
// state of its schedule in the term, so the administrator can choose which ones to publish.
export async function listClubs(req, res, next) {
  try {
    const resolved = await resolveTerm(req.query.term);
    if (resolved.error) return res.status(resolved.status || 400).json({ message: resolved.error });
    const term = resolved.term;

    const filter = {};
    const q = String(req.query.q || '').trim();
    if (q) filter.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { category: new RegExp(escapeRegex(q), 'i') }];

    const clubs = await Club.find(filter).populate('president', 'fullName name email')
      .sort({ name: 1 }).collation({ locale: 'en', strength: 2 });
    const ids = clubs.map((c) => c._id);
    const [schedules, members, pending, publishedClubIds, clubsWithApplications] = await Promise.all([
      ClubSchedule.find({ term: term._id, club: { $in: ids } }),
      memberCounts(term._id, ids),
      pendingCounts(term._id, ids),
      ClubSchedule.distinct('club', { club: { $in: ids }, status: 'published' }),
      ClubApplication.distinct('club', { club: { $in: ids } })
    ]);
    const byClub = new Map(schedules.map((s) => [String(s.club), s]));
    const cannotDelete = new Set([
      ...publishedClubIds.map(String),
      ...clubsWithApplications.map(String)
    ]);

    res.json({
      term: presentTerm(term),
      clubs: clubs.map((c) => presentClub(c, {
        schedule: presentSchedule(byClub.get(String(c._id))),
        memberCount: members.get(String(c._id)) || 0,
        pendingApplications: pending.get(String(c._id)) || 0,
        canDelete: !cannotDelete.has(String(c._id))
      }))
    });
  } catch (err) { next(err); }
}

// GET /api/clubs/students?q=&club=   (administrator)
// Students the administrator can choose as a president: students who do not already run a club.
export async function availableStudents(req, res, next) {
  try {
    const presidents = await Club.find({ president: { $ne: null } }).select('president').lean();
    const filter = { role: { $in: STUDENT_DB_ROLES }, isActive: { $ne: false }, _id: { $nin: presidents.map((c) => c.president) } };
    const q = String(req.query.q || '').trim();
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ fullName: rx }, { name: rx }, { email: rx }, { studentId: rx }];
    }
    const students = await User.find(filter).select('fullName name email studentId')
      .sort({ fullName: 1, name: 1 }).limit(25).lean();
    res.json({
      students: students.map((s) => ({ ...presentPerson(s), studentId: s.studentId || '' }))
    });
  } catch (err) { next(err); }
}

// GET /api/clubs/:id   (administrator)
export async function getClub(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const club = await loadClub(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    res.json({ club: presentClub(club) });
  } catch (err) { next(err); }
}

const updateSchema = Joi.object({
  contactEmail: Joi.string().trim().email().allow(''),
  maxMembers: Joi.number().integer().min(1).allow(null)
}).min(1);

const createSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  category: Joi.string().trim().max(80).allow('').default('General'),
  establishedYear: Joi.number().integer().min(1800).max(new Date().getFullYear()),
  about: Joi.string().trim().max(2000).allow('').default(''),
  vision: Joi.string().trim().max(2000).allow('').default(''),
  mission: Joi.string().trim().max(2000).allow('').default(''),
  contactEmail: Joi.string().trim().email().allow('').default(''),
  maxMembers: Joi.number().integer().min(1).allow(null),
  tracks: Joi.array().items(Joi.object({
    name: Joi.string().trim().min(1).max(100).required(),
    committee: Joi.string().trim().max(100).allow('').default(''),
    description: Joi.string().trim().max(2000).allow('').default('')
  })).max(50).default([])
});

// POST /api/clubs   body: club details   (administrator)
export async function createClub(req, res, next) {
  try {
    const { error, value } = createSchema.validate(req.body || {});
    if (error) return res.status(400).json({ message: error.details[0].message });
    const club = await Club.create(value);
    res.status(201).json({ message: `${club.name} was added`, club: presentClub(club) });
  } catch (err) { next(err); }
}

// PATCH /api/clubs/:id   body: { contactEmail?, maxMembers? }   (administrator)
// The club content (about, tracks...) comes from the clubs collection. Only these two settings are edited here.
export async function updateClub(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const { error, value } = updateSchema.validate(req.body || {});
    if (error) return res.status(400).json({ message: error.details[0].message });
    const club = await loadClub(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    if ('contactEmail' in value) club.contactEmail = value.contactEmail;
    if ('maxMembers' in value) club.maxMembers = value.maxMembers ?? undefined;
    await club.save();
    res.json({ message: 'Club updated', club: presentClub(club) });
  } catch (err) { next(err); }
}

// DELETE /api/clubs/:id   (administrator; only un-published clubs without applications)
export async function deleteClub(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const club = await Club.findById(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });

    if (await ClubSchedule.exists({ club: club._id, status: 'published' })) {
      return res.status(409).json({ message: 'Unpublish this club from every term before deleting it.' });
    }
    if (await ClubApplication.exists({ club: club._id })) {
      return res.status(409).json({ message: 'This club has applications or members and cannot be deleted.' });
    }

    await ClubSchedule.deleteMany({ club: club._id });
    const deleted = await Club.deleteOne({ _id: club._id });
    if (!deleted.deletedCount) return res.status(404).json({ message: 'Club not found' });
    res.json({ message: `${club.name} was deleted` });
  } catch (err) { next(err); }
}

const presidentSchema = Joi.object({ studentId: Joi.string().required() });

// PUT /api/clubs/:id/president   body: { studentId }   (administrator)
// Chooses (or replaces) the president of a club. The president then adds the sessions.
export async function setPresident(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const { error, value } = presidentSchema.validate(req.body || {});
    if (error || !isId(value.studentId)) return res.status(400).json({ message: 'Choose a student' });

    const club = await loadClub(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    const student = await User.findOne({ _id: value.studentId, role: { $in: STUDENT_DB_ROLES } }).select('fullName name email');
    if (!student) return res.status(404).json({ message: 'Student not found' });

    if (String(club.president?._id || '') === String(student._id)) {
      return res.status(409).json({ message: 'This student is already the president of this club' });
    }
    const other = await Club.findOne({ president: student._id, _id: { $ne: club._id } }).select('name').lean();
    if (other) return res.status(409).json({ message: `This student is already the president of ${other.name}` });

    // A student cannot run a club he asked to join.
    const applied = await ClubApplication.countDocuments({ club: club._id, student: student._id });
    if (applied) {
      return res.status(409).json({ message: 'This student has applied to or joined this club. Choose another student, or ask him to withdraw first.' });
    }

    const previous = club.president;
    club.president = student._id;
    await club.save();
    await club.populate('president', 'fullName name email');

    await safely(() => notifyUser(student._id, {
      title: 'You are now a club president',
      message: `The administrator made you the president of ${club.name}. Open Clubs & activities to add the weekly sessions of each track and the important events.`
    }));
    if (previous?._id) {
      await safely(() => notifyUser(previous._id, {
        title: 'You are no longer a club president',
        message: `The administrator chose another president for ${club.name}.`
      }));
    }
    res.json({ message: `${student.fullName || student.name || student.email} is now the president of ${club.name}`, club: presentClub(club) });
  } catch (err) { next(err); }
}

// DELETE /api/clubs/:id/president   (administrator)
export async function removePresident(req, res, next) {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid club id' });
    const club = await loadClub(req.params.id);
    if (!club) return res.status(404).json({ message: 'Club not found' });
    if (!club.president) return res.status(409).json({ message: 'This club has no president' });
    const previous = club.president._id;
    club.president = null;
    await club.save();
    await safely(() => notifyUser(previous, {
      title: 'You are no longer a club president',
      message: `The administrator removed you as the president of ${club.name}.`
    }));
    res.json({ message: 'President removed' });
  } catch (err) { next(err); }
}

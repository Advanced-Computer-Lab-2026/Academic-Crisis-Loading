import Joi from 'joi';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

const ROLES = ['normal-student', 'advising-student', 'advisor', 'coordinator', 'administrator'];

const createSchema = Joi.object({
  name: Joi.string().min(2).max(60).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24)
});

const updateSchema = Joi.object({
  name: Joi.string().min(2).max(60),
  email: Joi.string().email(),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24).allow(null)
});

const schedulingPreferencesSchema = Joi.object({
  preferredDays: Joi.array().items(Joi.object({
    day: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1)
  })).default([]),
  avoidedDays: Joi.array().items(Joi.object({
    day: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1)
  })).default([]),
  preferredTimeRanges: Joi.array().items(Joi.object({
    day: Joi.string().trim().allow(''),
    start: Joi.string().trim().required(),
    end: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1)
  })).default([]),
  avoidedTimeRanges: Joi.array().items(Joi.object({
    day: Joi.string().trim().allow(''),
    start: Joi.string().trim().required(),
    end: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1)
  })).default([]),
  preferredGroups: Joi.array().items(Joi.object({
    group: Joi.string().trim().required(),
    courseCode: Joi.string().trim().allow(''),
    priority: Joi.number().integer().min(1)
  })).default([]),
  desiredDaysOff: Joi.array().items(Joi.object({
    day: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1)
  })).default([]),
  rankedPreferences: Joi.array().items(Joi.object({
    type: Joi.string().valid(
      'preferred-day',
      'avoided-day',
      'preferred-time-range',
      'avoided-time-range',
      'preferred-group',
      'desired-day-off',
      'note'
    ).required(),
    value: Joi.string().trim().required(),
    priority: Joi.number().integer().min(1).required()
  })).default([]),
  note: Joi.string().trim().max(1000).allow('')
});

function publicUser(u) {
  return {
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    role: u.role,
    assignedAdvisor: u.assignedAdvisor ? u.assignedAdvisor.toString() : null,
    createdAt: u.createdAt
  };
}

function publicAdvisor(u) {
  return { id: u._id.toString(), name: u.name, email: u.email };
}

function publicAcademicHistory(user) {
  return user.academicHistory || {
    major: user.major || null,
    gpa: user.gpa ?? null,
    completedHours: user.completedHours ?? null,
    currentSemester: user.currentSemester || null,
    completedCourses: user.completedCourses || [],
    currentCourses: user.currentCourses || [],
    remainingCourses: user.remainingCourses || []
  };
}

function escapePdfText(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function makeAcademicHistoryPdf(user, academicHistory) {
  const lines = [
    `Academic History - ${user.name || user.fullName || user.email}`,
    `Email: ${user.email}`,
    `Major: ${academicHistory.major || 'N/A'}`,
    `GPA: ${academicHistory.gpa ?? 'N/A'}`,
    `Completed Hours: ${academicHistory.completedHours ?? 'N/A'}`,
    `Current Semester: ${academicHistory.currentSemester || 'N/A'}`
  ];
  const content = [
    'BT',
    '/F1 12 Tf',
    '72 760 Td',
    ...lines.map((line, index) => `${index === 0 ? '' : '0 -20 Td'}(${escapePdfText(line)}) Tj`),
    'ET'
  ].join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
    `5 0 obj\n<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream\nendobj`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${object}\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
}

// GET /api/users
export async function getAllUsers(req, res, next) {
  try {
    const users = await User.find().sort({ createdAt: -1 }).lean();
    res.json({ users: users.map(publicUser) });
  } catch (err) { next(err); }
}

// GET /api/users/:id
export async function getUser(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

// POST /api/users
export async function createUser(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body);
    if (error) return res.status(400).json({ message: error.message });

    const existing = await User.findOne({ email: value.email });
    if (existing) return res.status(409).json({ message: 'Email already used' });

    if (value.assignedAdvisor) {
      const advisor = await User.findById(value.assignedAdvisor);
      if (!advisor || advisor.role !== 'advisor') {
        return res.status(400).json({ message: 'Assigned advisor must be an existing advisor' });
      }
    }

    const password = await bcrypt.hash(value.password, 10);
    const user = await User.create({ ...value, password });
    res.status(201).json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

// PATCH /api/users/:id
export async function updateUser(req, res, next) {
  try {
    const { value, error } = updateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    if (value.assignedAdvisor) {
      const advisor = await User.findById(value.assignedAdvisor);
      if (!advisor || advisor.role !== 'advisor') {
        return res.status(400).json({ message: 'Assigned advisor must be an existing advisor' });
      }
    }

    const doc = await User.findByIdAndUpdate(req.params.id, { $set: value }, { new: true, runValidators: true });
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/advisor
export async function getAssignedAdvisor(req, res, next) {
  try {
    const user = await User.findById(req.params.id).populate('assignedAdvisor', 'name email role');
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role !== 'advising-student') {
      return res.status(400).json({ message: 'User is not an advising student' });
    }
    if (!user.assignedAdvisor) {
      return res.status(404).json({ message: 'Assigned advisor not found' });
    }

    res.json({ advisor: publicAdvisor(user.assignedAdvisor) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/academic-history
export async function getAcademicHistory(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ academicHistory: publicAcademicHistory(user) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/academic-history/pdf
export async function downloadAcademicHistoryPdf(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const pdf = makeAcademicHistoryPdf(user, publicAcademicHistory(user));
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="academic-history-${req.params.id}.pdf"`,
      'Content-Length': pdf.length
    });
    res.send(pdf);
  } catch (err) { next(err); }
}

// GET /api/users/me/scheduling-preferences
export async function getMySchedulingPreferences(req, res, next) {
  try {
    const user = await User.findById(req.user._id || req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ schedulingPreferences: user.schedulingPreferences || null });
  } catch (err) { next(err); }
}

// PUT /api/users/me/scheduling-preferences
export async function upsertMySchedulingPreferences(req, res, next) {
  try {
    const { value, error } = schedulingPreferencesSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true
    });
    if (error) return res.status(400).json({ message: error.message });

    const schedulingPreferences = {
      ...value,
      submittedAt: req.body?.submittedAt ? new Date(req.body.submittedAt) : new Date(),
      updatedAt: new Date()
    };
    const user = await User.findByIdAndUpdate(
      req.user._id || req.user.id,
      { $set: { schedulingPreferences } },
      { new: true, runValidators: true }
    );
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ schedulingPreferences: user.schedulingPreferences });
  } catch (err) { next(err); }
}

// DELETE /api/users/:id
export async function deleteUser(req, res, next) {
  try {
    const doc = await User.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ ok: true });
  } catch (err) { next(err); }
}

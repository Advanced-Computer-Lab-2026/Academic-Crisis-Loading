import Joi from 'joi';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';

const ROLES = [
  'normal-student',
  'normal_student',
  'advising-student',
  'advising_student',
  'advisor',
  'coordinator',
  'administrator'
];

const ADVISING_STUDENT_ROLES = ['advising-student', 'advising_student'];
const HISTORY_READER_ROLES = ['advisor', 'coordinator'];

const courseSchema = Joi.object({
  code: Joi.string().trim().max(20),
  courseCode: Joi.string().trim().max(20),
  name: Joi.string().trim().max(120),
  title: Joi.string().trim().max(120),
  creditHours: Joi.number().min(0),
  grade: Joi.string().trim().max(10),
  prerequisites: Joi.array().items(Joi.string().trim().max(20)).default([]),
  offeringSeason: Joi.string().trim().max(40)
}).or('code', 'courseCode', 'name', 'title');

const academicHistorySchema = Joi.object({
  major: Joi.string().trim().max(120),
  gpa: Joi.number().min(0).max(4),
  completedHours: Joi.number().integer().min(0),
  currentSemester: Joi.string().trim().max(80),
  completedCourses: Joi.array().items(courseSchema),
  currentCourses: Joi.array().items(courseSchema),
  remainingCourses: Joi.array().items(courseSchema)
});

const createSchema = Joi.object({
  name: Joi.string().min(2).max(60).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  studentId: Joi.string().pattern(/^\d{2}-\d{5}$/),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24),
  major: Joi.string().trim().max(120),
  gpa: Joi.number().min(0).max(4),
  completedHours: Joi.number().integer().min(0),
  currentSemester: Joi.string().trim().max(80),
  completedCourses: Joi.array().items(courseSchema),
  currentCourses: Joi.array().items(courseSchema),
  remainingCourses: Joi.array().items(courseSchema),
  academicHistory: academicHistorySchema
});

const updateSchema = Joi.object({
  name: Joi.string().min(2).max(60),
  email: Joi.string().email(),
  studentId: Joi.string().pattern(/^\d{2}-\d{5}$/),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24).allow(null),
  major: Joi.string().trim().max(120),
  gpa: Joi.number().min(0).max(4),
  completedHours: Joi.number().integer().min(0),
  currentSemester: Joi.string().trim().max(80),
  completedCourses: Joi.array().items(courseSchema),
  currentCourses: Joi.array().items(courseSchema),
  remainingCourses: Joi.array().items(courseSchema),
  academicHistory: academicHistorySchema
});

function userLookup(idOrStudentId) {
  if (mongoose.Types.ObjectId.isValid(idOrStudentId)) {
    return { _id: idOrStudentId };
  }
  return { studentId: idOrStudentId };
}

function publicUser(u) {
  const assignedAdvisor =
    u.assignedAdvisor && u.assignedAdvisor.email
      ? publicAdvisor(u.assignedAdvisor)
      : u.assignedAdvisor
      ? u.assignedAdvisor.toString()
      : null;

  return {
    id: u._id.toString(),
    name: u.name || u.fullName,
    fullName: u.fullName || u.name,
    email: u.email,
    studentId: u.studentId,
    role: u.role,
    assignedAdvisor,
    createdAt: u.createdAt
  };
}

function publicAdvisor(u) {
  return { id: u._id.toString(), name: u.name || u.fullName, email: u.email };
}

function normalizeRole(role) {
  return role ? role.replace(/_/g, '-') : '';
}

function requesterLookup(req) {
  const id =
    req.get('x-user-id') ||
    req.get('x-requester-id') ||
    req.get('x-actor-id') ||
    req.query.viewerId ||
    req.query.requesterId;
  if (id) return userLookup(id);

  const studentId = req.get('x-student-id') || req.get('x-requester-student-id');
  if (studentId) return { studentId };

  const email = req.get('x-user-email') || req.get('x-requester-email') || req.query.viewerEmail;
  if (email) return { email: email.trim().toLowerCase() };

  return null;
}

function courseView(course = {}, includeGrade = false) {
  const view = {
    code: course.code || course.courseCode || null,
    name: course.name || course.title || null,
    creditHours: course.creditHours ?? 0
  };

  if (includeGrade) view.grade = course.grade || null;
  if (!includeGrade) {
    view.prerequisites = course.prerequisites || [];
    view.offeringSeason = course.offeringSeason || null;
  }

  return view;
}

function coursesFrom(user, field) {
  if (
    user.academicHistory &&
    Array.isArray(user.academicHistory[field]) &&
    user.academicHistory[field].length > 0
  ) {
    return user.academicHistory[field];
  }
  return Array.isArray(user[field]) ? user[field] : [];
}

function academicField(user, field) {
  return user.academicHistory && user.academicHistory[field] !== undefined
    ? user.academicHistory[field]
    : user[field];
}

function completedHoursFor(user, completedCourses) {
  const stored = academicField(user, 'completedHours');
  if (stored !== undefined && stored !== null) return stored;

  return completedCourses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0);
}

function publicAcademicHistory(student) {
  const completedCourses = coursesFrom(student, 'completedCourses');
  const currentCourses = coursesFrom(student, 'currentCourses');
  const remainingCourses = coursesFrom(student, 'remainingCourses');

  return {
    student: {
      id: student._id.toString(),
      name: student.name || student.fullName,
      fullName: student.fullName || student.name,
      email: student.email,
      studentId: student.studentId,
      role: student.role
    },
    advisor:
      student.assignedAdvisor && student.assignedAdvisor.email
        ? publicAdvisor(student.assignedAdvisor)
        : null,
    major: academicField(student, 'major') || null,
    gpa: academicField(student, 'gpa') ?? null,
    completedHours: completedHoursFor(student, completedCourses),
    currentSemester: academicField(student, 'currentSemester') || null,
    completedCourses: completedCourses.map((course) => courseView(course, true)),
    currentCourses: currentCourses.map((course) => courseView(course)),
    remainingCourses: remainingCourses.map((course) => courseView(course))
  };
}

function isSameUser(a, b) {
  return a && b && a._id.toString() === b._id.toString();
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
    const user = await User.findById(req.params.id).populate('assignedAdvisor', 'name fullName email role');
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

    const doc = await User.findByIdAndUpdate(req.params.id, { $set: value }, { new: true, runValidators: true })
      .populate('assignedAdvisor', 'name fullName email role');
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/advisor
export async function getAssignedAdvisor(req, res, next) {
  try {
    const user = await User.findOne(userLookup(req.params.id)).populate('assignedAdvisor', 'name email role');
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (!ADVISING_STUDENT_ROLES.includes(user.role)) {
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
    const requesterCriteria = requesterLookup(req);
    if (!requesterCriteria) {
      return res.status(401).json({ message: 'Requester identity is required' });
    }

    const [requester, student] = await Promise.all([
      User.findOne(requesterCriteria),
      User.findOne(userLookup(req.params.id)).populate('assignedAdvisor', 'name fullName email role')
    ]);

    if (!requester) return res.status(401).json({ message: 'Requester not found' });
    if (!student) return res.status(404).json({ message: 'User not found' });
    if (!ADVISING_STUDENT_ROLES.includes(student.role)) {
      return res.status(400).json({ message: 'User is not an advising student' });
    }

    const requesterRole = normalizeRole(requester.role);
    const requesterIsOwnAdvisingStudent =
      ADVISING_STUDENT_ROLES.includes(requester.role) && isSameUser(requester, student);
    const requesterCanViewAny = HISTORY_READER_ROLES.includes(requesterRole);

    if (!requesterIsOwnAdvisingStudent && !requesterCanViewAny) {
      return res.status(403).json({ message: 'Not authorized to view this academic history' });
    }

    res.json({ academicHistory: publicAcademicHistory(student) });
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

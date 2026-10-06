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

const createSchema = Joi.object({
  name: Joi.string().min(2).max(60).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  studentId: Joi.string().pattern(/^\d{2}-\d{5}$/),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24)
});

const updateSchema = Joi.object({
  name: Joi.string().min(2).max(60),
  email: Joi.string().email(),
  studentId: Joi.string().pattern(/^\d{2}-\d{5}$/),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24).allow(null)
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

// DELETE /api/users/:id
export async function deleteUser(req, res, next) {
  try {
    const doc = await User.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ ok: true });
  } catch (err) { next(err); }
}

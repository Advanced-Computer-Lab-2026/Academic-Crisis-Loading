import Joi from 'joi';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { sendAdvisorAddedEmail, sendAdvisorRemovedEmail } from '../services/emailService.js';

const createSchema = Joi.object({
  fullName: Joi.string().min(2).max(60).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid('student', 'advisor', 'admin')
});

const updateSchema = Joi.object({
  fullName: Joi.string().min(2).max(60),
  email: Joi.string().email(),
  role: Joi.string().valid('student', 'advisor', 'admin')

});

function publicUser(u) {
  return { id: u._id.toString(), fullName: u.fullName, email: u.email, role: u.role, isActive: u.isActive, createdAt: u.createdAt };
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

    const password = await bcrypt.hash(value.password, 10);
    const user = await User.create({ fullName: value.fullName, email: value.email, password,role: value.role,
      studentId: value.studentId,
      major: value.major });
    res.status(201).json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

// PATCH /api/users/:id
export async function updateUser(req, res, next) {
  try {
    const { value, error } = updateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    const oldDoc = await User.findById(req.params.id);
    if (!oldDoc) return res.status(404).json({ message: 'User not found' });

    const doc = await User.findByIdAndUpdate(req.params.id, { $set: value }, { new: true, runValidators: true });

    // Role change notification logic
    if (value.role && oldDoc.role !== value.role) {
      if (value.role === 'advisor') {
        sendAdvisorAddedEmail(doc.email, doc.name).catch(err => console.error('Email Error:', err));
      } else if (oldDoc.role === 'advisor') {
        sendAdvisorRemovedEmail(doc.email, doc.name).catch(err => console.error('Email Error:', err));
      }
    }

    res.json({ user: publicUser(doc) });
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

// PATCH /api/users/:id/active   body: { "isActive": false }
// Deactivating only flips the flag; the user's academic, scheduling and audit history is kept.
// Your login handler must reject users where isActive === false.
export async function setUserActive(req, res, next) {
  try {
    const { value, error } = Joi.object({ isActive: Joi.boolean().required() }).validate(req.body);
    if (error) return res.status(400).json({ message: error.message });

    const doc = await User.findByIdAndUpdate(req.params.id, { $set: { isActive: value.isActive } }, { new: true });
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}
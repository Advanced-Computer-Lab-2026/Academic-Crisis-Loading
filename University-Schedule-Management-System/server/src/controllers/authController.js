import Joi from 'joi';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { hashToken } from '../middleware/auth.js';

const loginSchema = Joi.object({
  email: Joi.string().trim().lowercase().email()
    .pattern(/^[^@]+@(student\.)?guc\.edu\.eg$/).required(),
  password: Joi.string().required()
});

export async function login(req, res, next) {
  try {
    const { value, error } = loginSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const user = await User.findOne({ email: value.email });
    const student = user && ['normal-student', 'advising-student', 'advising_student'].includes(user.role);
    const expectedDomain = student ? '@student.guc.edu.eg' : '@guc.edu.eg';
    if (!user || user.isActive !== true || !user.email.endsWith(expectedDomain)
      || !(await bcrypt.compare(value.password, user.password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await Session.create({ tokenHash: hashToken(token), user: user._id, expiresAt });

    res.json({
      token,
      expiresAt,
      user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role }
    });
  } catch (err) {
    next(err);
  }
}

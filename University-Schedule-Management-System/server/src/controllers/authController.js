import { User } from '../models/User.js';
import Student from '../models/Student.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { randomInt } from 'node:crypto';
import { sendPasswordResetOtpEmail } from '../services/emailService.js';
import { processLoginProbationWarning } from '../services/probationWarningService.js';
import { expireStaleRequests } from '../services/swapService.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';

const STUDENT_ROLES = ['normal_student', 'advising_student'];
const OTP_LENGTH = 6;

// Always exactly OTP_LENGTH digits.
const generateOtp = () => String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');

// Returns the reason a reset code cannot be used, or null when it is correct.
function otpProblem(user, otp) {
  if (!user || !user.resetOtp || !user.resetOtpExpires || user.resetOtpExpires < Date.now()) {
    return 'Invalid or expired OTP.';
  }
  const wellFormed = typeof otp === 'string' && otp.length === OTP_LENGTH && /^\d+$/.test(otp);
  return wellFormed && user.resetOtp === otp ? null : 'Invalid OTP.';
}

async function findPasswordAccount(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) return null;

  // Student profile documents can share the users collection, but credentials
  // belong to the linked User account. Resolve that account before falling back
  // to a directly stored User document.
  const profile = await Student.findOne({
    email: normalizedEmail,
    role: { $in: STUDENT_ROLES },
    user: { $exists: true }
  }).select('user');
  if (profile?.user) {
    const account = await User.findById(profile.user);
    if (account) return account;
  }

  return User.findOne({ email: normalizedEmail, password: { $exists: true } });
}

// Req 1: Self-registration disabled per rules, but endpoint structured properly
export const register = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      fullName: name,
      email,
      password: hashedPassword,
      role: role || 'normal-student',
    });

    res.status(201).json({ message: 'User registered successfully', userId: user._id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Req 1: Login using GUC Email and Password
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const isStudent = email.endsWith('@student.guc.edu.eg');
    const isStaff = email.endsWith('@guc.edu.eg');
    if (!isStudent && !isStaff) {
      return res.status(400).json({ message: 'Email must end with @guc.edu.eg or @student.guc.edu.eg' });
    }

    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid credentials.' });

    if (user.isActive === false) {
      return res.status(403).json({ message: 'Account deactivated. Login blocked.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET || 'supersecretkey123',
      { expiresIn: '1d' }
    );

    let probationWarning;
    if (['advising_student', 'advising-student'].includes(user.role)) {
      try {
        probationWarning = await processLoginProbationWarning(user);
        if (['failed', 'uncertain', 'reconciliation-required'].includes(probationWarning.status)) {
          console.warn('Login probation warning delivery:', probationWarning.status);
        }
      } catch {
        // Email delivery must not turn a valid login into an authentication error.
        // The warning service retains any in-flight claim to prevent blind resends.
        console.error('Login probation warning could not be completed. Check delivery tracking before retrying.');
        probationWarning = { status: 'unavailable' };
      }
    }

    res.json({
      token,
      ...(probationWarning ? { probationWarning } : {}),
      user: {
        id: user._id,
        studentId: user.studentId ?? null,
        name: user.fullName || user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Req 3: Logout
export const logout = async (req, res) => {
  res.json({ message: 'Logged out successfully.' });
};

// Req 2 Part A: Request OTP
export const forgotPassword = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();

    // Resolve the credential-bearing account for student profiles as well as staff.
    const user = await findPasswordAccount(email);
    if (!user) {
      return res.status(404).json({ message: 'User with this email does not exist.' });
    }

    // 2. Generate a 6-digit OTP code
    const otp = generateOtp();

    // Update only reset fields so legacy student documents do not fail unrelated
    // required-field validation when the reset code is saved.
    const resetOtpExpires = new Date(Date.now() + 10 * 60 * 1000);
    await User.updateOne(
      { _id: user._id },
      { $set: { resetOtp: otp, resetOtpExpires } }
    );

    await sendPasswordResetOtpEmail(
      user.email,
      user.name || user.fullName,
      otp
    );

    const response = { message: 'OTP sent successfully. Please check your GUC email.' };
    if (process.env.RETURN_OTP_IN_RESPONSE === 'true' || process.env.NODE_ENV === 'test') {
      response.otp = otp;
    }
    return res.status(200).json(response);

  } catch (error) {
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Req 2: Check the OTP before the new password is entered. The code stays valid for resetPassword.
export const verifyOtp = async (req, res) => {
  try {
    const user = await findPasswordAccount(req.body.email);
    const problem = otpProblem(user, req.body.otp);
    if (problem) return res.status(400).json({ message: problem });
    return res.json({ message: 'OTP verified.' });
  } catch (error) {
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Req 2 Part B: Reset Password via OTP
export const resetPassword = async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const { otp, newPassword } = req.body;
    const user = await findPasswordAccount(email);

    const problem = otpProblem(user, otp);
    if (problem) return res.status(400).json({ message: problem });

    const password = await bcrypt.hash(newPassword, 10);
    const updated = await User.updateOne(
      {
        _id: user._id,
        resetOtp: otp,
        resetOtpExpires: { $gte: new Date() }
      },
      { $set: { password, resetOtp: null, resetOtpExpires: null } }
    );
    if (!updated.modifiedCount) {
      return res.status(400).json({ message: 'Invalid or expired OTP.' });
    }

    res.json({ message: 'Password reset successful. You can now log in.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Req 4: View profile information applicable to user's role
export const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('-password -resetOtp -resetOtpExpires')
      .populate('assignedAdvisor', 'fullName name email');

    if (!user) return res.status(404).json({ message: 'User profile not found.' });

    // Show the live workflow status (from logged swap/assignment actions), not a stale copy.
    await expireStaleRequests();
    const out = user.toObject();
    if (STUDENT_ROLES.includes(out.role) || out.studentType) {
      const wf = calculateWorkflow(out, (await latestWorkflowByStudent([user._id])).get(String(user._id)));
      out.workflowStatus = wf.workflowStatus;
      out.blockingStep = wf.blockingStep;
      if (out.studentType !== 'advising') out.scheduleStatus = wf.workflowStatus;
    }
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

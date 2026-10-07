import User from '../models/User.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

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
      role: role || 'normal_student',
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

    // FIXED: Check boolean isActive property from DB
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

    res.json({
      token,
      user: {
        id: user._id,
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
    const { email } = req.body;

    // 1. Check if user exists
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'User with this email does not exist.' });
    }

    // 2. Generate a 6-digit OTP code
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    // 3. Save OTP and expiration (e.g., 10 mins) to user document
    user.resetOtp = otp;
user.resetOtpExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
    await user.save();

    // (Optional) Send email if configured...

    // 4. Return OTP in Postman response message
    return res.status(200).json({
      message: 'OTP sent successfully.',
      otp: otp // <--- Returned here for Postman testing
    });

  } catch (error) {
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Req 2 Part B: Reset Password via OTP
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const user = await User.findOne({ email });

    if (!user || !user.resetOtp || user.resetOtpExpires < Date.now()) {
      return res.status(400).json({ message: 'Invalid or expired OTP.' });
    }

    if (user.resetOtp !== String(otp)) {
  return res.status(400).json({ message: 'Invalid OTP.' });
}

    user.password = await bcrypt.hash(newPassword, 10);
    user.resetOtp = undefined;
    user.resetOtpExpires = undefined;
    await user.save();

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

    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
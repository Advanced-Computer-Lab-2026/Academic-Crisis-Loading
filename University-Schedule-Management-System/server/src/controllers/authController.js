const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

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

    if (user.status !== 'active') {
      return res.status(403).json({ message: 'Account deactivated. Login blocked.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials.' });

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET || 'supersecretkey123',
      { expiresIn: '1d' }
    );

    res.json({ token, user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Req 3: Logout
export const logout = async (req, res) => {
  res.json({ message: 'Logged out successfully.' });
};

// Req 2 Part A: Request OTP
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    user.resetOtp = await bcrypt.hash(otp, 10);
    user.resetOtpExpires = Date.now() + 10 * 60 * 1000;
    await user.save();

    console.log(`[OTP SENT TO ${email}]: ${otp}`);

    res.json({ message: 'One-time password (OTP) sent to your GUC email.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Req 2 Part B: Reset Password via OTP
exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const user = await User.findOne({ email });

    if (!user || !user.resetOtp || user.resetOtpExpires < Date.now()) {
      return res.status(400).json({ message: 'Invalid or expired OTP.' });
    }

    const isValid = await bcrypt.compare(otp, user.resetOtp);
    if (!isValid) return res.status(400).json({ message: 'Invalid OTP.' });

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
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('-password -resetOtp -resetOtpExpires')
      .populate('assignedAdvisor', 'name email');

    if (!user) return res.status(404).json({ message: 'User profile not found.' });

    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
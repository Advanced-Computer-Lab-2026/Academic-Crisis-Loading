const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Req 1: Login using GUC Email and Password
exports.login = async (req, res) => {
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
exports.logout = async (req, res) => {
  res.json({ message: 'Logged out successfully.' });
};
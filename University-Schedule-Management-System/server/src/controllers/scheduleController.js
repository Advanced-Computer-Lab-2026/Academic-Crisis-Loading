const User = require('../models/User');

// Req 49: Download or view processed schedule for normal/advising students
exports.getProcessedSchedule = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('name studentId major schedule scheduleStatus role');

    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (user.role !== 'Normal Student' && user.role !== 'Advising Student') {
      return res.status(403).json({ message: 'Only students can access a processed schedule.' });
    }

    res.json({
      studentName: user.name,
      studentId: user.studentId,
      major: user.major,
      scheduleStatus: user.scheduleStatus,
      schedule: user.schedule || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
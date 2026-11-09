import User from '../models/User.js';

// Req 31 & Req 49: View/Download processed schedule for normal/advising students
export const getProcessedSchedule = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select(
      'fullName name studentId major schedule scheduleStatus role'
    );

    if (!user) return res.status(404).json({ message: 'User not found.' });

    // 1. Role Access Check (Matching database snake_case format)
    const isNormal = user.role === 'normal_student';
    const isAdvising = user.role === 'advising_student' || user.role === 'advising-student';

    if (!isNormal && !isAdvising) {
      return res.status(403).json({ message: 'Only students can access a processed schedule.' });
    }

    // 2. Schedule Status Visibility Enforcement (Req 31)
    // Normal students require 'Final Processed' (or 'Processed') status.
    // Advising students require 'Ready for Student Review' or 'Final Processed' status.
    const validStatusForNormal = ['Final Processed', 'Processed', 'final_processed', 'Schedule Assigned',
      // a swap in progress / finished never takes the processed schedule away
      'Swap Request Open', 'Swap Completed', 'Swap Withdrawn', 'Swap Expired'];
    const validStatusForAdvising = [
      'Ready for Student Review',
      'Final Processed',
      'Processed',
      'ready_for_student_review',
      'final_processed'
    ];

    if (isNormal && (!user.scheduleStatus || !validStatusForNormal.includes(user.scheduleStatus))) {
      return res.status(403).json({
        message: 'Your schedule has not been finalized yet.'
      });
    }

    if (isAdvising && (!user.scheduleStatus || !validStatusForAdvising.includes(user.scheduleStatus))) {
      return res.status(403).json({
        message: 'Your schedule draft is incomplete or pending review by your advisor/coordinator.'
      });
    }

    // 3. Return Schedule Details
    res.json({
      studentName: user.fullName || user.name,
      studentId: user.studentId,
      major: user.major,
      scheduleStatus: user.scheduleStatus,
      schedule: user.schedule || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
import { StudentProfile } from '../models/Student.js';
import { User } from '../models/User.js';

export async function getAdvisingStudents(req, res, next) {
  try {
    const {
      advisorId,
      major,
      reason,
      status,
      requestType,
      search
    } = req.query;

    const profileQuery = {};
    if (advisorId) profileQuery.assignedAdvisor = advisorId;
    if (reason) profileQuery.advisingReason = reason;
    if (status) profileQuery.workflowStatus = status;
    if (requestType) profileQuery.pendingRequestType = requestType;

    let userIds = [];
    if (major || search) {
      const userQuery = {};
      if (major) userQuery.major = major;
      if (search) {
        const searchRegex = new RegExp(search, 'i');
        userQuery.$or = [
          { studentId: { $regex: searchRegex } },
          { name: { $regex: searchRegex } },
          { email: { $regex: searchRegex } }
        ];
      }
      const matchingUsers = await User.find({ $and: [userQuery] }).select('_id').lean();
      userIds = matchingUsers.map(u => u._id);
    }

    if (userIds.length > 0 || (major || search)) {
      profileQuery.user = { $in: userIds };
    }

    const students = await StudentProfile.find(profileQuery)
      .populate('user', 'name email studentId major')
      .populate('assignedAdvisor', 'name')
      .lean();

    const result = students.map(s => ({
      studentId: s.user?.studentId,
      studentName: s.user?.name,
      studentEmail: s.user?.email,
      major: s.user?.major,
      assignedAdvisor: s.assignedAdvisor?.name,
      workflowStatus: s.workflowStatus,
      advisingReason: s.advisingReason,
      pendingRequestType: s.pendingRequestType,
      blockingStep: s.blockingStep,
      lastUpdate: s.lastUpdate
    }));

    res.json({ students: result });
  } catch (err) {
    next(err);
  }
}

export async function getStudentDetails(req, res, next) {
  try {
    const { id } = req.params;

    const profile = await StudentProfile.findById(id)
      .populate('user', 'name email studentId major')
      .populate('assignedAdvisor', 'name')
      .lean();

    if (!profile) {
      return res.status(404).json({ message: 'Student profile not found' });
    }

    res.json({
      student: {
        personalInfo: {
          name: profile.user?.name,
          email: profile.user?.email,
          studentId: profile.user?.studentId,
          major: profile.user?.major,
        },
        advisingInfo: {
          assignedAdvisor: profile.assignedAdvisor?.name,
          workflowStatus: profile.workflowStatus,
          advisingReason: profile.advisingReason,
          pendingRequestType: profile.pendingRequestType,
          blockingStep: profile.blockingStep,
          lastUpdate: profile.lastUpdate,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

import StudentProfile from '../models/Student.js';
import { User } from '../models/User.js';
import Joi from 'joi';
import mongoose from 'mongoose';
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

const emailSchema = Joi.object({
  email: Joi.string().trim().lowercase().email()
    .pattern(/^[^@]+@guc\.edu\.eg$/).required()
});

function publicAdvisor(advisor) {
  return {
    id: advisor._id.toString(),
    name: advisor.name || advisor.fullName,
    email: advisor.email,
    isAdvisingAdvisor: advisor.isAdvisingAdvisor === true
  };
}

// Resolve an existing advisor's full name before the Coordinator adds them.
export async function lookupAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const advisor = await User.findOne({ email: value.email, role: 'advisor' });
    if (!advisor) return res.status(404).json({ message: 'Advisor not found' });

    res.json({ advisor: publicAdvisor(advisor) });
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
export async function addAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    // Conditional update ensures simultaneous additions cannot both succeed.
    const advisor = await User.findOneAndUpdate(
      { email: value.email, role: 'advisor', isAdvisingAdvisor: { $ne: true } },
      { $set: { isAdvisingAdvisor: true } },
      { new: true, runValidators: true }
    );
    if (!advisor) {
      const existing = await User.findOne({ email: value.email, role: 'advisor' });
      if (!existing) return res.status(404).json({ message: 'Advisor not found' });
      return res.status(409).json({ message: 'Advisor is already in the advising system' });
    }

    res.status(201).json({ advisor: publicAdvisor(advisor) });
  } catch (err) {
    next(err);
  }
}
const removeAdvisorSchema = Joi.object({
  email: Joi.string().email().trim().lowercase().required()
});

function userLookup(idOrStudentId) {
  if (mongoose.Types.ObjectId.isValid(idOrStudentId)) {
    return { _id: idOrStudentId };
  }
  return { studentId: idOrStudentId };
}

function requesterLookup(req) {
  const id =
    req.get('x-user-id') ||
    req.get('x-requester-id') ||
    req.get('x-actor-id') ||
    req.query.viewerId ||
    req.query.requesterId;
  if (id) return userLookup(id);

  const email = req.get('x-user-email') || req.get('x-requester-email') || req.query.viewerEmail;
  if (email) return { email: email.trim().toLowerCase() };

  return null;
}

function normalizeRole(role) {
  return role ? role.replace(/_/g, '-') : '';
}

function removedAdvisorResponse(user, unassignedStudentsCount = 0) {
  return {
    id: user._id.toString(),
    name: user.name || user.fullName,
    fullName: user.fullName || user.name,
    email: user.email,
    role: user.role,
    isAdvisingAdvisor: !user.removedFromAdvisingSystemAt,
    unassignedStudentsCount
  };
}

// DELETE /api/advisors
export async function removeAdvisor(req, res, next) {
  try {
    const requesterCriteria = requesterLookup(req);
    if (!requesterCriteria) {
      return res.status(401).json({ message: 'Requester identity is required' });
    }

    const requester = await User.findOne(requesterCriteria);
    if (!requester) return res.status(401).json({ message: 'Requester not found' });
    if (normalizeRole(requester.role) !== 'coordinator') {
      return res.status(403).json({ message: 'Only coordinators can remove advisors' });
    }

    const { value, error } = removeAdvisorSchema.validate({
      email: req.body?.email || req.query.email
    });
    if (error) return res.status(400).json({ message: error.message });
    if (!value.email.endsWith('@guc.edu.eg') || value.email.endsWith('@student.guc.edu.eg')) {
      return res.status(400).json({ message: 'Advisor email must be a staff GUC email' });
    }

    const advisor = await User.findOne({ email: value.email });
    if (!advisor || normalizeRole(advisor.role) !== 'advisor') {
      return res.status(404).json({ message: 'Advisor not found' });
    }
    if (advisor.removedFromAdvisingSystemAt) {
      return res.status(409).json({ message: 'Advisor is already removed from the advising system' });
    }

    advisor.isAdvisingAdvisor = false;
    advisor.removedFromAdvisingSystemAt = new Date();
    await advisor.save();

    const unassignment = await User.updateMany(
      { assignedAdvisor: advisor._id },
      { $unset: { assignedAdvisor: '' } }
    );

    res.json({
      advisor: removedAdvisorResponse(advisor, unassignment.modifiedCount || 0),
      message: 'Advisor removed from the advising system'
    });
  } catch (err) { next(err); }
}


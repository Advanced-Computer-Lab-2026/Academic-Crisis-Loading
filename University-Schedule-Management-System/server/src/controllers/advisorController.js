import Joi from 'joi';
import mongoose from 'mongoose';
import { User } from '../models/User.js';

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

function publicAdvisor(user, unassignedStudentsCount = 0) {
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
      advisor: publicAdvisor(advisor, unassignment.modifiedCount || 0),
      message: 'Advisor removed from the advising system'
    });
  } catch (err) { next(err); }
}




import mongoose from 'mongoose';
import Joi from 'joi';
import * as StudentModule from '../models/Student.js';
import { User } from '../models/User.js';
import { ALL_STATUSES } from '../models/Workflow.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';
import { userFilter, resolveUserId } from '../utils/resolveRef.js';
import {
  sendAdvisorAddedEmail,
  sendAdvisorRemovedEmail
} from '../services/emailService.js';

const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const STUDENT_ROLES = ['normal_student', 'advising_student'];
const STUDENT_ONLY = { role: { $in: STUDENT_ROLES } };

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/advisors/students
export async function getAdvisingStudents(req, res, next) {
  try {
    const { advisor, major, reason, status, requestType, search, limit, offset } = req.query;

    if (status && !ALL_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const filter = { ...STUDENT_ONLY, studentType: 'advising' };
    
    // REQUIREMENT: Filter advising students by Advisor name
    if (advisor && advisor.trim()) {
      const advisorNameRx = new RegExp(escapeRegex(advisor.trim()), 'i');
      const advisors = await User.find({
        role: 'advisor',
        $or: [{ name: advisorNameRx }, { fullName: advisorNameRx }]
      }).select('_id').lean();
      if (!advisors.length) return res.status(404).json({ message: 'Advisor not found' });
      filter.assignedAdvisor = { $in: advisors.map(a => a._id) };
    }
    
    // REQUIREMENT: Filter by major, advising reason, pending-request type
    if (major) filter.major = new RegExp(`^${escapeRegex(major.trim())}$`, 'i');
    if (reason) filter.advisingReason = reason;
    if (requestType) filter.pendingRequestType = requestType;
    
    // REQUIREMENT: Search for an advising student using the student ID, full name or GUC email
    // Supports XX-XXXX format automatically via standard string matching
    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ studentId: rx }, { fullName: rx }, { email: rx }];
    }

     
    const students = await Student.find(filter)
      .populate('assignedAdvisor', 'fullName')
      .sort({ fullName: 1 })
      .skip(offset ? parseInt(offset) : 0)
      .limit(limit ? parseInt(limit) : 0)
      .lean();

    const wfMap = await latestWorkflowByStudent(students.map((s) => s._id));

    let result = students.map((s) => {
      const wf = calculateWorkflow(s, wfMap.get(String(s._id)));
      return {
        id: s._id,
        studentId: s.studentId, // Ensure this matches XX-XXXX in DB
        fullName: s.fullName,
        studentEmail: s.email,
        major: s.major,
        assignedAdvisor: s.assignedAdvisor?.fullName ?? null,
        workflowStatus: wf.workflowStatus,
        advisingReason: s.advisingReason ?? null,
        pendingRequestType: s.pendingRequestType ?? null,
        blockingStep: wf.blockingStep,
        lastUpdate: wf.lastUpdate
      };
    });

    if (status) result = result.filter((r) => r.workflowStatus === status);

    res.json({ count: result.length, students: result });
  } catch (err) {
    next(err);
  }
}

// GET /api/advisors/students/:id
export async function getStudentDetails(req, res, next) {
  try {
    const ref = userFilter(req.params.id);
    if (!ref) {
      return res.status(400).json({ message: 'Invalid student id' });
    }

    // Include populates for scheduling preferences or courses if they are refs in your schema
    const s = await Student.findOne({ ...ref, ...STUDENT_ONLY })
      .populate('assignedAdvisor', 'fullName')
      .lean();
      
    if (!s) return res.status(404).json({ message: 'Student profile not found' });

    const wf = calculateWorkflow(s, (await latestWorkflowByStudent([s._id])).get(String(s._id)));

    res.json({
      student: {
        personalInfo: {
          name: s.fullName,
          email: s.email,
          studentId: s.studentId,
          major: s.major
        },
        advisingInfo: {
          assignedAdvisor: s.assignedAdvisor?.fullName ?? null,
          workflowStatus: wf.workflowStatus,
          advisingReason: s.advisingReason ?? null,
          pendingRequestType: s.pendingRequestType ?? null,
          blockingStep: wf.blockingStep,
          lastUpdate: wf.lastUpdate
        },
        // REQUIREMENT: view an advising student's failed and unattended courses as mandatory-course candidates
        academicInfo: {
          failedCourses: s.failedCourses || [],
          unattendedCourses: s.unattendedCourses || []
        },
        // REQUIREMENT: view an advising student's submitted scheduling preferences
        schedulingPreferences: s.schedulingPreferences ? {
          preferences: s.schedulingPreferences.preferences || [],
          priorityOrder: s.schedulingPreferences.priorityOrder || [],
          lastUpdate: s.schedulingPreferences.lastUpdate || null
        } : null
      }
    });
  } catch (err) {
    next(err);
  }
}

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

// POST /api/advisors (or similar route mapping)
export async function addAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const advisor = await User.findOneAndUpdate(
      { email: value.email, role: 'advisor', isAdvisingAdvisor: { $ne: true } },
      {
        $set: { isAdvisingAdvisor: true },$unset: { removedFromAdvisingSystemAt: 1 }
      },
      { new: true, runValidators: true }
    );
    
    if (!advisor) {
      const existing = await User.findOne({ email: value.email, role: 'advisor' });
      if (!existing) return res.status(404).json({ message: 'Advisor not found' });
      return res.status(409).json({ message: 'Advisor is already in the advising system' });
    }

    // REQUIREMENT: receive an email when I am added to or removed from the advising system
    try {
      await sendAdvisorAddedEmail(advisor.email, advisor.name || advisor.fullName);
    } catch (emailErr) {
      console.error('Failed to send addition email to advisor:', emailErr);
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
    isAdvisingAdvisor: user.isAdvisingAdvisor === true,
    unassignedStudentsCount
  };
}

// DELETE /api/advisors
export async function removeAdvisor(req, res, next) {
  try {
    const requesterCriteria = requesterLookup(req);
    if (!requesterCriteria && !req.user?.id && !req.user?._id) {
      return res.status(401).json({ message: 'Requester identity is required' });
    }

    const requester = req.user?.id || req.user?._id
      ? await User.findById(req.user.id || req.user._id)
      : await User.findOne(requesterCriteria);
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
    if (advisor.isAdvisingAdvisor !== true) {
      return res.status(409).json({ message: 'Advisor is already removed from the advising system' });
    }

    advisor.isAdvisingAdvisor = false;
    advisor.removedFromAdvisingSystemAt = new Date();
    await advisor.save();

    const unassignment = await User.updateMany(
      { assignedAdvisor: advisor._id },
      { $unset: { assignedAdvisor: '' } }
    );

    // REQUIREMENT: receive an email when I am added to or removed from the advising system
    try {
      await sendAdvisorRemovedEmail(advisor.email, advisor.name || advisor.fullName);
    } catch (emailErr) {
      console.error('Failed to send removal email to advisor:', emailErr);
    }

    res.json({
      advisor: removedAdvisorResponse(advisor, unassignment.modifiedCount || 0),
      message: 'Advisor removed from the advising system'
    });
  } catch (err) { next(err); }
}

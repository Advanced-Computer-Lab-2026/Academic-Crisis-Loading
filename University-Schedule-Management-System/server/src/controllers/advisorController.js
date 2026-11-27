import mongoose from 'mongoose';
import Joi from 'joi';
import * as StudentModule from '../models/Student.js';
import { User } from '../models/User.js';
import Workflow, { ALL_STATUSES } from '../models/Workflow.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';
import { userFilter, resolveUserId } from '../utils/resolveRef.js';
import { notifyUser } from '../services/notificationService.js';
import {
  sendAdvisorAddedEmail,
  sendAdvisorRemovedEmail
} from '../services/emailService.js';

const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const STUDENT_ROLES = ['normal_student', 'advising_student'];
const STUDENT_ONLY = { role: { $in: STUDENT_ROLES } };

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compact = (value) => String(value ?? '').trim();
const uniqSorted = (values) =>
  [...new Set(values.map((value) => compact(value)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));

async function resolveAdvisorFilter(advisor, req) {
  const value = compact(advisor);
  if (!value) return null;

  if (['me', 'mine', 'my'].includes(value.toLowerCase())) {
    const id = req.user?.id || req.user?._id;
    if (!id) return { error: { status: 401, message: 'Advisor identity is required' } };
    return { ids: [id] };
  }

  if (mongoose.isValidObjectId(value)) {
    const advisorDoc = await User.findOne({ _id: value, role: 'advisor' }).select('_id').lean();
    if (!advisorDoc) return { error: { status: 404, message: 'Advisor not found' } };
    return { ids: [advisorDoc._id] };
  }

  const advisorRx = new RegExp(escapeRegex(value), 'i');
  const advisors = await User.find({
    role: 'advisor',
    $or: [{ name: advisorRx }, { fullName: advisorRx }, { email: advisorRx }]
  }).select('_id').lean();
  if (!advisors.length) return { error: { status: 404, message: 'Advisor not found' } };
  return { ids: advisors.map((a) => a._id) };
}

async function buildAdvisingStudentFilterOptions(req) {
  const base = { ...STUDENT_ONLY, studentType: 'advising' };
  const [advisors, students] = await Promise.all([
    User.find({ role: 'advisor' })
      .select('name fullName email')
      .sort({ fullName: 1, name: 1 })
      .lean(),
    Student.find(base)
      .select('_id major advisingReason pendingRequestType scheduleStatus workflowStatus')
      .lean()
  ]);

  const wfMap = await latestWorkflowByStudent(students.map((s) => s._id));
  const scheduleStatuses = students.map((s) => {
    const wf = calculateWorkflow(s, wfMap.get(String(s._id)));
    return s.scheduleStatus || wf.workflowStatus;
  });

  return {
    advisors: advisors.map((a) => ({
      id: a._id.toString(),
      name: a.fullName || a.name,
      email: a.email
    })),
    currentAdvisorId: req.user?.role === 'advisor' && (req.user?.id || req.user?._id)
      ? String(req.user.id || req.user._id)
      : null,
    majors: uniqSorted(students.map((s) => s.major)),
    advisingReasons: uniqSorted(students.map((s) => s.advisingReason)),
    scheduleStatuses: uniqSorted(scheduleStatuses),
    pendingRequestTypes: uniqSorted(students.map((s) => s.pendingRequestType))
  };
}

// GET /api/advisors/students
export async function getAdvisingStudents(req, res, next) {
  try {
    const { advisor, major, reason, status, scheduleStatus, requestType, search, limit, offset } = req.query;

    if (status && !ALL_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const filter = { ...STUDENT_ONLY, studentType: 'advising' };
    
    // REQUIREMENT: Filter advising students by Advisor; `advisor=me` means my assigned students.
    const advisorFilter = await resolveAdvisorFilter(advisor, req);
    if (advisorFilter?.error) {
      return res.status(advisorFilter.error.status).json({ message: advisorFilter.error.message });
    }
    if (advisorFilter?.ids?.length) {
      filter.assignedAdvisor = { $in: advisorFilter.ids };
    }
    
    // REQUIREMENT: Filter by major, advising reason and pending-request type.
    if (major) filter.major = new RegExp(`^${escapeRegex(compact(major))}$`, 'i');
    if (reason) filter.advisingReason = new RegExp(`^${escapeRegex(compact(reason))}$`, 'i');
    if (requestType) filter.pendingRequestType = new RegExp(`^${escapeRegex(compact(requestType))}$`, 'i');
    
    // REQUIREMENT: Search for an advising student using the student ID, full name or GUC email
    // Supports XX-XXXX format automatically via standard string matching
    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ studentId: rx }, { fullName: rx }, { email: rx }];
    }

     
    const students = await Student.find(filter)
      .populate('assignedAdvisor', 'fullName name email')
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
        currentSemester: s.currentSemester ?? null,
        assignedAdvisor: s.assignedAdvisor ? {
          id: s.assignedAdvisor._id?.toString(),
          fullName: s.assignedAdvisor.fullName || s.assignedAdvisor.name,
          email: s.assignedAdvisor.email
        } : null,
        workflowStatus: wf.workflowStatus,
        scheduleStatus: s.scheduleStatus || wf.workflowStatus,
        advisingReason: s.advisingReason ?? null,
        pendingRequestType: s.pendingRequestType ?? null,
        blockingStep: wf.blockingStep,
        lastUpdate: wf.lastUpdate
      };
    });

    if (status) result = result.filter((r) => r.workflowStatus === status);
    if (scheduleStatus) {
      result = result.filter((r) => String(r.scheduleStatus || '').toLowerCase() === compact(scheduleStatus).toLowerCase());
    }

    res.json({
      count: result.length,
      students: result,
      filterOptions: await buildAdvisingStudentFilterOptions(req)
    });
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
    const s = await Student.findOne({ ...ref, ...STUDENT_ONLY, studentType: 'advising' })
      .populate('assignedAdvisor', 'fullName name email')
      .lean();
      
    if (!s) return res.status(404).json({ message: 'Student profile not found' });

    const wf = calculateWorkflow(s, (await latestWorkflowByStudent([s._id])).get(String(s._id)));

    res.json({
      student: {
        personalInfo: {
          name: s.fullName,
          email: s.email,
          studentId: s.studentId,
          major: s.major,
          currentSemester: s.currentSemester,
          academicStanding: s.academicStanding,
          faculty: s.faculty,
          gpa: s.gpa ?? s.academicHistory?.gpa ?? null,
          studyGroup: s.studyGroup ?? null
        },
        advisingInfo: {
          assignedAdvisor: s.assignedAdvisor ? {
            id: s.assignedAdvisor._id?.toString(),
            fullName: s.assignedAdvisor.fullName || s.assignedAdvisor.name,
            email: s.assignedAdvisor.email
          } : null,
          workflowStatus: wf.workflowStatus,
          scheduleStatus: s.scheduleStatus || wf.workflowStatus,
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

// REQUIREMENT: when a valid email is entered, the advisor's FULL name is displayed.
function publicAdvisor(advisor) {
  return {
    id: advisor._id.toString(),
    name: advisor.fullName || advisor.name,
    email: advisor.email,
    isAdvisingAdvisor: advisor.isAdvisingAdvisor === true
  };
}

// What a membership change touches: students that would be unassigned on removal, and the
// schedule activity this advisor recorded (kept in the history whatever happens to membership).
export async function advisorMembershipImpact(advisorId) {
  const [assignedStudents, workflowActions, draftActions] = await Promise.all([
    User.countDocuments({ assignedAdvisor: advisorId }),
    Workflow.countDocuments({ performedBy: advisorId }),
    ScheduleDraft.aggregate([
      { $match: { 'history.by': advisorId } },
      { $project: { n: { $size: { $filter: { input: '$history', cond: { $eq: ['$$this.by', advisorId] } } } } } },
      { $group: { _id: null, n: { $sum: '$n' } } }
    ])
  ]);
  return {
    assignedStudents,
    activityRecords: Math.max(workflowActions, draftActions[0]?.n ?? 0)
  };
}

// GET /api/advisors/lookup?email=...
export async function lookupAdvisor(req, res, next) {
  try {
    const { value, error } = emailSchema.validate(req.query, { abortEarly: false });
    if (error) return res.status(400).json({ message: 'Enter a valid GUC staff email (name@guc.edu.eg)' });

    const advisor = await User.findOne({ email: value.email, role: 'advisor' });
    if (!advisor) return res.status(404).json({ message: 'No advisor account uses this GUC email' });

    res.json({ advisor: publicAdvisor(advisor), impact: await advisorMembershipImpact(advisor._id) });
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

    await notifyUser(advisor._id, {
      type: 'advising-membership',
      title: 'Added to the advising system',
      message: 'Your coordinator has added you to the advising system. You can now view and manage your assigned advising students.'
    });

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

    // REQUIREMENT: removing an advisor does not delete their previous actions from the schedule
    // activity history. Only the membership flag changes; the account, workflow entries and
    // schedule-draft history (which also keep a name/email snapshot) are left untouched.
    advisor.isAdvisingAdvisor = false;
    advisor.removedFromAdvisingSystemAt = new Date();
    await advisor.save();
    const { activityRecords } = await advisorMembershipImpact(advisor._id);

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

    await notifyUser(advisor._id, {
      type: 'advising-membership',
      title: 'Removed from the advising system',
      message: 'Your coordinator has removed you from the advising system. You no longer have access to advising services. Contact your coordinator if you have questions.'
    });

    res.json({
      advisor: removedAdvisorResponse(advisor, unassignment.modifiedCount || 0),
      preservedActivityRecords: activityRecords,
      message: 'Advisor removed from the advising system'
    });
  } catch (err) { next(err); }
}

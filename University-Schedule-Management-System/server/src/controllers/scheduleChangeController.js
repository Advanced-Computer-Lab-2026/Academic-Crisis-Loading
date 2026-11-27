import Joi from 'joi';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Term } from '../models/Term.js';
import { Registration } from '../models/Registration.js';
import { CourseOffering } from '../models/CourseOffering.js';
import AdvisingSlotChangeRequest from '../models/AdvisingSlotChangeRequest.js';
import { getCurrentWorkflow, recordWorkflowAction } from './workflowController.js';
import { notifyUser } from '../services/notificationService.js';
import { currentTermDraftStatus, applyDraftStatus } from '../services/currentDraftStatus.js';

const componentTypes = ['lecture', 'tutorial', 'lab'];
const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const yearForOffering = year => String(year).replace('-', '/');
const normalizedCode = value => String(value ?? '').replace(/\s+/g, '').toUpperCase();
const requestStatuses = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  resolved: 'Rejected',
  cancelled: 'Withdrawn'
};
const requestSchema = Joi.object({
  courseCode: Joi.string().trim().min(1).max(30).required(),
  componentType: Joi.string().valid(...componentTypes).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  day: Joi.string().valid(...days).required(),
  startTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
  endTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
  room: Joi.string().trim().allow('').max(80).default(''),
  preferenceNote: Joi.string().trim().max(500).allow('', null).default('')
}).unknown(false);

function isAdvisingStudent(user) {
  const role = String(user.role || '').replace(/_/g, '-');
  return ['advising-student'].includes(role) && user.studentType === 'advising';
}

async function loadCurrentTerm() {
  const now = new Date();
  return Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
    .sort({ termStart: -1 })
    .lean();
}

function statusResult(workflow, student, draftStatus = null) {
  return applyDraftStatus(workflowStatusResult(workflow, student), draftStatus);
}

function workflowStatusResult(workflow, student) {
  const statuses = [student.workflowStatus, student.scheduleStatus, workflow?.workflowStatus];
  if (statuses.some(status => ['Ready for Student Review', 'ready_for_student_review'].includes(status))) {
    return 'Ready for Student Review';
  }
  const processedStatus = statuses.find(status =>
    ['Processed', 'Final Processed', 'final_processed'].includes(status)
  );
  if (processedStatus) return processedStatus === 'final_processed' ? 'Final Processed' : processedStatus;
  if (statuses.includes('Change Request Pending')) return 'Ready for Student Review';
  return workflow?.workflowStatus ?? student.workflowStatus ?? student.scheduleStatus ?? 'Not Started';
}

async function loadSelf(req, res) {
  const user = await User.findById(req.user.id).select('role studentType workflowStatus scheduleStatus assignedAdvisor name fullName studentId').lean();
  if (!user) {
    res.status(404).json({ message: 'Student account not found' });
    return null;
  }
  if (!isAdvisingStudent(user)) {
    res.status(403).json({ message: 'Only Advising Students can submit schedule change requests' });
    return null;
  }
  return user;
}

function publicRequest(request) {
  const offering = request.courseOffering && typeof request.courseOffering === 'object'
    ? request.courseOffering
    : null;
  const course = request.course && typeof request.course === 'object'
    ? request.course
    : null;
  const reviewedBy = request.reviewedBy && typeof request.reviewedBy === 'object'
    ? request.reviewedBy
    : null;

  return {
    id: String(request._id),
    courseCode: request.courseCode || offering?.courseCode || course?.code || '',
    courseName: request.courseName || offering?.courseName || course?.name || '',
    componentType: request.activityType || request.componentType,
    currentSlot: request.currentSlot || {
      groupNumber: request.fromGroupNumber,
      day: '',
      startTime: '',
      endTime: '',
      room: ''
    },
    preferenceNote: request.preferenceNote || '',
    status: requestStatuses[request.status] || request.status,
    academicYear: request.academicYear || offering?.academicYear || '',
    season: request.season || offering?.term || '',
    response: {
      message: request.responseNote || '',
      responderName: reviewedBy?.fullName || reviewedBy?.name || '',
      responderRole: reviewedBy?.role || '',
      respondedAt: request.reviewedAt || null
    },
    replacementSlot: request.replacementSlot || null,
    createdAt: request.createdAt || request.submittedAt
  };
}

// GET /api/schedule-changes/me
export async function getMyScheduleChangeRequests(req, res, next) {
  try {
    const student = await loadSelf(req, res);
    if (!student) return;

    const workflow = await getCurrentWorkflow({ ...student, _id: new mongoose.Types.ObjectId(req.user.id) });
    const draftStatus = await currentTermDraftStatus(req.user.id);
    const requests = await AdvisingSlotChangeRequest.find({
      student: req.user.id
    })
      .populate('courseOffering', 'courseCode courseName academicYear term')
      .populate('course', 'code name')
      .populate('reviewedBy', 'fullName name role')
      .sort({ createdAt: -1 })
      .lean();
    const term = await loadCurrentTerm();
    if (!term) {
      return res.json({
        eligible: false,
        status: statusResult(workflow, student, draftStatus),
        message: 'No term is currently in progress',
        requests: requests.map(publicRequest)
      });
    }

    const currentStatus = statusResult(workflow, student, draftStatus);
    const now = new Date();
    const beforeDeadline = Boolean(term.advisingDeadline) && now < new Date(term.advisingDeadline);
    const eligible = currentStatus === 'Ready for Student Review' && beforeDeadline;

    res.json({
      eligible,
      status: currentStatus,
      deadline: term.advisingDeadline || null,
      message: !beforeDeadline
        ? 'The advising deadline has passed'
        : currentStatus !== 'Ready for Student Review'
          ? 'Schedule changes are available only while your schedule is Ready for Student Review'
          : null,
      requests: requests.map(publicRequest)
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/schedule-changes
export async function createScheduleChangeRequest(req, res, next) {
  try {
    const { value, error } = requestSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const student = await loadSelf(req, res);
    if (!student) return;

    const workflow = await getCurrentWorkflow({ ...student, _id: new mongoose.Types.ObjectId(req.user.id) });
    const draftStatus = await currentTermDraftStatus(req.user.id);
    const currentStatus = statusResult(workflow, student, draftStatus);
    if (currentStatus !== 'Ready for Student Review') {
      return res.status(403).json({
        message: 'A schedule change can be requested only while your schedule is Ready for Student Review'
      });
    }

    const term = await loadCurrentTerm();
    if (!term) return res.status(403).json({ message: 'No term is currently in progress' });
    if (!term.advisingDeadline) {
      return res.status(503).json({ message: 'No advising deadline is configured for this term. Contact your coordinator.' });
    }
    if (new Date() >= new Date(term.advisingDeadline)) {
      return res.status(403).json({
        message: 'The advising deadline has passed',
        deadline: term.advisingDeadline
      });
    }

    const registrations = await Registration.find({ student: req.user.id }).populate('course', 'code name');
    const registration = registrations.find(item => normalizedCode(item.course?.code) === normalizedCode(value.courseCode));
    if (!registration?.course) {
      return res.status(404).json({ message: 'You are not registered in that course' });
    }

    const groupField = {
      lecture: 'lectureGroup',
      tutorial: 'tutorialGroup',
      lab: 'labGroup'
    }[value.componentType];
    if (Number(registration[groupField]) !== value.groupNumber) {
      return res.status(400).json({ message: 'The selected group is not currently assigned to you' });
    }

    const offering = await CourseOffering.findOne({
      course: registration.course._id,
      academicYear: yearForOffering(term.academicYear),
      term: term.season,
      status: 'published'
    }).lean();
    if (!offering) {
      return res.status(404).json({ message: 'No published offering was found for this course in the current term' });
    }

    const slot = (offering.slots || []).find(item =>
      item.type === value.componentType &&
      Number(item.groupNumber) === value.groupNumber &&
      item.day === value.day &&
      item.startTime === value.startTime &&
      item.endTime === value.endTime &&
      String(item.room || '') === value.room
    );
    if (!slot) {
      return res.status(400).json({ message: 'The selected meeting does not match your currently assigned slot' });
    }

    const now = new Date();
    const request = await AdvisingSlotChangeRequest.create({
      student: req.user.id,
      term: term._id,
      registration: registration._id,
      course: registration.course._id,
      courseOffering: offering._id,
      activityType: value.componentType,
      fromGroupNumber: slot.groupNumber,
      toGroupNumber: null,
      preferenceNote: value.preferenceNote || '',
      currentSlot: {
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room || ''
      },
      courseCode: registration.course.code,
      courseName: registration.course.name || '',
      academicYear: term.academicYear,
      season: term.season,
      submittedAt: now,
      status: 'pending'
    });

    try {
      await recordWorkflowAction({
        student: { ...student, _id: new mongoose.Types.ObjectId(req.user.id) },
        action: 'Schedule Change Request Submitted',
        toStatus: 'Change Request Pending',
        performedBy: req.user.id
      });
    } catch (err) {
      await AdvisingSlotChangeRequest.deleteOne({ _id: request._id });
      throw err;
    }

    if (student.assignedAdvisor) {
      await notifyUser(student.assignedAdvisor, {
        type: 'slot-change-submitted', title: 'Slot-change request submitted',
        message: `${student.fullName || student.name || 'An advising student'}${student.studentId ? ` (${student.studentId})` : ''} requested a slot change for ${request.courseCode}.`
      });
    }

    res.status(201).json({
      message: 'Your schedule change request was submitted. Your assigned slot has not been changed.',
      request: publicRequest(request)
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/schedule-changes/:requestId/withdraw
export async function withdrawScheduleChangeRequest(req, res, next) {
  try {
    const student = await loadSelf(req, res);
    if (!student) return;
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(400).json({ message: 'Invalid schedule change request ID' });
    }

    const filter = {
      _id: req.params.requestId,
      student: req.user.id,
      status: 'pending'
    };
    const request = await AdvisingSlotChangeRequest.findOneAndUpdate(
      filter,
      { $set: { status: 'withdrawn' } },
      { new: true, runValidators: true }
    ).lean();

    if (!request) {
      const existing = await AdvisingSlotChangeRequest.findOne({
        _id: req.params.requestId,
        student: req.user.id
      }).lean();
      if (!existing) return res.status(404).json({ message: 'Schedule change request not found' });
      return res.status(409).json({
        message: `Only a Pending request may be withdrawn. This request is ${requestStatuses[existing.status] || existing.status}.`
      });
    }

    try {
      const anotherPendingRequest = await AdvisingSlotChangeRequest.findOne({
        student: req.user.id,
        term: request.term,
        status: 'pending'
      }).lean();
      await recordWorkflowAction({
        student: { ...student, _id: new mongoose.Types.ObjectId(req.user.id) },
        action: 'Schedule Change Request Withdrawn',
        toStatus: anotherPendingRequest ? 'Change Request Pending' : 'Ready for Student Review',
        performedBy: req.user.id
      });
    } catch (err) {
      await AdvisingSlotChangeRequest.findOneAndUpdate(
        { _id: request._id, student: req.user.id, status: 'withdrawn' },
        { $set: { status: 'pending' } },
        { runValidators: true }
      );
      throw err;
    }

    if (student.assignedAdvisor) {
      await notifyUser(student.assignedAdvisor, {
        type: 'slot-change-withdrawn', title: 'Slot-change request withdrawn',
        message: `${student.fullName || student.name || 'An advising student'}${student.studentId ? ` (${student.studentId})` : ''} withdrew a slot-change request${request.courseCode ? ` for ${request.courseCode}` : ''}.`
      });
    }

    res.json({
      message: 'Request has been successfully withdrawn',
      request: publicRequest(request)
    });
  } catch (err) {
    next(err);
  }
}

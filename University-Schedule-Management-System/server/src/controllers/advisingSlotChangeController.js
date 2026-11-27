import mongoose from 'mongoose';
import { notifyAdvisingStudent, ADVISING_STUDENT_NOTIFICATION_TYPES as NT } from '../services/notificationService.js';

import User from '../models/User.js';
import { Registration } from '../models/Registration.js';
import { CourseOffering } from '../models/CourseOffering.js';
import AdvisingSlotChangeRequest from '../models/AdvisingSlotChangeRequest.js';
import { recordWorkflowAction } from './workflowController.js';

const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
const STAFF_ROLES = ['advisor', 'coordinator'];
const ADVISING_ROLES = ['advising_student', 'advising-student'];
const STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];
const MAX_NOTE = 500;

const normalizedRole = (role) => String(role || '').replace(/-/g, '_');
const normalizeActivityType = (type) => String(type || '').trim().toLowerCase();
const getViewerId = (req) => req.user?.id || req.user?._id;
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const sendError = (res, err) =>
  res.status(err.status || 500).json({ message: err.message || 'Could not process request', clashes: err.clashes });

function visibleAdvisingRegistrations(studentId) {
  return {
    student: new mongoose.Types.ObjectId(String(studentId)),
    $or: [{ isFailed: { $ne: true } }, { isFailed: true, advisorApproved: true }]
  };
}

function serializeSlot(slot) {
  if (!slot) return null;
  const maxCapacity = Number(slot.maxCapacity || 0);
  const assignedCount = Number(slot.assignedCount || 0);
  return {
    id: String(slot._id),
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity,
    assignedCount,
    remainingSeats: Math.max(0, maxCapacity - assignedCount)
  };
}

const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

const getLatestOffering = (courseId) =>
  CourseOffering.findOne({ course: courseId, status: 'published' }).sort({ createdAt: -1 });

// Loads the viewer (must be advisor/coordinator) and checks they may act on this student.
async function getStudent(req, studentId) {
  const viewerId = getViewerId(req);
  if (!viewerId) return { error: { status: 401, message: 'Authentication required' } };

  const viewer = await User.findById(viewerId);
  if (!viewer) return { error: { status: 401, message: 'Authenticated user not found' } };

  const role = normalizedRole(viewer.role);
  if (!STAFF_ROLES.includes(role)) {
    return { error: { status: 403, message: 'Only advisors and coordinators can review requests' } };
  }

  const query = { _id: studentId, role: { $in: ADVISING_ROLES } };
  if (role === 'advisor') query.assignedAdvisor = viewer._id;

  const student = await User.findOne(query);
  if (!student) {
    return role === 'advisor'
      ? { error: { status: 403, message: 'This student is not assigned to you' } }
      : { error: { status: 404, message: 'Advising student not found' } };
  }
  return { student, viewer };
}

/* ---------- timetable + clash check ---------- */

async function getStudentSessions(studentId, replacement) {
  const registrations = await Registration.find(visibleAdvisingRegistrations(studentId));
  const sessions = [];

  for (const registration of registrations) {
    const isReplaced = String(registration._id) === String(replacement.registrationId);

    // The replaced activity uses the exact offering of the request; others use the latest published one.
    const offering = isReplaced && replacement.courseOfferingId
      ? await CourseOffering.findById(replacement.courseOfferingId)
      : await getLatestOffering(registration.course);
    if (!offering) continue;

    for (const type of ['lecture', 'tutorial', 'lab']) {
      let groupNumber = registration[GROUP_FIELD[type]];
      if (isReplaced && type === replacement.activityType) groupNumber = replacement.groupNumber;
      if (groupNumber === null || groupNumber === undefined) continue;

      for (const slot of offering.slots.filter(
        (s) => normalizeActivityType(s.type) === type && Number(s.groupNumber) === Number(groupNumber)
      )) {
        sessions.push({
          courseId: String(registration.course),
          registrationId: String(registration._id),
          courseCode: offering.courseCode || '',
          courseName: offering.courseName || '',
          ...serializeSlot(slot)
        });
      }
    }
  }
  return sessions;
}

// Only reports clashes CAUSED by the replacement group (one side is a replaced slot, the other is not).
async function findTimetableClashes(studentId, registrationId, activityType, newGroupNumber, courseOfferingId) {
  const sessions = await getStudentSessions(studentId, {
    registrationId,
    activityType,
    groupNumber: newGroupNumber,
    courseOfferingId
  });
  const replaced = (s) => s.registrationId === String(registrationId) && normalizeActivityType(s.type) === normalizeActivityType(activityType);

  const clashes = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      if (replaced(sessions[i]) === replaced(sessions[j])) continue;
      if (overlaps(sessions[i], sessions[j])) clashes.push({ first: sessions[i], second: sessions[j] });
    }
  }
  return clashes;
}

/* ---------- Reqs 43-45: list, search, filter ---------- */
// GET /api/advising-slot-changes
export async function getSlotChangeRequests(req, res, next) {
  try {
    const viewerId = getViewerId(req);
    if (!viewerId) return res.status(401).json({ message: 'Authentication required' });

    const viewer = await User.findById(viewerId);
    if (!viewer) return res.status(401).json({ message: 'User not found' });

    const role = normalizedRole(viewer.role);
    if (!STAFF_ROLES.includes(role)) return res.status(403).json({ message: 'Not allowed to view requests' });

    const { status, courseId, advisorId, fromDate, toDate, submittedAt, timezoneOffset } = req.query;

    // Advisor: only assigned students. Coordinator: all (optionally one advisor's students).
    const studentFilter = { role: { $in: ADVISING_ROLES } };
    if (role === 'advisor') {
      studentFilter.assignedAdvisor = viewer._id;
    } else if (advisorId) {
      if (!mongoose.isValidObjectId(advisorId)) return res.status(400).json({ message: 'Invalid advisor ID' });
      studentFilter.assignedAdvisor = advisorId;
    }

    if (status && !STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    if (courseId && !mongoose.isValidObjectId(courseId)) return res.status(400).json({ message: 'Invalid course ID' });

    const students = await User.find(studentFilter).select('_id');
    const filter = { student: { $in: students.map((s) => s._id) } };
    if (status) filter.status = status;
    if (courseId) filter.course = courseId;

    if (submittedAt) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(submittedAt));
      if (!match) return res.status(400).json({ message: 'Invalid submittedAt date' });
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const dateCheck = new Date(Date.UTC(year, month - 1, day));
      if (dateCheck.getUTCFullYear() !== year || dateCheck.getUTCMonth() !== month - 1 || dateCheck.getUTCDate() !== day) {
        return res.status(400).json({ message: 'Invalid submittedAt date' });
      }

      const offsetMinutes = timezoneOffset === undefined ? 0 : Number(timezoneOffset);
      if (!Number.isInteger(offsetMinutes) || offsetMinutes < -840 || offsetMinutes > 840) {
        return res.status(400).json({ message: 'Invalid timezoneOffset' });
      }

      // The date picker represents the viewer's local calendar day. Convert both
      // local midnights to UTC, then use an exclusive end to include the full day.
      const start = Date.UTC(year, month - 1, day) + offsetMinutes * 60_000;
      const end = Date.UTC(year, month - 1, day + 1) + offsetMinutes * 60_000;
      filter.submittedAt = { $gte: new Date(start), $lt: new Date(end) };
    } else if (fromDate || toDate) {
      filter.submittedAt = {};
      if (fromDate) {
        const from = new Date(fromDate);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ message: 'Invalid fromDate' });
        filter.submittedAt.$gte = from;
      }
      if (toDate) {
        const to = new Date(toDate);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ message: 'Invalid toDate' });
        to.setUTCHours(23, 59, 59, 999);
        filter.submittedAt.$lte = to;
      }
    }

    const requests = await AdvisingSlotChangeRequest.find(filter)
      .populate({
        path: 'student',
        select: 'studentId fullName name assignedAdvisor',
        populate: { path: 'assignedAdvisor', select: 'fullName name email' }
      })
      .populate('courseOffering', 'courseCode courseName academicYear term')
      .sort({ submittedAt: -1 });

    const search = String(req.query.search || '').trim().toLowerCase();
    const courseCode = String(req.query.course || '').trim().toLowerCase();

    const result = [];
    for (const request of requests) {
      const student = request.student;
      const offering = request.courseOffering;

      if (search) {
        const haystack = [student?.studentId, student?.fullName, student?.name, offering?.courseCode]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) continue;
      }
      if (courseCode && !String(offering?.courseCode || '').toLowerCase().includes(courseCode)) continue;

      const advisor = student?.assignedAdvisor;
      result.push({
        _id: request._id,
        student: { id: student?._id, studentId: student?.studentId, name: student?.fullName || student?.name },
        advisor: advisor ? { id: advisor._id, name: advisor.fullName || advisor.name, email: advisor.email } : null,
        course: { id: request.course, code: offering?.courseCode || '', name: offering?.courseName || '' },
        activityType: request.activityType,
        fromGroupNumber: request.fromGroupNumber,
        toGroupNumber: request.toGroupNumber,
        replacementSlot: request.replacementSlot || null,
        preferenceNote: request.preferenceNote || request.reason || '',
        status: request.status,
        submittedAt: request.submittedAt,
        responseNote: request.responseNote
      });
    }

    const body = { total: result.length, requests: result };
    if (role === 'coordinator') {
      const advisors = await User.find({ role: 'advisor' }).select('name fullName email').sort({ fullName: 1, name: 1 }).lean();
      body.advisors = advisors.map((a) => ({ id: String(a._id), name: a.fullName || a.name, email: a.email }));
    }
    return res.json(body);
  } catch (err) {
    next(err);
  }
}

/* ---------- Reqs 46-47: details + comparison ---------- */
// GET /api/advising-slot-changes/:requestId
export async function getSlotChangeRequestDetails(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) return res.status(400).json({ message: 'Invalid request ID' });

    const request = await AdvisingSlotChangeRequest.findById(req.params.requestId);
    if (!request) return res.status(404).json({ message: 'Request not found' });

    const access = await getStudent(req, request.student);
    if (access.error) return res.status(access.error.status).json({ message: access.error.message });

    const registration = await Registration.findById(request.registration);
    if (!registration) return res.status(404).json({ message: 'Registration not found' });

    const offering = await CourseOffering.findById(request.courseOffering);
    if (!offering) return res.status(404).json({ message: 'Course offering not found' });

    const isPending = request.status === 'pending';
    const activityType = normalizeActivityType(request.activityType);
    const assignedGroup = GROUP_FIELD[activityType] ? registration[GROUP_FIELD[activityType]] : null;
    // Compare alternatives against the group captured by the request. The live
    // registration is checked separately so stale requests can be flagged.
    const currentGroup = request.fromGroupNumber ?? request.currentSlot?.groupNumber ?? assignedGroup;

    const ofType = offering.slots.filter((s) => normalizeActivityType(s.type) === activityType);
    const currentSlots = ofType.filter((s) => Number(s.groupNumber) === Number(currentGroup));
    const others = ofType.filter((s) => Number(s.groupNumber) !== Number(currentGroup));
    const serializedCurrentSlots = currentSlots.length
      ? currentSlots.map(serializeSlot)
      : request.currentSlot?.day && request.currentSlot?.startTime && request.currentSlot?.endTime
        ? [{
            ...(request.currentSlot.toObject?.() || request.currentSlot),
            type: activityType,
            groupNumber: currentGroup
          }]
        : [];

    const alternatives = [];
    for (const group of [...new Set(others.map((s) => Number(s.groupNumber)))]) {
      const groupSlots = others.filter((s) => Number(s.groupNumber) === group);
      const clashes = await findTimetableClashes(
        request.student, request.registration, activityType, group, request.courseOffering
      );
      alternatives.push({
        groupNumber: group,
        slots: groupSlots.map(serializeSlot),
        remainingSeats: Math.min(...groupSlots.map((s) => Math.max(0, Number(s.maxCapacity) - Number(s.assignedCount || 0)))),
        hasClashes: clashes.length > 0,
        clashes
      });
    }

    return res.json({
      request: {
        id: request._id,
        status: request.status,
        activityType,
        submittedAt: request.submittedAt,
        fromGroupNumber: request.fromGroupNumber,
        toGroupNumber: request.toGroupNumber,
        replacementSlot: request.replacementSlot || null,
        responseNote: request.responseNote,
        preferenceNote: request.preferenceNote || request.reason || '',
        currentGroupChanged: isPending && assignedGroup != null && request.fromGroupNumber != null &&
          Number(assignedGroup) !== Number(request.fromGroupNumber),
        offeringPublished: offering.status === 'published'
      },
      student: { id: access.student._id, studentId: access.student.studentId, name: access.student.fullName || access.student.name },
      course: { id: request.course, code: offering.courseCode, name: offering.courseName },
      currentSlot: { groupNumber: currentGroup, slots: serializedCurrentSlots },
      alternatives
    });
  } catch (err) {
    next(err);
  }
}

/* ---------- Req 48: approve / reject ---------- */
// +1 only if the slot is still below capacity (atomic)
const takeSeat = (offeringId, slot) =>
  CourseOffering.updateOne(
    { _id: offeringId, slots: { $elemMatch: { _id: slot._id, assignedCount: { $not: { $gte: Number(slot.maxCapacity) } } } } },
    { $inc: { 'slots.$.assignedCount': 1 } }
  );
// -1 only if the slot is above zero (atomic)
const freeSeat = (offeringId, slot) =>
  CourseOffering.updateOne(
    { _id: offeringId, slots: { $elemMatch: { _id: slot._id, assignedCount: { $gt: 0 } } } },
    { $inc: { 'slots.$.assignedCount': -1 } }
  );
const giveBackSeat = (offeringId, slot) =>
  CourseOffering.updateOne({ _id: offeringId, 'slots._id': slot._id }, { $inc: { 'slots.$.assignedCount': 1 } });

async function statusAfterDecision(studentId, termId) {
  const pendingRequest = await AdvisingSlotChangeRequest.findOne({
    student: studentId,
    term: termId,
    status: 'pending'
  }).lean();
  return pendingRequest ? 'Change Request Pending' : 'Ready for Student Review';
}

// PATCH /api/advising-slot-changes/:requestId/decision
export async function decideSlotChangeRequest(req, res) {
  try {
    const viewerId = getViewerId(req);
    if (!viewerId) throw httpError(401, 'Authentication required');
    if (!mongoose.isValidObjectId(req.params.requestId)) throw httpError(400, 'Invalid request ID');

    const { decision, replacementGroupNumber } = req.body || {};
    if (!['approve', 'reject'].includes(decision)) throw httpError(400, 'Decision must be approve or reject');

    const responseNote = String(req.body?.responseNote ?? '').trim();
    if (responseNote.length > MAX_NOTE) throw httpError(400, `Response note cannot exceed ${MAX_NOTE} characters`);

    const request = await AdvisingSlotChangeRequest.findById(req.params.requestId);
    if (!request) throw httpError(404, 'Request not found');
    if (request.status !== 'pending') throw httpError(409, 'This request has already been reviewed');

    const access = await getStudent(req, request.student);
    if (access.error) throw httpError(access.error.status, access.error.message);

    const decided = (status, replacementSlot = null) => ({
      $set: {
        status,
        responseNote,
        reviewedBy: viewerId,
        reviewedAt: new Date(),
        ...(status === 'approved' ? { replacementSlot } : {})
      }
    });

    /* ----- reject ----- */
    if (decision === 'reject') {
      const updated = await AdvisingSlotChangeRequest.findOneAndUpdate(
        { _id: request._id, status: 'pending' }, decided('rejected'), { new: true }
      );
      if (!updated) throw httpError(409, 'This request has already been reviewed');
      const toStatus = await statusAfterDecision(request.student, request.term);
      await recordWorkflowAction({
        student: access.student,
        action: 'Schedule Change Request Rejected',
        toStatus,
        performedBy: viewerId
      });
      await notifyAdvisingStudent(request.student, {
        type: NT.SLOT_CHANGE_DECISION,
        title: 'Slot-change request rejected',
        message: `Your slot-change request was rejected.${responseNote ? ` Advisor note: ${responseNote}` : ''}`
      });
      return res.json({ message: 'Request rejected successfully', request: updated });
    }

    /* ----- approve: revalidate everything ----- */
    // Requirement 47: the approver selects the exact replacement slot. The group the student asked for is a preference,
    // so any group can be chosen; capacity and clashes are revalidated below for the chosen one.
    const selectedGroup = Number(replacementGroupNumber);
    if (!Number.isInteger(selectedGroup)) {
      throw httpError(400, 'Select a replacement group');
    }

    const activityType = normalizeActivityType(request.activityType);
    const field = GROUP_FIELD[activityType];
    if (!field) throw httpError(400, 'Invalid activity type');

    const registration = await Registration.findById(request.registration);
    if (!registration) throw httpError(404, 'Registration not found');
    if (String(registration.student) !== String(request.student) || String(registration.course) !== String(request.course)) {
      throw httpError(409, 'Request registration does not match the student and course');
    }

    const currentGroup = registration[field];
    if (Number(currentGroup) !== Number(request.fromGroupNumber)) {
      throw httpError(409, 'The student current group has changed since submission');
    }

    const offering = await CourseOffering.findById(request.courseOffering);
    if (!offering) throw httpError(404, 'Course offering not found');
    if (String(offering.course) !== String(request.course)) throw httpError(409, 'Course offering does not match the requested course');
    if (offering.status !== 'published') throw httpError(409, 'The course offering is no longer published');

    const ofType = offering.slots.filter((s) => normalizeActivityType(s.type) === activityType);
    const oldSlots = ofType.filter((s) => Number(s.groupNumber) === Number(currentGroup));
    const newSlots = ofType.filter((s) => Number(s.groupNumber) === selectedGroup);
    if (!oldSlots.length) throw httpError(409, 'Current group slots were not found');
    if (!newSlots.length) throw httpError(409, 'Replacement group no longer exists');
    if (newSlots.some((s) => Number(s.assignedCount || 0) >= Number(s.maxCapacity))) {
      throw httpError(409, 'The replacement group no longer has enough capacity');
    }
    const clashes = await findTimetableClashes(
      request.student, request.registration, activityType, selectedGroup, request.courseOffering
    );
    if (clashes.length) throw httpError(409, 'The replacement group creates a timetable clash', { clashes });

    /* ----- apply atomically (guarded updates + rollback) ----- */
    const taken = [];
    const freed = [];
    let registrationChanged = false;
    const rollback = async () => {
      if (registrationChanged) await Registration.updateOne({ _id: registration._id }, { $set: { [field]: currentGroup } });
      for (const slot of taken) await freeSeat(offering._id, slot);
      for (const slot of freed) await giveBackSeat(offering._id, slot);
    };

    try {
      // 1. take every seat of the new group; the guard stops the last seat being assigned twice
      for (const slot of newSlots) {
        const done = await takeSeat(offering._id, slot);
        if (done.modifiedCount !== 1) {
          await rollback();
          throw httpError(409, 'The replacement group no longer has enough capacity');
        }
        taken.push(slot);
      }
      // 2. release the seats of the old group
      for (const slot of oldSlots) {
        // never below zero: if the stored count is already 0 there is no seat to give back
        const done = await freeSeat(offering._id, slot);
        if (done.modifiedCount === 1) freed.push(slot);
      }
      // 3. move the registration (only if it still holds the group we validated)
      const reg = await Registration.updateOne(
        { _id: registration._id, [field]: currentGroup }, { $set: { [field]: selectedGroup } }
      );
      if (reg.modifiedCount !== 1) {
        await rollback();
        throw httpError(409, 'The student current group has changed since submission');
      }
      registrationChanged = true;
      // 4. mark the request approved (only if still pending)
      const updated = await AdvisingSlotChangeRequest.findOneAndUpdate(
        { _id: request._id, status: 'pending' },
        decided('approved', {
          groupNumber: selectedGroup,
          day: newSlots[0].day,
          startTime: newSlots[0].startTime,
          endTime: newSlots[0].endTime,
          room: newSlots[0].room || ''
        }),
        { new: true }
      );
      if (!updated) {
        await rollback();
        throw httpError(409, 'This request has already been reviewed');
      }
      const toStatus = await statusAfterDecision(request.student, request.term);
      await recordWorkflowAction({
        student: access.student,
        action: 'Schedule Change Request Approved',
        toStatus,
        performedBy: viewerId
      });
      await notifyAdvisingStudent(request.student, {
        type: NT.SLOT_CHANGE_DECISION,
        title: 'Slot-change request approved',
        message: `Your slot-change request was approved. You are now in group ${selectedGroup}.${responseNote ? ` Advisor note: ${responseNote}` : ''}`
      });
      return res.json({ message: 'Request approved and student schedule updated', request: updated, updatedGroup: selectedGroup });
    } catch (err) {
      if (!err.status) await rollback().catch(() => {});
      throw err;
    }
  } catch (err) {
    return sendError(res, err);
  }
}

import mongoose from 'mongoose';
import { findCurrentRegistrations } from '../services/registeredCoursesService.js';
import { findUserByRef } from '../utils/resolveRef.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';
import { latestWorkflowByStudent, calculateWorkflow } from './workflowController.js';
import { Instructor } from '../models/Instructor.js';
import { latestTermOfCourses } from '../services/swapService.js';
import { currentTermDraftStatus, applyDraftStatus } from '../services/currentDraftStatus.js';
import { StudySession } from '../models/StudySession.js';
import { cairoNow, addDays, dateLabel } from '../services/studyPlannerCore.js';

const ObjectId = mongoose.Types.ObjectId;

// Role values stored on staff users. Change these if your users use different names.
const STAFF_ROLES = ['advisor', 'coordinator', 'administrator'];

// The status is read straight from the student's user document (`workflowStatus`).
const NORMAL_STATUSES = [
  'Schedule Assigned',
  'Swap Request Open',
  'Swap Completed',
  'Swap Withdrawn',
  'Swap Expired'
];

const DEFAULT_NORMAL_STATUS = 'Schedule Assigned';
const DEFAULT_ADVISING_STATUS = 'Not Started';

const REVIEW_READY_STATUSES = ['Ready for Student Review', 'ready_for_student_review'];
const FINAL_PROCESSED_STATUSES = ['Processed', 'Final Processed', 'final_processed'];

// Course codes are compared without spaces or case ("CSEN 102" == "csen102").
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();

const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

const isReviewReady = (status) => REVIEW_READY_STATUSES.includes(status);
const isFinalProcessed = (status) => FINAL_PROCESSED_STATUSES.includes(status);
const statusKind = (status) => isFinalProcessed(status) ? 'processed' : isReviewReady(status) ? 'review-ready-draft' : 'draft';

export function advisingScheduleStatus(student, latestWorkflow, workflow, draftStatus = null) {
  return applyDraftStatus(workflowScheduleStatus(student, latestWorkflow, workflow), draftStatus);
}

function workflowScheduleStatus(student, latestWorkflow, workflow) {
  const visibleStatus = [
    student.workflowStatus,
    student.scheduleStatus,
    latestWorkflow?.toStatus
  ].find((status) => isReviewReady(status) || isFinalProcessed(status));

  if (visibleStatus) return visibleStatus;

  if ([student.workflowStatus, student.scheduleStatus, latestWorkflow?.toStatus]
    .includes('Change Request Pending')) {
    return 'Ready for Student Review';
  }

  return latestWorkflow?.toStatus ??
    student.workflowStatus ??
    student.scheduleStatus ??
    workflow.workflowStatus ??
    DEFAULT_ADVISING_STATUS;
}

// GET /api/schedules/:studentId?viewerId=...
// Weekly calendar (with days off) of a student's lectures, tutorials and labs.
export async function getWeeklySchedule(req, res, next) {
  try {
    const { status, body } = await buildWeeklySchedule(req);
    // The student's own study sessions (Study Planner) for the coming 7 days are shown on their timetable.
    // Only on this endpoint and only for the student themself, so calendar sync and other features are unchanged.
    const viewer = String(req.user?.id || req.user?._id || req.query.viewerId || '');
    if (status === 200 && body.available && body.studentId && viewer === String(body.studentId)) {
      await addStudySessions(body).catch((err) => console.error('Study sessions not added to schedule:', err.message));
    }
    res.status(status).json(body);
  } catch (err) { next(err); }
}

async function addStudySessions(body) {
  const { date: today } = cairoNow();
  const lastDay = addDays(today, 6);
  const sessions = await StudySession.find({
    active: true,
    date: { $gte: today, $lte: lastDay },
    participants: { $elemMatch: { user: new ObjectId(body.studentId), status: { $in: ['organizer', 'accepted'] } } }
  }).sort({ date: 1, startTime: 1 }).lean();
  for (const s of sessions) {
    const day = body.week.find((d) => d.day === s.day);
    if (!day) continue;
    const others = s.participants
      .filter((p) => String(p.user) !== String(body.studentId) && ['organizer', 'accepted', 'invited'].includes(p.status))
      .map((p) => String(p.name || '').split(' ')[0]);
    day.sessions.push({
      courseCode: 'Study Session',
      courseName: [s.courseCode, s.status === 'pending' ? 'waiting for a classmate' : '', dateLabel(s.date)].filter(Boolean).join(' · '),
      type: 'study-session',
      groupNumber: '',
      day: s.day,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      room: s.room,
      instructor: others.length ? `With ${others.join(', ')}` : '',
      studySessionId: String(s._id)
    });
    day.sessions.sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  }
  body.daysOff = body.week.filter((d) => d.sessions.length === 0).map((d) => d.day);
}

// Builds the weekly schedule and returns { status, body } instead of writing the response,
// so other features (e.g. calendar sync) can reuse exactly the same schedule logic.
// Expects req.params.studentId and req.user (or req.query.viewerId).
export async function buildWeeklySchedule(req) {
  {
    const db = mongoose.connection.db;
    const viewerRef = req.user?.id || req.user?._id || req.query.viewerId;
    if (!viewerRef) return { status: 401, body: { message: 'Authentication required' } };

    // studentId can be a student ID, an email or a Mongo id.
    const student = await findUserByRef(req.params.studentId, {}, {
      name: 1,
      fullName: 1,
      email: 1,
      studentType: 1,
      scheduleStatus: 1,
      workflowStatus: 1,
      blockingStep: 1,
      updatedAt: 1,
      studentId: 1,
      major: 1,
      currentSemester: 1,
      studyGroup: 1,
      schedule: 1
    });
    if (!student) return { status: 404, body: { message: 'Student not found' } };
    const studentId = student._id.toString();

    const viewer = await findUserByRef(viewerRef, {}, { role: 1 });
    const isSelf = Boolean(viewer) && String(viewer._id) === studentId;
    if (!isSelf && (!viewer || !STAFF_ROLES.includes(viewer.role))) {
      return { status: 403, body: { message: 'You are not allowed to view this schedule' } };
    }

    const isAdvising = student.studentType === 'advising';
    const latestWorkflow = (await latestWorkflowByStudent([student._id])).get(String(student._id));
    const workflow = calculateWorkflow(student, latestWorkflow);
    const status = isAdvising
      ? advisingScheduleStatus(student, latestWorkflow, workflow, await currentTermDraftStatus(student._id))
      : latestWorkflow?.toStatus ||
        student.scheduleStatus ||
        workflow.workflowStatus ||
        DEFAULT_NORMAL_STATUS;
    const blockingStep = workflow.blockingStep ?? student.blockingStep ?? null;

    const registrations = await findCurrentRegistrations(studentId, student.studentType); // current term only
    const courseIds = registrations.map((r) => r.course);

    const courses = courseIds.length
      ? await db
          .collection('courses')
          .find({ _id: { $in: courseIds } }, { projection: { code: 1, name: 1 } })
          .toArray()
      : [];
    const courseInfo = new Map(courses.map((c) => [String(c._id), c]));

    const sessions = [];
    let emptyMessage = 'No lectures, tutorials or labs are scheduled yet';
    const isNormal = student.studentType === 'normal';

    // A normal student's schedule starts from the standard schedule template of their study group.
    let template = null;
    if (isNormal) {
      if (!student.studyGroup) {
        emptyMessage = 'No study group has been assigned yet';
      } else {
        
        const registeredTerm = await latestTermOfCourses(courseIds);
        template = await StandardScheduleTemplate.findForGroup({
          major: student.major,
          semester: student.currentSemester,
          studyGroup: student.studyGroup,
          academicYear: registeredTerm ? String(registeredTerm.academicYear).replace('/', '-') : undefined,
          term: registeredTerm?.term
        }).lean();
        if (!template) {
          emptyMessage = registeredTerm
            ? `No standard schedule template found for study group ${student.studyGroup} in ${String(registeredTerm.academicYear).replace('/', '-')} ${registeredTerm.term}`
            : `No standard schedule template found for study group ${student.studyGroup}`;
        }
      }
    }

    // Lectures come from the template (limited to the courses the student is registered in).
    if (template) {
      const registeredCodes = new Set(courses.map((c) => norm(c.code)));
      for (const x of template.sessions || []) {
        if (x.activityType !== 'lecture' || !registeredCodes.has(norm(x.courseCode))) continue;
        sessions.push({
          courseCode: x.courseCode,
          courseName: x.courseName,
          type: x.activityType,
          groupNumber: x.groupNumber,
          day: x.day,
          startTime: x.startTime,
          endTime: x.endTime,
          room: x.room
        });
      }
    }

    // Tutorials and labs come from the student's registrations: the template may offer several
    // tutorial / lab groups per course, and the registration holds the one this student is in
    // (including after a swap). Their day, time and room are read from the published offering.
    // With a template, only offerings of the template's academic year and term are used.
    const offeringFilter = { course: { $in: courseIds }, status: 'published' };
    if (template) {
      offeringFilter.academicYear = String(template.academicYear).replace('-', '/');
      offeringFilter.term = template.term;
    }
    const offerings = courseIds.length
      ? await db.collection('courseofferings').find(offeringFilter).sort({ createdAt: -1 }).toArray()
      : [];
    const offeringByCourse = new Map();
    const slotsByCourse = new Map();
    for (const o of offerings) {
      // newest published offering of each course wins
      if (!slotsByCourse.has(String(o.course))) {
        offeringByCourse.set(String(o.course), o);
        slotsByCourse.set(String(o.course), o.slots || []);
      }
    }

    const completionProblems = [];
    if (isAdvising) {
      if (!registrations.length) completionProblems.push('No registered courses are assigned');
      const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
      for (const r of registrations) {
        const key = String(r.course);
        const info = courseInfo.get(key) || {};
        const offering = offeringByCourse.get(key);
        const slots = slotsByCourse.get(key) || [];
        if (!offering) {
          completionProblems.push(`${info.code || 'Course'} has no published offering`);
          continue;
        }
        for (const type of ['lecture', 'tutorial', 'lab']) {
          const hours = Number(offering[`${type}Hours`] ?? info[`${type}Hours`] ?? 0);
          const hasRequiredMeetings = hours > 0 || slots.some((slot) => slot.type === type);
          if (!hasRequiredMeetings) continue;
          const group = r[GROUP_FIELD[type]];
          if (group === null || group === undefined) {
            completionProblems.push(`${info.code || 'Course'} is missing a ${type} group`);
            continue;
          }
          const matchingSlots = slots.filter((slot) => slot.type === type && Number(slot.groupNumber) === Number(group));
          if (!matchingSlots.length) {
            completionProblems.push(`${info.code || 'Course'} ${type} group ${group} has no scheduled slot`);
            continue;
          }
        }
      }
    }

    // Without a template (advising students, or no study group yet) lectures also come from the registration.
    const typesFromRegistration = template ? ['tutorial', 'lab'] : ['lecture', 'tutorial', 'lab'];
    const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
    for (const r of registrations) {
      const info = courseInfo.get(String(r.course)) || {};
      const slots = slotsByCourse.get(String(r.course)) || [];
      for (const type of typesFromRegistration) {
        const group = r[GROUP_FIELD[type]];
        if (group === null || group === undefined) continue;
        // a group can meet more than once a week: show every meeting of the assigned group
        for (const slot of slots.filter((x) => x.type === type && Number(x.groupNumber) === Number(group))) sessions.push({
          courseCode: info.code,
          courseName: info.name,
          type,
          groupNumber: slot.groupNumber,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room
        });
      }
    }

    // Older advising schedules are stored directly on the user rather than in registrations.
    if (isAdvising && sessions.length === 0 && Array.isArray(student.schedule)) {
      for (const item of student.schedule) {
        if (!item || !WEEK_DAYS.includes(item.day) || !item.startTime || !item.endTime) continue;
        sessions.push({
          courseCode: item.courseCode || item.code || '',
          courseName: item.courseName || item.name || '',
          type: item.activityType || item.type || '',
          groupNumber: item.groupNumber ?? item.group ?? '',
          day: item.day,
          startTime: item.startTime,
          endTime: item.endTime,
          room: item.room || item.location || ''
        });
      }
    }

    // An advising student only sees the schedule once it is Ready for Student Review or processed.
    // A Draft (or a reopened schedule) stays hidden even though its courses already exist.
    if (isSelf && isAdvising) {
      const final = isFinalProcessed(status);
      const readyDraft = isReviewReady(status);
      if (!final && !readyDraft) {
        return {
          status: 200,
          body: {
            available: false,
            status,
            scheduleKind: statusKind(status),
            message: 'Your schedule is not available yet'
          }
        };
      }
    }

    // Instructor names come from the published offering of each course (when it lists any).
    const instructorIds = [...offeringByCourse.values()].flatMap((o) => o.instructors || []);
    const instructorDocs = instructorIds.length
      ? await Instructor.find({ _id: { $in: instructorIds } }).select('name').lean()
      : [];
    const instructorName = new Map(instructorDocs.map((i) => [String(i._id), i.name]));
    const instructorsByCode = new Map();
    for (const c of courses) {
      const offering = offeringByCourse.get(String(c._id));
      const names = (offering?.instructors || []).map((id) => instructorName.get(String(id))).filter(Boolean);
      if (names.length) instructorsByCode.set(norm(c.code), names.join(', '));
    }
    for (const s of sessions) {
      if (!s.instructor) s.instructor = instructorsByCode.get(norm(s.courseCode)) || '';
    }

    const week = WEEK_DAYS.map((day) => ({
      day,
      sessions: sessions
        .filter((s) => s.day === day)
        .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
    }));
    const daysOff = week.filter((d) => d.sessions.length === 0).map((d) => d.day);

    const body = {
      available: true,
      studentId,
      studentCode: student.studentId ?? null,
      studentName: student.fullName || student.name || null,
      studentEmail: student.email || null,
      status,
      scheduleKind: isAdvising ? statusKind(status) : 'processed-standard',
      blockingStep,
      week,
      daysOff
    };
    if (!isSelf && completionProblems.length) body.completionProblems = completionProblems;
    if (sessions.length === 0) body.message = emptyMessage;
    return { status: 200, body };
  }
}
import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { visibleRegistrations } from './registeredCoursesController.js';
import { findUserByRef } from '../utils/resolveRef.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';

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

const ADVISING_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened'
];

const DEFAULT_NORMAL_STATUS = 'Schedule Assigned';
const DEFAULT_ADVISING_STATUS = 'Not Started';

// Normal students always see their schedule.
// An advising student only sees it once the advisor has sent it for review:
//   hidden : 'Not Started', 'Draft', 'Reopened'   (advisor still building or reworking it)
//   visible: every other advising status
const HIDDEN_FROM_ADVISING_STUDENT = ['Not Started', 'Draft', 'Reopened'];
const VISIBLE_TO_ADVISING_STUDENT = ADVISING_STATUSES.filter(
  (st) => !HIDDEN_FROM_ADVISING_STUDENT.includes(st)
);

// Course codes are compared without spaces or case ("CSEN 102" == "csen102").
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();

const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// GET /api/schedules/:studentId?viewerId=...
// Weekly calendar (with days off) of a student's lectures, tutorials and labs.
export async function getWeeklySchedule(req, res, next) {
  try {
    if (!req.query.viewerId) return res.status(400).json({ message: 'viewerId is required' });

    const db = mongoose.connection.db;

    // studentId and viewerId can each be a student ID, an email or a Mongo id
<<<<<<< HEAD
    const student = await findUserByRef(req.params.studentId, {}, { studentType: 1, scheduleStatus: 1, workflowStatus: 1, studentId: 1 });
=======
    const student = await findUserByRef(req.params.studentId, {}, { studentType: 1, workflowStatus: 1, studentId: 1, major: 1, currentSemester: 1, studyGroup: 1 });
>>>>>>> cf925ea293e1018def8fdd999cbf3535b53630a1
    if (!student) return res.status(404).json({ message: 'Student not found' });
    const studentId = student._id.toString();

    const viewer = await findUserByRef(req.query.viewerId, {}, { role: 1 });
    const isSelf = Boolean(viewer) && String(viewer._id) === studentId;
    if (!isSelf && (!viewer || !STAFF_ROLES.includes(viewer.role))) {
      return res.status(403).json({ message: 'You are not allowed to view this schedule' });
    }

    const isAdvising = student.studentType === 'advising';
    const status =
      student.workflowStatus || (isAdvising ? DEFAULT_ADVISING_STATUS : DEFAULT_NORMAL_STATUS);

    // Incomplete drafts stay hidden from the advising student themselves
    if (isSelf && isAdvising && !VISIBLE_TO_ADVISING_STUDENT.includes(status)) {
      return res.json({ available: false, message: 'Your schedule is not available yet' });
    }

    const registrations = await Registration.find(visibleRegistrations(studentId, student.studentType));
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
        template = await StandardScheduleTemplate.findForGroup({
          major: student.major,
          semester: student.currentSemester,
          studyGroup: student.studyGroup
        }).lean();
        if (!template) emptyMessage = `No standard schedule template found for study group ${student.studyGroup}`;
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
    const slotsByCourse = new Map();
    for (const o of offerings) {
      // newest published offering of each course wins
      if (!slotsByCourse.has(String(o.course))) slotsByCourse.set(String(o.course), o.slots || []);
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

    const week = WEEK_DAYS.map((day) => ({
      day,
      sessions: sessions
        .filter((s) => s.day === day)
        .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
    }));
    const daysOff = week.filter((d) => d.sessions.length === 0).map((d) => d.day);

    const body = { available: true, studentId, studentCode: student.studentId ?? null, status, week, daysOff };
    if (sessions.length === 0) body.message = emptyMessage;
    res.json(body);
  } catch (err) { next(err); }
}
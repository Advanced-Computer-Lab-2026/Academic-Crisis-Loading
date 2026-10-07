import Joi from 'joi';
import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { visibleRegistrations } from './registeredCoursesController.js';

const ObjectId = mongoose.Types.ObjectId;
const idSchema = Joi.string().hex().length(24).required();

// Role values stored on staff users. Change these if your users use different names.
const STAFF_ROLES = ['advisor', 'coordinator', 'administrator'];

// An advising student only sees their schedule once it is review-ready or processed.
// Stored on the student's user document as `scheduleStatus`:
//   'draft' | 'ready_for_student_review' | 'processed'   (missing = 'draft')
const STUDENT_VISIBLE_STATUSES = ['ready_for_student_review', 'processed'];

const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// GET /api/schedules/:studentId?viewerId=...
// Weekly calendar (with days off) of a student's lectures, tutorials and labs.
export async function getWeeklySchedule(req, res, next) {
  try {
    const { error: studentError, value: studentId } = idSchema.validate(req.params.studentId);
    if (studentError) return res.status(400).json({ message: 'Invalid student id' });
    const { error: viewerError, value: viewerId } = idSchema.validate(req.query.viewerId);
    if (viewerError) return res.status(400).json({ message: 'viewerId is required' });

    const db = mongoose.connection.db;
    const users = db.collection('users');

    const student = await users.findOne(
      { _id: new ObjectId(studentId) },
      { projection: { studentType: 1, scheduleStatus: 1 } }
    );
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const isSelf = viewerId === studentId;
    if (!isSelf) {
      const viewer = await users.findOne({ _id: new ObjectId(viewerId) }, { projection: { role: 1 } });
      if (!viewer || !STAFF_ROLES.includes(viewer.role)) {
        return res.status(403).json({ message: 'You are not allowed to view this schedule' });
      }
    }

    const isAdvising = student.studentType === 'advising';
    const status = isAdvising ? student.scheduleStatus || 'draft' : 'processed';

    // Incomplete drafts stay hidden from the student themselves
    if (isSelf && isAdvising && !STUDENT_VISIBLE_STATUSES.includes(status)) {
      return res.json({ available: false, message: 'Your schedule is not available yet' });
    }

    const registrations = await Registration.find(visibleRegistrations(studentId, student.studentType));
    const courseIds = registrations.map((r) => r.course);

    const offerings = courseIds.length
      ? await db
          .collection('courseofferings')
          .find({ course: { $in: courseIds }, status: 'published' })
          .sort({ createdAt: -1 })
          .toArray()
      : [];
    const slotsByCourse = new Map();
    for (const o of offerings) {
      // newest published offering of each course wins
      if (!slotsByCourse.has(String(o.course))) slotsByCourse.set(String(o.course), o.slots || []);
    }

    const courses = courseIds.length
      ? await db
          .collection('courses')
          .find({ _id: { $in: courseIds } }, { projection: { code: 1, name: 1 } })
          .toArray()
      : [];
    const courseInfo = new Map(courses.map((c) => [String(c._id), c]));

    const sessions = [];
    for (const r of registrations) {
      const info = courseInfo.get(String(r.course)) || {};
      const slots = slotsByCourse.get(String(r.course)) || [];
      const assigned = [
        ['lecture', r.lectureGroup],
        ['tutorial', r.tutorialGroup],
        ['lab', r.labGroup]
      ];
      for (const [type, group] of assigned) {
        if (group === null || group === undefined) continue;
        const slot = slots.find((s) => s.type === type && Number(s.groupNumber) === Number(group));
        if (!slot) continue;
        sessions.push({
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

    const body = { available: true, studentId, status, week, daysOff };
    if (sessions.length === 0) body.message = 'No lectures, tutorials or labs are scheduled yet';
    res.json(body);
  } catch (err) { next(err); }
}
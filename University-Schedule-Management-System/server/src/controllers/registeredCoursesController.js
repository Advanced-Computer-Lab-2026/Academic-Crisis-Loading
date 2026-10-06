import Joi from 'joi';
import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';

const ObjectId = mongoose.Types.ObjectId;
const idSchema = Joi.string().hex().length(24).required();

// Which registrations a student is allowed to see (used by Req 32 and Req 33)
export function visibleRegistrations(userId, studentType) {
  const filter = { student: new ObjectId(userId) };
  if (studentType === 'advising') {
    // Advising student: normal registrations, plus failed courses only if the advisor agreed
    filter.$or = [
      { isFailed: { $ne: true } },
      { isFailed: true, advisorApproved: true }
    ];
  }
  // Normal student: take every registration as it is
  return filter;
}

// GET /api/registered-courses?userId=...
export async function getMyRegisteredCourses(req, res, next) {
  try {
    const { error, value: userId } = idSchema.validate(req.query.userId);
    if (error) return res.status(400).json({ message: 'userId is required' });

    const db = mongoose.connection.db;
    const user = await db
      .collection('users')
      .findOne({ _id: new ObjectId(userId) }, { projection: { studentType: 1 } });
    if (!user) return res.status(404).json({ message: 'User not found' });

    const registrations = await Registration.find(visibleRegistrations(userId, user.studentType));
    const courseIds = registrations.map((r) => r.course);
    const courses = courseIds.length
      ? await db.collection('courses').find({ _id: { $in: courseIds } }).sort({ code: 1 }).toArray()
      : [];

    if (courses.length === 0) {
      return res.json({ totalCreditHours: 0, courses: [], message: 'You have no registered courses' });
    }

    res.json({
      totalCreditHours: courses.reduce((sum, c) => sum + (c.creditHours || 0), 0),
      courses: courses.map((c) => ({
        id: c._id.toString(),
        code: c.code,
        name: c.name,
        creditHours: c.creditHours
      }))
    });
  } catch (err) { next(err); }
}

// GET /api/registered-courses/:courseId?userId=...
// Details of the lecture, tutorial and lab the student is assigned to for one registered course.
export async function getRegisteredCourseDetails(req, res, next) {
  try {
    const { error: userError, value: userId } = idSchema.validate(req.query.userId);
    if (userError) return res.status(400).json({ message: 'userId is required' });
    const { error: courseError, value: courseId } = idSchema.validate(req.params.courseId);
    if (courseError) return res.status(400).json({ message: 'Invalid course id' });

    const db = mongoose.connection.db;
    const user = await db
      .collection('users')
      .findOne({ _id: new ObjectId(userId) }, { projection: { studentType: 1 } });
    if (!user) return res.status(404).json({ message: 'User not found' });

    // The course must be one of this student's visible registered courses
    const registration = await Registration.findOne({
      ...visibleRegistrations(userId, user.studentType),
      course: new ObjectId(courseId)
    });
    if (!registration) {
      return res.status(404).json({ message: 'This is not one of your registered courses' });
    }

    const course = await db
      .collection('courses')
      .findOne({ _id: new ObjectId(courseId) }, { projection: { code: 1, name: 1, creditHours: 1 } });
    if (!course) return res.status(404).json({ message: 'Course not found' });

    // Most recently created published offering of this course
    const [offering] = await db
      .collection('courseofferings')
      .find({ course: new ObjectId(courseId), status: 'published' })
      .sort({ createdAt: -1 })
      .limit(1)
      .toArray();
    const slots = offering?.slots || [];

    const pick = (type, group) => {
      if (group === null || group === undefined) return null;
      const slot = slots.find((s) => s.type === type && Number(s.groupNumber) === Number(group));
      if (!slot) return null;
      return {
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room
      };
    };

    const lecture = pick('lecture', registration.lectureGroup);
    const tutorial = pick('tutorial', registration.tutorialGroup);
    const lab = pick('lab', registration.labGroup);

    const body = {
      course: { id: course._id.toString(), code: course.code, name: course.name, creditHours: course.creditHours },
      academicYear: offering?.academicYear ?? null,
      term: offering?.term ?? null,
      lecture,
      tutorial,
      lab
    };
    if (!lecture && !tutorial && !lab) {
      body.message = 'No lecture, tutorial or lab has been assigned for this course yet';
    }
    res.json(body);
  } catch (err) { next(err); }
}
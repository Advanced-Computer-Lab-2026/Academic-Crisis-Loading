import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { findUserByRef, resolveCourseId } from '../utils/resolveRef.js';

const ObjectId = mongoose.Types.ObjectId;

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

const STUDENT_ROLES = ['normal-student', 'normal_student', 'advising-student', 'advising_student'];
const STAFF_ROLES = ['advisor', 'coordinator', 'administrator'];

function normalizedRole(role) {
  return String(role || '').replace(/_/g, '-');
}

async function getRequestedStudent(req) {
  const viewerRef = req.user?.id || req.user?._id;
  if (!viewerRef) return { error: { status: 401, message: 'Authentication required' } };

  const viewer = await findUserByRef(viewerRef, {}, { _id: 1, role: 1, studentType: 1 });
  if (!viewer) return { error: { status: 401, message: 'Authenticated user not found' } };

  const viewerRole = normalizedRole(viewer.role);
  let student = viewer;
  if (!STUDENT_ROLES.includes(viewerRole)) {
    if (!STAFF_ROLES.includes(viewerRole)) {
      return { error: { status: 403, message: 'You are not allowed to view registered courses' } };
    }
    if (req.query.userId) {
      student = await findUserByRef(req.query.userId, {}, { _id: 1, role: 1, studentType: 1 });
      if (!student) return { error: { status: 404, message: 'Student not found' } };
    }
    if (!STUDENT_ROLES.includes(normalizedRole(student.role))) {
      return { error: { status: 400, message: 'Registered courses are available for student accounts only' } };
    }
  }

  const role = normalizedRole(student.role);
  const studentType = student.studentType || (role.startsWith('advising-') ? 'advising' : 'normal');
  return { student: { id: student._id.toString(), studentType } };
}

// GET /api/registered-courses (students see only themselves)
export async function getMyRegisteredCourses(req, res, next) {
  try {
    const resolved = await getRequestedStudent(req);
    if (resolved.error) return res.status(resolved.error.status).json({ message: resolved.error.message });

    const db = mongoose.connection.db;
    const { id: userId, studentType } = resolved.student;

    const registrations = await Registration.find(visibleRegistrations(userId, studentType));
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

// GET /api/registered-courses/:courseId (students can only request their own details)
// Details of the lecture, tutorial and lab the student is assigned to for one registered course.
export async function getRegisteredCourseDetails(req, res, next) {
  try {
    const resolved = await getRequestedStudent(req);
    if (resolved.error) return res.status(resolved.error.status).json({ message: resolved.error.message });

    const db = mongoose.connection.db;
    const { id: userId, studentType } = resolved.student;

    // course can be a Mongo id OR a course code like "CSEN 102"
    const courseId = await resolveCourseId(req.params.courseId);
    if (!courseId) return res.status(404).json({ message: 'Course not found' });

    // The course must be one of this student's visible registered courses
    const registration = await Registration.findOne({
      ...visibleRegistrations(userId, studentType),
      course: courseId
    });
    if (!registration) {
      return res.status(404).json({ message: 'This is not one of your registered courses' });
    }

    const course = await db
      .collection('courses')
      .findOne({ _id: courseId }, { projection: { code: 1, name: 1, creditHours: 1 } });
    if (!course) return res.status(404).json({ message: 'Course not found' });

    // Most recently created published offering of this course
    const [offering] = await db
      .collection('courseofferings')
      .find({ course: courseId, status: 'published' })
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
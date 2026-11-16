import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';

// Use the same enrollment visibility for course lists, history and weekly schedules.
export function visibleRegistrations(userId, studentType) {
  const filter = { student: new mongoose.Types.ObjectId(userId) };
  if (studentType === 'advising') {
    filter.$or = [
      { isFailed: { $ne: true } },
      { isFailed: true, advisorApproved: true }
    ];
  }
  return filter;
}

export async function registeredCoursesForStudent(userId, studentType) {
  const registrations = await Registration.find(visibleRegistrations(userId, studentType));
  const courseIds = registrations.map(registration => registration.course);
  const courses = courseIds.length
    ? await mongoose.connection.db.collection('courses')
      .find({ _id: { $in: courseIds } }).sort({ code: 1 }).toArray()
    : [];

  return courses.map(course => ({
    id: course._id.toString(),
    code: course.code,
    name: course.name,
    creditHours: course.creditHours
  }));
}

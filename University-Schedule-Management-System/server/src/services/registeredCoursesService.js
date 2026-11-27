import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { Term } from '../models/Term.js';
import { CourseOffering } from '../models/CourseOffering.js';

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

// A registration row has no term of its own, so a row left from an earlier term would show as current.
// Current courses are the ones with a published offering in the term in progress (a bachelor project always counts).
// When no term is in progress, nothing is filtered out.
export async function currentTermCourseIds() {
  const now = new Date();
  const term = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 }).lean();
  if (!term) return null;
  const years = [...new Set([term.academicYear, String(term.academicYear).replace('-', '/'), String(term.academicYear).replace('/', '-')])];
  const offerings = await CourseOffering.find({ term: term.season, academicYear: { $in: years }, status: 'published' }).select('course').lean();
  return new Set(offerings.map(offering => String(offering.course)));
}

export async function findCurrentRegistrations(userId, studentType) {
  const [registrations, offered] = await Promise.all([Registration.find(visibleRegistrations(userId, studentType)), currentTermCourseIds()]);
  return offered ? registrations.filter(registration => registration.bachelorProject || offered.has(String(registration.course))) : registrations;
}

export async function registeredCoursesForStudent(userId, studentType) {
  const registrations = await findCurrentRegistrations(userId, studentType);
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

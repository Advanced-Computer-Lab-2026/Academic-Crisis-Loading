import mongoose from 'mongoose';

const ObjectId = mongoose.Types.ObjectId;
const OBJECT_ID = /^[a-f\d]{24}$/i;

// Build a filter from a Mongo id, an email, or a student ID like 61-10007
export function userFilter(ref) {
  const v = String(ref ?? '').trim();
  if (!v) return null;
  if (OBJECT_ID.test(v)) return { _id: new ObjectId(v) };
  if (v.includes('@')) return { email: v.toLowerCase() };
  return { studentId: v };
}

// Returns the raw user document (or null)
export async function findUserByRef(ref, extra = {}, projection) {
  const f = userFilter(ref);
  if (!f) return null;
  return mongoose.connection.db
    .collection('users')
    .findOne({ ...f, ...extra }, projection ? { projection } : undefined);
}

// Returns just the user's ObjectId (or null)
export async function resolveUserId(ref, extra = {}) {
  const u = await findUserByRef(ref, extra, { _id: 1 });
  return u?._id ?? null;
}

// Courses: accept a Mongo id or a course code such as "CSEN 102"
export async function resolveCourseId(ref) {
  const v = String(ref ?? '').trim();
  if (!v) return null;
  const filter = OBJECT_ID.test(v) ? { _id: new ObjectId(v) } : { code: v };
  const c = await mongoose.connection.db
    .collection('courses')
    .findOne(filter, { projection: { _id: 1 } });
  return c?._id ?? null;
}

// Terms: accept a Mongo id OR "2025-2026-Fall" (academic year + season)
export function termFilter(ref) {
  const v = String(ref ?? '').trim();
  if (!v) return null;
  if (OBJECT_ID.test(v)) return { _id: new ObjectId(v) };
  const m = v.match(/^(\d{4}-\d{4})[-\s/](Winter|Spring|Summer|Fall)$/i);
  if (!m) return null;
  const season = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase();
  return { academicYear: m[1], season };
}
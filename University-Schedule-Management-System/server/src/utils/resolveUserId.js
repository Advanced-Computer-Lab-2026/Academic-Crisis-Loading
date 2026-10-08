import mongoose from 'mongoose';

const ObjectId = mongoose.Types.ObjectId;
const OBJECT_ID = /^[a-f\d]{24}$/i;

// Filter from an ObjectId, an email, or a student ID like 61-10007
export function userFilter(ref) {
  const v = String(ref ?? '').trim();
  if (!v) return null;
  if (OBJECT_ID.test(v)) return { _id: new ObjectId(v) };
  if (v.includes('@')) return { email: v.toLowerCase() };
  return { studentId: v };
}

export async function findUserByRef(ref, extra = {}, projection) {
  const f = userFilter(ref);
  if (!f) return null;
  return mongoose.connection.db.collection('users')
    .findOne({ ...f, ...extra }, projection ? { projection } : undefined);
}

export async function resolveUserId(ref, extra = {}) {
  const u = await findUserByRef(ref, extra, { _id: 1 });
  return u?._id ?? null;
}

// Course: ObjectId or code ("CSEN 102")
export async function resolveCourseId(ref) {
  const v = String(ref ?? '').trim();
  if (!v) return null;
  const filter = OBJECT_ID.test(v) ? { _id: new ObjectId(v) } : { code: v };
  const c = await mongoose.connection.db.collection('courses')
    .findOne(filter, { projection: { _id: 1 } });
  return c?._id ?? null;
}
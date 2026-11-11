// Usage (from /server):
//   node scripts/seedScheduleActivity.js          -> copies existing "Processed"/"Reopened" workflow log entries into the history
//   node scripts/seedScheduleActivity.js --demo   -> adds sample history for up to 3 advising students (for testing the page)
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import Workflow from '../src/models/Workflow.js';
import { ScheduleActivity } from '../src/models/ScheduleActivity.js';
import { activityFor } from '../src/services/scheduleActivityService.js';

const roleOf = (u) => String(u?.role || '').replace(/_/g, '-');
const snap = (u) => ({ staff: u?._id || null, staffName: u?.fullName || u?.name || null, staffEmail: u?.email || null, staffRole: u ? roleOf(u) : null });
const daysAgo = (n, h = 0) => new Date(Date.now() - n * 86400000 - h * 3600000);

async function backfill() {
  // Processed/Reopened by status, or by action name (reopening sends a schedule back to Draft)
  const log = (await Workflow.find({ $or: [{ toStatus: { $in: ['Processed', 'Reopened'] } }, { action: { $in: ['Schedule Processed', 'Schedule Reopened'] } }] }).sort({ createdAt: 1, _id: 1 }).lean())
    .filter((w) => activityFor(w));
  const done = new Set((await ScheduleActivity.find({ workflow: { $ne: null } }).select('workflow').lean()).map((a) => String(a.workflow)));
  const processed = new Map();
  let added = 0;
  for (const w of log) {
    const key = String(w.student);
    const kind = activityFor(w);
    if (kind === 'Processed') processed.set(key, (processed.get(key) || 0) + 1);
    if (done.has(String(w._id))) continue;
    const [student, staff] = await Promise.all([User.findById(w.student).lean(), w.performedBy ? User.findById(w.performedBy).lean() : null]);
    if (!student?.studentId) continue;
    await ScheduleActivity.create({
      student: student._id, studentId: student.studentId, action: kind,
      scheduleVersion: kind === 'Processed' ? processed.get(key) : Math.max(processed.get(key) || 0, 1),
      ...snap(staff), performedAt: w.createdAt, reopeningReason: kind === 'Reopened' ? w.reason || null : null, workflow: w._id
    });
    added += 1;
  }
  console.log(`Copied ${added} entries from the workflow log (${log.length} processing/reopening actions found).`);
}

async function demo() {
  const students = await User.find({ role: { $in: ['advising_student', 'advising-student'] }, studentId: { $exists: true } }).limit(3).lean();
  const staff = await User.find({ role: { $in: ['coordinator', 'administrator', 'advisor'] }, email: { $exists: true } }).limit(3).lean();
  if (!students.length || !staff.length) throw new Error('Need advising students and staff accounts in the users collection');
  // entries made by the real hook always have a workflow id, so workflow:null means earlier demo data
  await ScheduleActivity.deleteMany({ student: { $in: students.map((s) => s._id) }, workflow: null });
  const out = [];
  students.forEach((s, i) => {
    const a = staff[i % staff.length], b = staff[(i + 1) % staff.length];
    [['Processed', 1, a, daysAgo(12 - i, 3), null], ['Reopened', 1, b, daysAgo(8 - i, 1), '[demo] Course group clash found after processing'], ['Processed', 2, a, daysAgo(5 - i), null]]
      .forEach(([action, scheduleVersion, who, performedAt, reopeningReason]) =>
        out.push({ student: s._id, studentId: s.studentId, action, scheduleVersion, ...snap(who), performedAt, reopeningReason }));
  });
  await ScheduleActivity.insertMany(out);
  console.log(`Added ${out.length} demo entries for ${students.length} students.`);
}

async function main() {
  await connectDB();
  await (process.argv.includes('--demo') ? demo() : backfill());
  await mongoose.disconnect();
}
main().catch(async (e) => { console.error(e.message); await mongoose.disconnect(); process.exitCode = 1; });
// Read-only coverage audit for the Sprint 2 evaluation checklist. Uses the app's own rule functions.
//   node scripts/sprint2/audit.mjs
import 'dotenv/config';
import mongoose from 'mongoose';
import { calculateAllowance, bachelorEligibility, buildCourseIndex } from '../../src/services/advisingRules.js';
import { loadCatalog, mandatoryCandidates, validateDraft } from '../../src/services/advisingScheduleService.js';

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
const db = mongoose.connection.db;
const col = n => db.collection(n);
const count = (arr, key) => arr.reduce((m, x) => { const k = typeof key === 'function' ? key(x) : x[key]; m[k] = (m[k] || 0) + 1; return m; }, {});
const line = (label, value) => console.log(`  ${label.padEnd(44)} ${typeof value === 'object' ? JSON.stringify(value) : value}`);

const users = await col('users').find({}).toArray();
console.log('\n# Accounts');
line('by role', count(users, 'role'));
line('active / inactive', count(users, u => u.isActive === false ? 'inactive' : 'active'));
line('enrollmentStatus (students)', count(users.filter(u => u.studentType), u => u.enrollmentStatus ?? '—'));

const catalog = await loadCatalog();
const courses = await col('courses').find({}).toArray();
const index = buildCourseIndex(courses);
console.log('\n# Courses');
line('total / electives', `${courses.length} / ${courses.filter(c => c.courseType === 'elective').length}`);
line('with prerequisites', courses.filter(c => (c.prerequisites || []).length).length);

const terms = await col('terms').find({}).sort({ termStart: 1 }).toArray();
const now = new Date();
console.log('\n# Terms');
for (const t of terms) line(`${t.season} ${t.academicYear}`, `${t.termStart?.toISOString?.().slice(0, 10)} → ${t.termEnd?.toISOString?.().slice(0, 10)}  ${t.termEnd < now ? 'PAST' : t.termStart > now ? 'FUTURE' : 'CURRENT'}  advising deadline ${t.advisingDeadline?.toISOString?.().slice(0, 10)}`);

const offerings = await col('courseofferings').find({}).toArray();
console.log('\n# Offerings');
line('by term/status', count(offerings, o => `${o.term} ${o.academicYear} ${o.status}`));
const slotsOf = o => o.slots || [];
line('offerings with >1 group of a type', offerings.filter(o => ['lecture', 'tutorial', 'lab'].some(t => new Set(slotsOf(o).filter(s => s.type === t).map(s => s.groupNumber)).size > 1)).length);
line('full slots (assigned >= max)', offerings.reduce((n, o) => n + slotsOf(o).filter(s => (s.assignedCount ?? 0) >= (s.maxCapacity ?? Infinity)).length, 0));

const students = users.filter(u => u.studentType);
const advising = students.filter(u => u.studentType === 'advising');
const normal = students.filter(u => u.studentType === 'normal');
console.log(`\n# Advising students (${advising.length})`);
const drafts = await col('scheduledrafts').find({}).toArray();
const rows = [];
for (const s of advising) {
  const cand = await mandatoryCandidates(s, catalog);
  const failed = [...cand.values()].filter(c => c.reason === 'failed').length;
  const unattended = [...cand.values()].filter(c => c.reason !== 'failed').length;
  const allowance = calculateAllowance(s);
  const bachelor = bachelorEligibility(s, index);
  const myDrafts = drafts.filter(d => String(d.student) === String(s._id));
  const draftStates = [];
  for (const d of myDrafts) {
    let state = d.status;
    if (/^draft/i.test(d.status)) { const { issues } = await validateDraft({ student: s, draft: d, catalog }); state = issues.some(i => i.severity === 'blocking') ? 'Draft(incomplete)' : 'Draft(complete)'; }
    draftStates.push(`${d.term}${String(d.academicYear).slice(-2)}:${state}`);
  }
  rows.push({ id: s.studentId, name: s.fullName, sem: s.currentSemester, gpa: s.gpa, standing: s.academicStanding, major: s.major, group: s.studyGroup ?? s.group, enroll: s.enrollmentStatus,
    failed, unattended, allowance: allowance.creditHourAllowance, extra: allowance.canReceiveExtraHours ? 'yes' : 'no', bachelor: bachelor.eligible ? 'yes' : 'no', exitExam: failed === 1 ? 'yes' : 'no', drafts: draftStates.join(' ') || '—' });
}
console.table(rows);

console.log(`\n# Normal students (${normal.length})`);
const groups = await col('schedule-groups').find({}).toArray();
line('schedule groups by term/major/semester', count(groups, g => `${g.term}${String(g.academicYear).slice(-2)} ${g.major} S${g.semester}`));
line('normal students with a group', normal.filter(u => u.studyGroup || u.scheduleGroup || u.groupNumber).length);

console.log('\n# Requests');
line('swap_requests', count(await col('swap_requests').find({}).toArray(), 'status'));
line('advisingslotchangerequests', count(await col('advisingslotchangerequests').find({}).toArray(), 'status'));
line('schedulechangerequests', count(await col('schedulechangerequests').find({}).toArray(), 'status'));
line('mandatorycourseremovalrequests', count(await col('mandatorycourseremovalrequests').find({}).toArray(), 'status'));
line('extrahoursrequests decision', count(await col('extrahoursrequests').find({}).toArray(), 'decision'));
line('extrahoursrequests settlement', count(await col('extrahoursrequests').find({}).toArray(), 'settlementStatus'));
line('exitexamrequests', count(await col('exitexamrequests').find({}).toArray(), 'status'));
line('graduationplans', count(await col('graduationplans').find({}).toArray(), 'status'));
line('offeringpublishrequests', count(await col('offeringpublishrequests').find({}).toArray(), 'status'));

console.log('\n# Payments');
line('financial records', count(await col('extrahoursfinancialrecords').find({}).toArray(), 'status'));
line('wallet balances (EGP)', (await col('wallets').find({}).toArray()).map(w => (w.balancePiasters ?? 0) / 100).join(', '));

console.log('\n# History');
const acts = await col('scheduleactivities').find({}).toArray();
line('schedule activities by action', count(acts, 'action'));
line('distinct students / staff', `${new Set(acts.map(a => String(a.student))).size} / ${new Set(acts.map(a => a.staffEmail)).size}`);
line('date range', `${acts.map(a => a.performedAt).sort()[0]?.toISOString?.().slice(0, 10)} → ${acts.map(a => a.performedAt).sort().at(-1)?.toISOString?.().slice(0, 10)}`);
await mongoose.disconnect();

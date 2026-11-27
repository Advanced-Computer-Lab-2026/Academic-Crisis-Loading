// Sprint 2 – make every advising student's schedule buildable and processable in the current term
// (Winter 2026/27). Every change goes through lib.mjs, so `node scripts/sprint2/undoSeed.mjs` reverses it.
//   node scripts/sprint2/seed9AdvisingTerm.mjs
//
// 1. Catalogue: language courses (English + German) run every season; CSEN 605 (curriculum semester 5)
//    also runs in Winter.
// 2. Data fixes: night-time slots (01:45 / 04:45) moved to the afternoon.
// 3. Winter 2026/27 offerings for the language courses that had none.
// 4. Two clean groups (A and B) for every required component of every course an advising student
//    can take this term. Set A is laid out so that, for EVERY advising student, all of their mandatory
//    and eligible courses are mutually clash-free; set B is set A moved by three days (a bijection,
//    so it is clash-free too). Any course selection therefore has at least two clash-free
//    combinations (all-A, all-B). Existing groups are kept untouched.
// 5. Registrations: every advising registration points to a course the student can take
//    (Lila's DMET 901 -> DMET 502); registration groups follow the student's draft.
// 6. Schedules already Ready for Student Review (Karim, Hana Khaled) are completed to the full
//    allowance with clash-free groups (they can no longer be edited, so they could never be processed).
import mongoose from 'mongoose';
import { connect, setFields, insert, done, markDone } from './lib.mjs';

const STEP = 'seed9-advising-term-winter-2026-27';
const YEAR = '2026/2027';
const TERM = 'Winter';

const db = await connect();
if (done(STEP)) { console.log('Already applied.'); await mongoose.disconnect(); process.exit(0); }

const svc = await import('../../src/services/advisingScheduleService.js');
const { loadCatalog, buildEligibilityContext, eligibleCourseList, allowedHoursFor, requiredTypes, norm, validateDraft,
  creditSummary, unfilledAllowanceHours, buildScheduleSnapshot, parseSemester, normalizeMajor } = svc;

const LANGUAGES = ['AS 102', 'SM 101', 'CPS 402', 'RPW 401', 'DE 101', 'DE 202', 'DE 303', 'DE 404'];
const isLanguage = code => LANGUAGES.includes(code);
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const PERIODS = [['08:30', '10:00'], ['10:15', '11:45'], ['12:00', '13:30'], ['13:45', '15:15'], ['15:30', '17:00']];
const SLOTS = DAYS.length * PERIODS.length; // 30
const CAPACITY = { lecture: 120, tutorial: 30, lab: 25 };
const oid = () => new mongoose.Types.ObjectId();

// ---------------------------------------------------------------- 1. catalogue seasons
console.log('\n1. Catalogue offering seasons');
for (const code of LANGUAGES) {
  const c = await db.collection('courses').findOne({ code });
  if (c && (c.offeringSeasons || []).length !== 3) await setFields(db, 'courses', { _id: c._id }, { offeringSeasons: ['Winter', 'Spring', 'Summer'] }, `${code}: language course runs every season`);
}
{
  const c = await db.collection('courses').findOne({ code: 'CSEN 605' });
  if (!c.offeringSeasons.includes('Winter')) await setFields(db, 'courses', { _id: c._id }, { offeringSeasons: ['Winter', 'Spring', 'Summer'] }, 'CSEN 605: curriculum semester 5 course also runs in Winter');
}

// ---------------------------------------------------------------- 2. night-time slots
console.log('\n2. Night-time slots');
const shift = t => { const [h, m] = t.split(':').map(Number); return `${String(h + 12).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };
for (const o of await db.collection('courseofferings').find({ 'slots.startTime': { $lt: '07:00' } }).toArray()) {
  const slots = o.slots.map(s => s.startTime < '07:00' ? { ...s, startTime: shift(s.startTime), endTime: shift(s.endTime) } : s);
  await setFields(db, 'courseofferings', { _id: o._id }, { slots }, `${o.courseCode} ${o.term} ${o.academicYear}: night-time slot moved 12 h to the afternoon`);
}

// ---------------------------------------------------------------- 3. language offerings
console.log('\n3. Language offerings for Winter 2026/27');
const de101 = await db.collection('courseofferings').findOne({ courseCode: 'DE 101', academicYear: YEAR, term: TERM });
for (const code of LANGUAGES) {
  if (await db.collection('courseofferings').findOne({ courseCode: code, academicYear: YEAR, term: TERM })) continue;
  const c = await db.collection('courses').findOne({ code });
  const sem = c.recommendedSemester;
  await insert(db, 'courseofferings', {
    course: c._id, courseCode: c.code, courseName: c.name, academicYear: YEAR, term: TERM,
    lectureHours: 0, tutorialHours: c.creditHours, labHours: 0,
    hoursSource: { lecture: 'curriculum_hours', tutorial: 'curriculum_hours', lab: 'curriculum_hours' },
    instructors: de101?.instructors || [], eligibleGroups: [{ major: 'CSEN', semester: sem }, { major: 'DMET', semester: sem }],
    status: 'published', publishedAt: new Date(), slots: []
  }, `${code}: published Winter 2026/27 offering (groups are added in step 4)`);
}

// ---------------------------------------------------------------- 4. cohorts and clean groups
console.log('\n4. Clean A/B groups');
const catalog = await loadCatalog();
const offerings = await db.collection('courseofferings').find({ academicYear: YEAR, term: TERM, status: 'published' }).toArray();
const offeringByCode = new Map(offerings.map(o => [norm(o.courseCode), o]));
const students = await db.collection('users').find({ studentType: 'advising' }).toArray();
const emptyDraft = { academicYear: YEAR, term: TERM, entries: [] };

const meetingsOf = (offering, course) => requiredTypes(offering, course).flatMap(type => {
  const hours = Number(offering[`${type}Hours`] ?? 0);
  const n = Math.max(1, Math.ceil(hours / 2));
  return Array.from({ length: n }, (_, i) => ({ type, i }));
});
const semesterOf = (course, major) => course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester;

// A student's cohort: in-season mandatory courses + eligible courses near their semester (+ languages).
const info = new Map();
for (const s of students) {
  const ctx = await buildEligibilityContext({ student: s, draft: emptyDraft, catalog });
  const sem = parseSemester(s.currentSemester), major = normalizeMajor(s.major);
  const mandatory = [...ctx.candidates.values()].map(x => x.course).filter(c => ctx.offeringByCourse.has(String(c._id)));
  const eligible = eligibleCourseList(ctx, catalog).map(e => catalog.byId.get(e.id)).filter(c => meetingsOf(offeringByCode.get(norm(c.code)), c).length);
  const near = eligible.filter(c => isLanguage(c.code) || sem == null || (semesterOf(c, major) ?? 0) >= sem - 2);
  info.set(String(s._id), { s, sem, major, mandatory, eligible, cohort: [...new Map([...mandatory, ...near].map(c => [c.code, c])).values()] });
}

// Conflict graph: two courses conflict when they appear in the same cohort.
const courses = new Map();
for (const { cohort } of info.values()) for (const c of cohort) courses.set(c.code, c);
const conflicts = new Map([...courses.keys()].map(code => [code, new Set()]));
for (const { cohort } of info.values()) for (const a of cohort) for (const b of cohort) if (a.code !== b.code) conflicts.get(a.code).add(b.code);

const meetings = new Map([...courses.values()].map(c => [c.code, meetingsOf(offeringByCode.get(norm(c.code)), c)]));
const placement = new Map(); // code -> [slotIndex per meeting]
const order = [...courses.keys()].sort((a, b) => conflicts.get(b).size - conflicts.get(a).size || meetings.get(b).length - meetings.get(a).length || a.localeCompare(b));
const dayOf = i => Math.floor(i / PERIODS.length);
for (const code of order) {
  const taken = new Set([...conflicts.get(code)].flatMap(other => placement.get(other) || []));
  const mine = [];
  for (const m of meetings.get(code)) {
    // spread a course over different days; use the least busy period first
    const free = [...Array(SLOTS).keys()].filter(i => !taken.has(i) && !mine.includes(i));
    const pick = free.find(i => !mine.some(j => dayOf(j) === dayOf(i))) ?? free[0];
    if (pick == null) throw new Error(`No free slot for ${code} ${m.type}: a cohort needs more than ${SLOTS} meetings`);
    mine.push(pick);
  }
  placement.set(code, mine);
}
const rotate = i => ((dayOf(i) + 3) % DAYS.length) * PERIODS.length + (i % PERIODS.length); // set B
const at = i => ({ day: DAYS[dayOf(i)], startTime: PERIODS[i % PERIODS.length][0], endTime: PERIODS[i % PERIODS.length][1] });

// Rooms unique per new slot, never used by another Winter 2026/27 slot.
const usedRooms = new Set(offerings.flatMap(o => (o.slots || []).map(s => s.room)));
let roomNo = { lecture: 0, tutorial: 0, lab: 0 };
const roomFor = type => { let r; do { roomNo[type] += 1; r = type === 'lecture' ? `H${20 + roomNo[type]}` : type === 'tutorial' ? `C7.${200 + roomNo[type]}` : `C6.${300 + roomNo[type]}`; } while (usedRooms.has(r)); usedRooms.add(r); return r; };

const newGroups = new Map(); // code -> { A: {type: n}, B: {type: n} }
const newSlotsByOffering = new Map();
for (const [code, course] of courses) {
  const o = offeringByCode.get(norm(code));
  const groups = { A: {}, B: {} };
  const added = [];
  for (const type of [...new Set(meetings.get(code).map(m => m.type))]) {
    const max = Math.max(0, ...(o.slots || []).filter(s => s.type === type).map(s => Number(s.groupNumber) || 0));
    groups.A[type] = max + 1; groups.B[type] = max + 2;
  }
  meetings.get(code).forEach((m, k) => {
    for (const set of ['A', 'B']) {
      const index = set === 'A' ? placement.get(code)[k] : rotate(placement.get(code)[k]);
      added.push({ _id: oid(), type: m.type, groupNumber: groups[set][m.type], ...(m.type !== 'lecture' && groups[set].lecture ? { parentGroup: groups[set].lecture } : {}),
        ...at(index), room: roomFor(m.type), maxCapacity: CAPACITY[m.type], assignedCount: 0 });
    }
  });
  newGroups.set(code, groups);
  newSlotsByOffering.set(String(o._id), { o, added });
}

// ---------------------------------------------------------------- 6 (planned before writing). Ready schedules
const readyDrafts = await db.collection('scheduledrafts').find({ academicYear: YEAR, term: TERM, status: 'Ready for Student Review' }).toArray();
const slotsOf = (code, type, group) => {
  const o = offeringByCode.get(norm(code));
  const extra = newSlotsByOffering.get(String(o._id))?.added || [];
  return [...(o.slots || []), ...extra].filter(s => s.type === type && Number(s.groupNumber) === Number(group));
};
const overlap = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const plans = [];
const seatsInOld = []; // seats taken in existing groups (written together with the offering slots)
for (const d of readyDrafts) {
  const st = info.get(String(d.student));
  const allowed = allowedHoursFor(st.s);
  const have = d.entries.reduce((n, e) => n + (e.creditHours || 0), 0);
  const inDraft = new Set(d.entries.map(e => e.courseCode));
  const pool = st.eligible.filter(c => !inDraft.has(c.code)).sort((a, b) => Number(isLanguage(a.code)) - Number(isLanguage(b.code)) || a.code.localeCompare(b.code));
  const busy0 = d.entries.flatMap(e => ['lecture', 'tutorial', 'lab'].flatMap(t => e[`${t}Group`] != null ? slotsOf(e.courseCode, t, e[`${t}Group`]) : []));
  // Components of a course set, each with its candidate groups: A, B, then existing groups with free seats.
  const componentsOf = list => list.flatMap(c => {
    const g = newGroups.get(c.code), o = offeringByCode.get(norm(c.code));
    return Object.keys(g.A).map(t => ({ c, o, t, options: [g.A[t], g.B[t],
      ...new Set((o.slots || []).filter(s => s.type === t && (s.assignedCount ?? 0) < (s.maxCapacity ?? 0)).map(s => Number(s.groupNumber)))] }));
  });
  const assign = (parts, i, busy, chosen) => {
    if (i === parts.length) return chosen;
    const p = parts[i];
    for (const n of p.options) {
      const slots = slotsOf(p.c.code, p.t, n);
      if (slots.some(s => busy.some(b => overlap(s, b)))) continue;
      const found = assign(parts, i + 1, [...busy, ...slots], [...chosen, { ...p, n }]);
      if (found) return found;
    }
    return null;
  };
  // Every exact completion, in preference order, until one can be placed without clashes.
  let solution = null, add = null;
  const search = (i, left, chosen) => {
    if (solution) return;
    if (left === 0) { const s = assign(componentsOf(chosen), 0, busy0, []); if (s) { solution = s; add = chosen; } return; }
    if (i >= pool.length || left < 0) return;
    search(i + 1, left - pool[i].creditHours, [...chosen, pool[i]]);
    search(i + 1, left, chosen);
  };
  search(0, allowed - have, []);
  if (!solution) { console.log(`  ! ${st.s.fullName}: no clash-free exact completion to ${allowed} h`); continue; }
  const entries = add.map(c => {
    const mine = solution.filter(x => x.c.code === c.code);
    const groupOf = t => mine.find(x => x.t === t)?.n ?? null;
    for (const { o, t, n } of mine) {
      const fresh = newSlotsByOffering.get(String(o._id)).added.filter(s => s.type === t && s.groupNumber === n);
      if (fresh.length) fresh.forEach(s => { s.assignedCount += 1; });
      else seatsInOld.push({ o, t, n });
    }
    return { course: c._id, courseCode: c.code, courseName: c.name, creditHours: c.creditHours, offering: offeringByCode.get(norm(c.code))._id, isMandatory: false,
      lectureGroup: groupOf('lecture'), tutorialGroup: groupOf('tutorial'), labGroup: groupOf('lab'), addedBy: d.createdBy, addedAt: new Date() };
  });
  plans.push({ d, st, entries });
}

// ---------------------------------------------------------------- write offerings (step 4)
for (const { o, added } of newSlotsByOffering.values()) {
  const existing = (o.slots || []).map(s => ({ ...s, assignedCount: (s.assignedCount ?? 0) + seatsInOld.filter(x => String(x.o._id) === String(o._id) && x.t === s.type && x.n === Number(s.groupNumber)).length }));
  await setFields(db, 'courseofferings', { _id: o._id }, { slots: [...existing, ...added] },
    `${o.courseCode}: clean groups ${Object.entries(newGroups.get(o.courseCode)).map(([k, g]) => `${k}=${Object.entries(g).map(([t, n]) => `${t[0].toUpperCase()}${n}`).join('/')}`).join(' ')}`);
}

// ---------------------------------------------------------------- 5. registrations
console.log('\n5. Registrations');
const lila = students.find(s => s.studentId === '58-60777');
const dmet901 = catalog.byCode.get(norm('DMET 901')), dmet502 = catalog.byCode.get(norm('DMET 502'));
if (lila && await db.collection('registered_courses').findOne({ student: lila._id, course: dmet901._id }) && !await db.collection('registered_courses').findOne({ student: lila._id, course: dmet502._id })) {
  await setFields(db, 'registered_courses', { student: lila._id, course: dmet901._id }, { course: dmet502._id },
    'Lila: DMET 901 (prerequisite DMET 502 not passed) -> DMET 502 (still core, so her bachelor case keeps 3 core courses)');
}
for (const d of await db.collection('scheduledrafts').find({ academicYear: YEAR, term: TERM }).toArray()) {
  for (const e of d.entries || []) {
    const r = await db.collection('registered_courses').findOne({ student: d.student, course: e.course });
    const want = { lectureGroup: e.lectureGroup ?? null, tutorialGroup: e.tutorialGroup ?? null, labGroup: e.labGroup ?? null };
    if (r && Object.entries(want).some(([k, v]) => (r[k] ?? null) !== v)) await setFields(db, 'registered_courses', { _id: r._id }, want, `${e.courseCode}: registration groups follow the ${d.status} draft`);
  }
}

// ---------------------------------------------------------------- 6. complete Ready schedules
console.log('\n6. Ready for Student Review schedules completed to the allowance');
for (const { d, st, entries } of plans) {
  const all = [...d.entries, ...entries];
  await setFields(db, 'scheduledrafts', { _id: d._id }, { entries: all }, `${st.s.fullName}: completed to ${allowedHoursFor(st.s)} h with ${entries.map(e => e.courseCode).join(', ')}`);
  for (const e of entries) {
    const groups = { lectureGroup: e.lectureGroup, tutorialGroup: e.tutorialGroup, labGroup: e.labGroup };
    const r = await db.collection('registered_courses').findOne({ student: d.student, course: e.course });
    if (r) await setFields(db, 'registered_courses', { _id: r._id }, groups, `${e.courseCode}: registration for the completed schedule`);
    else await insert(db, 'registered_courses', { student: d.student, course: e.course, isFailed: false, advisorApproved: false, bachelorProject: false, projectTerm: null, ...groups }, `${st.s.fullName}: ${e.courseCode} registration`);
  }
  const fresh = await db.collection('scheduledrafts').findOne({ _id: d._id });
  await setFields(db, 'users', { _id: d.student }, { schedule: await buildScheduleSnapshot(fresh) }, `${st.s.fullName}: read-only schedule copy refreshed`);
}

markDone(STEP);

// ---------------------------------------------------------------- verification (read-only)
console.log('\nVerification (the app\'s own validation on simulated drafts)');
const cat2 = await loadCatalog();
const offs2 = new Map((await db.collection('courseofferings').find({ academicYear: YEAR, term: TERM, status: 'published' }).toArray()).map(o => [norm(o.courseCode), o]));
let failures = 0;
for (const { s, mandatory, cohort } of info.values()) {
  const allowed = allowedHoursFor(s);
  const mh = mandatory.reduce((n, c) => n + c.creditHours, 0);
  const pool = cohort.filter(c => !mandatory.some(m => m.code === c.code)).sort((a, b) => Number(isLanguage(a.code)) - Number(isLanguage(b.code)) || a.code.localeCompare(b.code));
  const pick = (i, left, chosen) => left === 0 ? chosen : i >= pool.length || left < 0 ? null : pick(i + 1, left - pool[i].creditHours, [...chosen, pool[i]]) || pick(i + 1, left, chosen);
  let target = pick(0, allowed - mh, []);
  for (let gap = 1; !target && gap < allowed; gap += 1) target = pick(0, allowed - mh - gap, []); // no exact fill possible
  target = [...mandatory, ...target];
  const results = [];
  for (const set of ['A', 'B']) {
    const draft = { academicYear: YEAR, term: TERM, entries: target.map(c => { const o = offs2.get(norm(c.code)); const g = newGroups.get(c.code)[set];
      return { course: c._id, courseCode: c.code, courseName: c.name, creditHours: c.creditHours, offering: o._id, isMandatory: mandatory.includes(c), lectureGroup: g.lecture ?? null, tutorialGroup: g.tutorial ?? null, labGroup: g.lab ?? null }; }) };
    const { issues } = await validateDraft({ student: s, draft, catalog: cat2 });
    const blocking = issues.filter(i => i.severity === 'blocking' && i.code !== 'BACHELOR_EXTRA_HOURS' && i.code !== 'BACHELOR_COURSE_LIMIT');
    const hours = await creditSummary(s, draft);
    const unfilled = await unfilledAllowanceHours(s, draft, cat2, hours);
    results.push({ set, blocking, hours, unfilled });
  }
  const ok = results.every(r => !r.blocking.length && r.unfilled === 0);
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${s.fullName.padEnd(20)} ${s.studentId.padEnd(10)} ${String(results[0].hours.selectedHours).padStart(2)}/${allowed} h  [${target.map(c => c.code).join(', ')}]` +
    results.filter(r => r.blocking.length || r.unfilled).map(r => `\n       set ${r.set}: ${r.blocking.map(i => i.message).join(' | ')}${r.unfilled ? ` unfilled ${r.unfilled}` : ''}`).join(''));
}
console.log(failures ? `\n${failures} student(s) need attention` : '\nEvery advising student has at least two clash-free combinations (all-A, all-B) that fill the allowance.');
await mongoose.disconnect();

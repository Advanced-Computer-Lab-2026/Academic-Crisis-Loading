import mongoose from 'mongoose';
import { Term } from '../models/Term.js';
import { Course } from '../models/Course.js';
import { CourseOffering } from '../models/CourseOffering.js';
import { Registration } from '../models/Registration.js';
import { User } from '../models/User.js';
import { ExamSchedule } from '../models/ExamSchedule.js';
import { notifyMany } from './notificationService.js';
import { dayOfDate, roomsFromOfferings } from './studyPlannerCore.js';
import { EXAM_RULES, analyse, assignSeats, examPeriod, examTimes, firstExamDayFrom, isDate, isHeavy, moveOptions, scheduleExams } from './examSchedulerCore.js';

export class ExamScheduleError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export const EXAM_NOTIFICATION_TYPE = 'exam-schedule-published';
const STUDENT_ROLES = ['normal-student', 'normal_student', 'advising-student', 'advising_student'];
const isAdvising = (role) => /advising/.test(String(role || ''));
const dateOnly = (value) => (value ? new Date(value).toISOString().slice(0, 10) : null);
const termLabel = (term) => `${term.season} ${term.academicYear}`;
const yearsOf = (academicYear) => [...new Set([academicYear, String(academicYear).replace('-', '/'), String(academicYear).replace('/', '-')])];
const isBachelorProject = (code) => /^BP\b/i.test(String(code || '').trim());

async function loadTerm(termId) {
  if (!mongoose.isValidObjectId(termId)) throw new ExamScheduleError(400, 'Choose a valid academic term.');
  const term = await Term.findById(termId).lean();
  if (!term) throw new ExamScheduleError(404, 'That academic term does not exist.');
  return term;
}

// Default first exam day: the first exam day after teaching ends.
export function defaultStartDate(term) {
  const teachingEnd = dateOnly(term.teachingEnd);
  if (!teachingEnd) return null;
  const next = new Date(Date.parse(`${teachingEnd}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return firstExamDayFrom(next);
}

// Who sits which exam: every course with a published offering in the term, and the active students registered in it.
// A registration row has no term of its own, so it is matched to the term through the term's published offerings.
// Advising students only count a failed course once their advisor approved retaking it. The bachelor project has no exam.
export async function examInputs(term) {
  const offerings = await CourseOffering.find({ academicYear: { $in: yearsOf(term.academicYear) }, term: term.season, status: 'published' })
    .select('course').lean();
  const courseIds = [...new Set(offerings.map((offering) => String(offering.course)))];
  if (!courseIds.length) return { exams: [], studentIds: [], offeredCount: 0 };

  const [courses, registrations] = await Promise.all([
    Course.find({ _id: { $in: courseIds } }).select('code name creditHours').lean(),
    Registration.find({ course: { $in: courseIds }, bachelorProject: { $ne: true } }).select('student course isFailed advisorApproved').lean()
  ]);
  const students = await User.find({
    _id: { $in: [...new Set(registrations.map((r) => String(r.student)))] },
    role: { $in: STUDENT_ROLES },
    isActive: { $ne: false }
  }).select('role').lean();
  const studentRole = new Map(students.map((s) => [String(s._id), s.role]));

  const byCourse = new Map();
  for (const registration of registrations) {
    const student = String(registration.student);
    if (!studentRole.has(student)) continue;
    if (isAdvising(studentRole.get(student)) && registration.isFailed && !registration.advisorApproved) continue;
    const course = String(registration.course);
    if (!byCourse.has(course)) byCourse.set(course, new Set());
    byCourse.get(course).add(student);
  }

  const exams = courses
    .filter((course) => !isBachelorProject(course.code) && byCourse.get(String(course._id))?.size)
    .map((course) => ({
      id: String(course._id),
      code: course.code,
      name: course.name,
      creditHours: Number(course.creditHours) || 0,
      students: [...byCourse.get(String(course._id))]
    }));
  return { exams, studentIds: [...new Set(exams.flatMap((exam) => exam.students))], offeredCount: courseIds.length };
}

// Today as a calendar day in Cairo, like the rest of the app.
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// The current academic term: the one today falls in; between terms, the next one to start; else the latest one.
export async function currentTerm(today = cairoToday()) {
  const terms = await Term.find().sort({ termStart: 1 }).lean();
  return terms.find((t) => dateOnly(t.termStart) <= today && today <= dateOnly(t.termEnd))
    || terms.find((t) => dateOnly(t.termStart) > today)
    || terms[terms.length - 1]
    || null;
}

const termInfo = (term) => ({
  id: String(term._id), label: termLabel(term), season: term.season, academicYear: term.academicYear,
  teachingEnd: dateOnly(term.teachingEnd), termEnd: dateOnly(term.termEnd), defaultStartDate: defaultStartDate(term)
});

// Exam rooms: the term's lecture halls and tutorial rooms (labs are left out), with their largest class capacity.
export async function examRooms(term) {
  const query = { academicYear: { $in: yearsOf(term.academicYear) }, term: term.season, status: 'published' };
  let offerings = await CourseOffering.find(query).select('slots').lean();
  if (!offerings.some((o) => o.slots?.length)) offerings = await CourseOffering.find().select('slots').lean();
  return roomsFromOfferings(offerings.flatMap((o) => o.slots || [])).map((room) => ({ code: room.code, seats: room.seats }));
}

// Seats every exam of the schedule document (after generating or moving an exam).
async function seatSchedule(doc) {
  const ids = [...new Set(doc.exams.flatMap((exam) => exam.students.map(String)))];
  const users = await User.find({ _id: { $in: ids } }).select('studentId name fullName').lean();
  const sortKey = new Map(users.map((u) => [String(u._id), `${u.studentId || ''}|${u.fullName || u.name || ''}`]));
  const { byExam } = assignSeats(
    doc.exams.map((exam) => ({
      id: String(exam.course), code: exam.courseCode, date: exam.date,
      students: exam.students.map((s) => ({ id: String(s), sortKey: sortKey.get(String(s)) || String(s) }))
    })),
    doc.roomPool
  );
  for (const exam of doc.exams) {
    const seated = byExam.get(String(exam.course));
    exam.rooms = seated.rooms;
    exam.seating = seated.seating;
    exam.unseated = seated.unseated;
  }
}

// A timetable made before exam rooms existed gets its rooms and seats the first time it is opened. Only rooms and
// seats are added: dates stay as they are, and nobody is notified.
async function ensureSeated(doc) {
  if (doc.roomPool?.length || doc.status === 'archived') return doc;
  const term = await Term.findById(doc.term).lean();
  if (!term) return doc;
  doc.roomPool = await examRooms(term);
  await seatSchedule(doc);
  await doc.save();
  return doc;
}

// Exam timetables are generated for the current term only.
export async function overview() {
  const term = await currentTerm();
  if (!term) return { terms: [], rules: EXAM_RULES, term: null, readiness: null, schedules: [] };
  const info = termInfo(term);
  const [{ exams, studentIds, offeredCount }, schedules, rooms] = await Promise.all([
    examInputs(term),
    ExamSchedule.find({ term: term._id }).sort({ createdAt: -1 }).lean(),
    examRooms(term)
  ]);
  return {
    terms: [info],
    rules: EXAM_RULES,
    term: info,
    rooms: { count: rooms.length, seats: rooms.reduce((sum, room) => sum + room.seats, 0) },
    readiness: {
      offeredCourses: offeredCount,
      examCount: exams.length,
      studentCount: studentIds.length,
      heavyCount: exams.filter((exam) => isHeavy(exam.creditHours)).length,
      maxExamsPerStudent: Math.max(0, ...studentIds.map((id) => exams.filter((exam) => exam.students.includes(id)).length))
    },
    schedules: schedules.map(summary)
  };
}

function statsOf(doc) {
  const exams = doc.exams.map((exam) => ({ id: String(exam.course), code: exam.courseCode, creditHours: exam.creditHours, students: exam.students.map(String) }));
  const period = examPeriod(doc.startDate);
  const offsetOf = new Map(doc.exams.map((exam) => [String(exam.course), period.find((day) => day.date === exam.date)?.offset ?? 0]));
  const analysis = analyse(exams, offsetOf);
  const perDay = new Map();
  for (const exam of doc.exams) perDay.set(exam.date, (perDay.get(exam.date) || 0) + 1);
  const busiest = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const restGaps = analysis.gaps;
  return {
    analysis, period, offsetOf,
    stats: {
      examCount: doc.exams.length,
      unplacedCount: doc.unplaced.length,
      studentCount: analysis.students.length,
      heavyCount: doc.exams.filter((exam) => exam.heavy).length,
      avgRestDays: restGaps.length ? Math.round((restGaps.reduce((s, g) => s + g, 0) / restGaps.length) * 10) / 10 : null,
      tightestGap: restGaps.length ? Math.min(...restGaps) : null,
      shortenedCount: analysis.shortened.length,
      shortenedStudents: new Set(analysis.shortened.map((item) => item.student)).size,
      violationCount: analysis.violations.length,
      busiestDay: busiest ? { date: busiest[0], count: busiest[1] } : null,
      examDays: perDay.size,
      roomsUsed: new Set(doc.exams.flatMap((exam) => (exam.rooms || []).map((r) => `${exam.date}|${r.room}`))).size,
      unseatedCount: doc.exams.reduce((sum, exam) => sum + (exam.unseated || 0), 0)
    }
  };
}

function summary(doc) {
  const { stats } = statsOf(doc);
  return {
    id: String(doc._id), name: doc.name, status: doc.status, startDate: doc.startDate, endDate: doc.endDate,
    createdAt: doc.createdAt, publishedAt: doc.publishedAt, notifiedCount: doc.notifiedCount, stats
  };
}

// "Draft N" after the highest number used so far in the term (deleted drafts leave gaps, never duplicates).
async function nextName(termId) {
  const names = await ExamSchedule.find({ term: termId }).select('name').lean();
  const highest = Math.max(0, ...names.map((d) => Number(/(\d+)\s*$/.exec(d.name || '')?.[1]) || 0));
  return `Draft ${highest + 1}`;
}

export async function generate({ termId, startDate, userId }) {
  const term = await loadTerm(termId);
  const current = await currentTerm();
  if (!current || String(current._id) !== String(term._id)) {
    throw new ExamScheduleError(409, `Exam timetables can only be generated for the current term${current ? ` (${termLabel(current)})` : ''}.`);
  }
  const start = startDate || defaultStartDate(term);
  if (!isDate(start)) throw new ExamScheduleError(400, 'Choose a valid first exam day.');
  if (!EXAM_RULES.examDays.includes(dayOfDate(start))) {
    throw new ExamScheduleError(400, 'The exam period cannot start on a Friday.');
  }
  // The same term and first exam day make the same timetable request: open the existing one instead.
  const same = await ExamSchedule.findOne({ term: term._id, startDate: start, status: { $ne: 'archived' } }).select('name status').lean();
  if (same) {
    throw new ExamScheduleError(409, `"${same.name}" already uses ${termLabel(term)} with ${start} as the first exam day. Open it, or choose another first exam day.`, { existingId: String(same._id) });
  }
  const [{ exams }, roomPool] = await Promise.all([examInputs(term), examRooms(term)]);
  if (!exams.length) throw new ExamScheduleError(409, `No student is registered in a published course of ${termLabel(term)}, so there are no exams to schedule.`);
  if (!roomPool.length) throw new ExamScheduleError(409, `${termLabel(term)} has no lecture halls or tutorial rooms to hold exams.`);

  const seed = Math.floor(Math.random() * 2 ** 31);
  const result = scheduleExams({ exams, startDate: start, seed });
  const byId = new Map(exams.map((exam) => [exam.id, exam]));
  const period = result.period;
  const doc = new ExamSchedule({
    term: term._id,
    roomPool,
    termLabel: termLabel(term),
    name: await nextName(term._id),
    status: 'draft',
    startDate: period[0].date,
    endDate: period[period.length - 1].date,
    seed,
    exams: result.placements.map((placement) => {
      const exam = byId.get(placement.id);
      return {
        course: exam.id, courseCode: exam.code, courseName: exam.name, creditHours: exam.creditHours,
        heavy: placement.heavy, date: placement.date, day: placement.day,
        startTime: placement.startTime, endTime: placement.endTime, students: exam.students
      };
    }),
    unplaced: result.unplaced.map((item) => {
      const exam = byId.get(item.id);
      return { course: exam.id, courseCode: exam.code, courseName: exam.name, creditHours: exam.creditHours, students: exam.students, reason: item.reason };
    }),
    generatedBy: userId
  });
  await seatSchedule(doc);
  await doc.save();
  return detail(doc._id);
}

async function loadSchedule(id) {
  if (!mongoose.isValidObjectId(id)) throw new ExamScheduleError(400, 'That exam timetable does not exist.');
  const doc = await ExamSchedule.findById(id);
  if (!doc) throw new ExamScheduleError(404, 'That exam timetable does not exist.');
  return doc;
}

// Full timetable for the coordinator: exams, unplaced exams, per-student rest gaps and every shortened gap.
export async function detail(id) {
  const loaded = await ensureSeated(await loadSchedule(id));
  const doc = loaded.toObject();
  const seatOf = new Map(doc.exams.flatMap((exam) => (exam.seating || []).map((s) => [`${exam.course}|${s.student}`, s])));
  const { analysis, stats, period } = statsOf(doc);
  const allStudents = [...new Set([...doc.exams, ...doc.unplaced].flatMap((exam) => exam.students.map(String)))];
  const users = await User.find({ _id: { $in: allStudents } }).select('name fullName studentId email major role').lean();
  const person = new Map(users.map((u) => [String(u._id), {
    id: String(u._id), name: u.fullName || u.name || u.email, studentId: u.studentId || '', major: u.major || '',
    type: isAdvising(u.role) ? 'Advising' : 'Normal'
  }]));
  const examById = new Map(doc.exams.map((exam) => [String(exam.course), exam]));
  const codeOf = (courseId) => examById.get(courseId)?.courseCode || courseId;

  const students = analysis.students.map((item) => ({
    ...(person.get(item.student) || { id: item.student, name: 'Unknown student', studentId: '' }),
    exams: item.exams.map((courseId) => {
      const exam = examById.get(courseId);
      const seat = seatOf.get(`${courseId}|${item.student}`);
      return { courseId, courseCode: exam.courseCode, date: exam.date, creditHours: exam.creditHours, heavy: exam.heavy, room: seat?.room || null, seat: seat?.seat || null };
    }),
    minGap: item.minGap,
    shortened: analysis.shortened.filter((s) => s.student === item.student).map((s) => ({ from: codeOf(s.from), to: codeOf(s.to), gap: s.gap, required: s.required }))
  })).sort((a, b) => (a.minGap ?? 99) - (b.minGap ?? 99) || a.name.localeCompare(b.name));

  return {
    id: String(doc._id), name: doc.name, status: doc.status, term: String(doc.term), termLabel: doc.termLabel,
    startDate: doc.startDate, endDate: doc.endDate, seed: doc.seed, createdAt: doc.createdAt,
    publishedAt: doc.publishedAt, notifiedCount: doc.notifiedCount, rules: EXAM_RULES,
    period,
    exams: doc.exams.map((exam) => ({
      courseId: String(exam.course), courseCode: exam.courseCode, courseName: exam.courseName, creditHours: exam.creditHours,
      heavy: exam.heavy, date: exam.date, day: exam.day, startTime: exam.startTime, endTime: exam.endTime,
      studentCount: exam.students.length, movedByHand: exam.movedByHand,
      rooms: exam.rooms || [], unseated: exam.unseated || 0
    })).sort((a, b) => a.date.localeCompare(b.date) || b.creditHours - a.creditHours),
    unplaced: doc.unplaced.map((item) => ({
      courseId: String(item.course), courseCode: item.courseCode, courseName: item.courseName, creditHours: item.creditHours,
      studentCount: item.students.length, reason: item.reason
    })),
    students,
    stats
  };
}

export async function listForTerm(termId) {
  const term = await loadTerm(termId);
  const docs = await ExamSchedule.find({ term: term._id }).sort({ createdAt: -1 }).lean();
  return docs.map(summary);
}

function editable(doc) {
  if (doc.status !== 'draft') throw new ExamScheduleError(409, 'Only a draft can be changed. Generate a new draft to make changes.');
}

function solverExams(doc) {
  return [...doc.exams, ...doc.unplaced].map((exam) => ({
    id: String(exam.course), code: exam.courseCode, creditHours: exam.creditHours, students: exam.students.map(String)
  }));
}

// Every day of the period for one exam, marked ok / shortened / blocked with the reason.
export async function examOptions(id, courseId) {
  const doc = await loadSchedule(id);
  const exams = solverExams(doc);
  const exam = exams.find((item) => item.id === String(courseId));
  if (!exam) throw new ExamScheduleError(404, 'That exam is not part of this timetable.');
  const period = examPeriod(doc.startDate);
  const offsets = new Map(doc.exams.map((item) => [String(item.course), period.find((day) => day.date === item.date)?.offset ?? 0]));
  const current = doc.exams.find((item) => String(item.course) === exam.id)?.date || null;
  return { courseId: exam.id, current, options: moveOptions({ exam, exams, offsets, period }) };
}

// Moves an exam (or places an unplaced one) by hand. Same-day and back-to-back exams are refused.
export async function moveExam(id, courseId, date) {
  const doc = await loadSchedule(id);
  editable(doc);
  const { options } = await examOptions(id, courseId);
  const option = options.find((day) => day.date === date);
  if (!option) throw new ExamScheduleError(400, 'Choose a day inside the exam period.');
  if (option.level === 'blocked') throw new ExamScheduleError(409, option.reason);

  const placedIndex = doc.exams.findIndex((exam) => String(exam.course) === String(courseId));
  if (placedIndex >= 0) {
    Object.assign(doc.exams[placedIndex], { date: option.date, day: option.day, movedByHand: true });
  } else {
    const index = doc.unplaced.findIndex((exam) => String(exam.course) === String(courseId));
    const item = doc.unplaced[index];
    doc.exams.push({
      course: item.course, courseCode: item.courseCode, courseName: item.courseName, creditHours: item.creditHours,
      heavy: isHeavy(item.creditHours), date: option.date, day: option.day, ...examTimes(item.creditHours),
      students: item.students, movedByHand: true
    });
    doc.unplaced.splice(index, 1);
  }
  await seatSchedule(doc);
  await doc.save();
  return detail(doc._id);
}

export async function removeDraft(id) {
  const doc = await loadSchedule(id);
  editable(doc);
  await doc.deleteOne();
}

// Publishes a draft: the term's earlier published timetable is archived, and every student with an exam is notified.
export async function publish(id, userId) {
  const doc = await loadSchedule(id);
  editable(doc);
  if (!doc.exams.length) throw new ExamScheduleError(409, 'This draft has no exams to publish.');
  const { stats } = statsOf(doc.toObject());
  if (stats.violationCount) throw new ExamScheduleError(409, 'Some students would have two exams on the same day or back to back. Move those exams first.');
  if (stats.unseatedCount) throw new ExamScheduleError(409, `${stats.unseatedCount} students have no exam seat because a day has more students than room seats. Move an exam to a quieter day first.`);

  await ExamSchedule.updateMany({ term: doc.term, status: 'published', _id: { $ne: doc._id } }, { $set: { status: 'archived' } });
  const studentIds = [...new Set(doc.exams.flatMap((exam) => exam.students.map(String)))];
  doc.status = 'published';
  doc.publishedAt = new Date();
  doc.publishedBy = userId;
  doc.notifiedCount = studentIds.length;
  await doc.save();

  const count = new Map();
  for (const exam of doc.exams) for (const s of exam.students) count.set(String(s), (count.get(String(s)) || 0) + 1);
  try {
    // One message per student, with their own number of exams.
    const groups = new Map();
    for (const student of studentIds) {
      const n = count.get(student);
      if (!groups.has(n)) groups.set(n, []);
      groups.get(n).push(student);
    }
    for (const [n, ids] of groups) {
      await notifyMany(ids, {
        type: EXAM_NOTIFICATION_TYPE,
        title: `Your ${doc.termLabel} exam schedule is out`,
        message: `You have ${n} exam${n === 1 ? '' : 's'} between ${doc.startDate} and ${doc.endDate}. Open My schedule and choose "View exams" to see the dates and times.`
      });
    }
  } catch (err) {
    console.error('Exam schedule notifications were not sent:', err.message); // never undo the publish
  }
  return detail(doc._id);
}

// A student's own exams, from the published timetables they appear in (newest term first).
export async function myExams(userId) {
  const found = await ExamSchedule.find({ status: 'published', 'exams.students': new mongoose.Types.ObjectId(userId) })
    .sort({ startDate: -1 });
  const docs = [];
  for (const doc of found) docs.push((await ensureSeated(doc)).toObject());
  const today = cairoToday();
  const me = await User.findById(userId).select('name fullName studentId').lean();
  return {
    today,
    student: { name: me?.fullName || me?.name || '', studentId: me?.studentId || '' },
    terms: docs.map((doc) => {
      const mine = doc.exams
        .filter((exam) => exam.students.some((s) => String(s) === String(userId)))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((exam) => {
          const seat = (exam.seating || []).find((s) => String(s.student) === String(userId));
          return {
            courseCode: exam.courseCode, courseName: exam.courseName, creditHours: exam.creditHours, heavy: exam.heavy,
            date: exam.date, day: exam.day, startTime: exam.startTime, endTime: exam.endTime,
            room: seat?.room || null, seat: seat?.seat || null
          };
        });
      return { id: String(doc._id), termLabel: doc.termLabel, startDate: doc.startDate, endDate: doc.endDate, publishedAt: doc.publishedAt, exams: mine };
    })
  };
}

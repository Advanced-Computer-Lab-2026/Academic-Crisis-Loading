// Study Planner test data: one "needs a new time" (invalidated) study session. The server picks its Rebook suggestion.
//
// Run it against your TESTING database only:
//   mongosh "mongodb://localhost:27017/<your-test-db>" server/scripts/seedInvalidatedStudySession.mongosh.js
// or paste it into a mongosh shell after `use <your-test-db>`.
//
// It shows up for the student in Study Planner → My sessions → "Needs your attention".
// Change the settings below if your data uses other names. Run the CLEAN UP line at the bottom to remove it.

// ---------- settings ----------
const STUDENT = { email: '', fullName: 'Farida Ayman Khattab' };   // email wins if you fill it in
const PARTNER = { email: '', fullName: 'Omar Khaled' };            // optional classmate who accepted ('' fullName = none)
const COURSE_CODE = 'CSEN 503';                                    // falls back to the student's first registered course
const ORIGINAL = { startTime: '14:00', endTime: '15:30', room: '' }; // '' room = picked from published offerings
const DAYS_AHEAD = 2;                                              // the session is this many days from today (Friday skipped)
const REASON = 'The room now has a class then';

// ---------- helpers ----------
const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayOf = (date) => WEEK_DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const findUser = ({ email, fullName }) => (email
  ? db.users.findOne({ email: email.toLowerCase() })
  : fullName ? db.users.findOne({ $or: [{ fullName }, { name: fullName }] }) : null);

// ---------- look up ----------
const student = findUser(STUDENT);
if (!student) throw new Error(`Student not found: ${STUDENT.email || STUDENT.fullName}`);
const partner = findUser(PARTNER);

let course = db.courses.findOne({ code: new RegExp(`^${COURSE_CODE.replace(/\s+/g, '\\s*')}$`, 'i') });
if (!course) {
  const reg = db.registered_courses.findOne({ student: student._id });
  course = reg && db.courses.findOne({ _id: reg.course });
}
if (!course) throw new Error('No course found: set COURSE_CODE to one of the student\'s courses');

const now = new Date();
const term = db.terms.findOne({ teachingStart: { $lte: now }, teachingEnd: { $gte: now } })
  || db.terms.findOne({ termStart: { $gte: now } }, { sort: { termStart: 1 } })
  || db.terms.findOne({}, { sort: { termStart: -1 } });
if (!term) throw new Error('No academic term found');

// Two different bookable rooms from this term's published offerings.
const years = [term.academicYear, String(term.academicYear).replace('-', '/'), String(term.academicYear).replace('/', '-')];
const roomCodes = db.courseofferings.aggregate([
  { $match: { term: term.season, academicYear: { $in: years }, status: 'published' } },
  { $unwind: '$slots' },
  { $match: { 'slots.type': { $in: ['lecture', 'tutorial'] }, 'slots.room': { $nin: [null, ''] } } },
  { $group: { _id: { $toUpper: '$slots.room' }, seats: { $max: '$slots.maxCapacity' } } },
  { $match: { seats: { $gte: 2 } } },
  { $sort: { _id: 1 } }
]).toArray().map((r) => r._id);
const originalRoom = ORIGINAL.room || roomCodes[0] || 'C3.108';

// The date: DAYS_AHEAD from today, moved past Friday.
let date = addDays(cairoToday(), DAYS_AHEAD);
while (dayOf(date) === 'Friday') date = addDays(date, 1);

// ---------- insert ----------
const participants = [{ user: student._id, name: student.fullName || student.name || 'Student', status: 'organizer' }];
if (partner && String(partner._id) !== String(student._id)) {
  participants.push({ user: partner._id, name: partner.fullName || partner.name || 'Classmate', status: 'accepted', respondedAt: now });
}

const result = db.studysessions.insertOne({
  term: term._id,
  course: course._id,
  courseCode: course.code,
  courseName: course.name,
  organizer: student._id,
  participants,
  date,
  day: dayOf(date),
  startTime: ORIGINAL.startTime,
  endTime: ORIGINAL.endTime,
  room: originalRoom,
  status: 'invalidated',
  holdExpiresAt: null,
  statusReason: REASON,
  // Left empty on purpose: when the student opens the Study Planner, the server fills in the first time when
  // everyone in the session and a room are free (and keeps it up to date), so the suggestion is never a clash.
  suggestion: null,
  rebookedTo: null,
  active: false,          // invalidated sessions hold no room and block nobody
  lockKeys: [],
  createdAt: now,
  updatedAt: now          // My sessions shows invalidated sessions changed in the last 7 days
});

print(`Inserted invalidated study session ${result.insertedId}`);
print(`  ${course.code} · ${dayOf(date)} ${date} ${ORIGINAL.startTime}–${ORIGINAL.endTime} · ${originalRoom}`);
print('  Suggested time: filled in by the server the first time the student opens the Study Planner');
print(`  Organizer: ${participants[0].name}${participants[1] ? `, with ${participants[1].name} (accepted)` : ''}`);
print('CLEAN UP later with:');
print(`  db.studysessions.deleteOne({ _id: ObjectId("${result.insertedId}") })`);
print('Note: "Rebook in one click" re-checks everything, so it is refused if the suggested time or room is no longer free.');

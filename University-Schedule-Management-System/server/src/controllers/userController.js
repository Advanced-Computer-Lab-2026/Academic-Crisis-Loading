import Joi from 'joi';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { isAdvisingStudent, probationStandingForGpa } from '../utils/probationEligibility.js';
import { Term } from '../models/Term.js';
import { userFilter } from '../utils/resolveRef.js';
import { sendAdvisorAddedEmail, sendAdvisorRemovedEmail } from '../services/emailService.js';
import { registeredCoursesForStudent } from '../services/registeredCoursesService.js';

const ROLES = [
  'normal-student',
  'normal_student',
  'advising-student',
  'advising_student',
  'advisor',
  'coordinator',
  'administrator'
];

const ADVISING_STUDENT_ROLES = ['advising-student', 'advising_student'];
const HISTORY_READER_ROLES = ['advisor', 'coordinator'];

const courseSchema = Joi.object({
  code: Joi.string().trim().max(20),
  courseCode: Joi.string().trim().max(20),
  name: Joi.string().trim().max(120),
  title: Joi.string().trim().max(120),
  creditHours: Joi.number().min(0),
  grade: Joi.string().trim().max(10),
  prerequisites: Joi.array().items(Joi.string().trim().max(20)).default([]),
  offeringSeason: Joi.string().trim().max(40)
}).or('code', 'courseCode', 'name', 'title');

const academicHistorySchema = Joi.object({
  major: Joi.string().trim().max(120),
  gpa: Joi.number().min(0).max(4),
  completedHours: Joi.number().integer().min(0),
  currentSemester: Joi.string().trim().max(80),
  completedCourses: Joi.array().items(courseSchema),
  currentCourses: Joi.array().items(courseSchema),
  remainingCourses: Joi.array().items(courseSchema)
});

const prioritySchema = Joi.number().integer().min(1).max(100);
const timeSchema = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/);

const dayPreferenceSchema = Joi.object({
  day: Joi.string().trim().min(2).max(20).required(),
  priority: prioritySchema
});

const timeRangePreferenceSchema = Joi.object({
  day: Joi.string().trim().min(2).max(20),
  start: timeSchema.required(),
  end: timeSchema.required(),
  priority: prioritySchema
});

const groupPreferenceSchema = Joi.object({
  group: Joi.string().trim().min(1).max(40).required(),
  courseCode: Joi.string().trim().max(20),
  priority: prioritySchema
});

const rankedPreferenceSchema = Joi.object({
  type: Joi.string()
    .valid(
      'preferred-day',
      'avoided-day',
      'preferred-time-range',
      'avoided-time-range',
      'preferred-group',
      'desired-day-off',
      'note'
    )
    .required(),
  value: Joi.string().trim().min(1).max(160).required(),
  priority: prioritySchema.required()
});

const schedulingPreferencesSchema = Joi.object({
  preferredDays: Joi.array().items(dayPreferenceSchema).default([]),
  avoidedDays: Joi.array().items(dayPreferenceSchema).default([]),
  preferredTimeRanges: Joi.array().items(timeRangePreferenceSchema).default([]),
  avoidedTimeRanges: Joi.array().items(timeRangePreferenceSchema).default([]),
  preferredGroups: Joi.array().items(groupPreferenceSchema).default([]),
  desiredDaysOff: Joi.array().items(dayPreferenceSchema).default([]),
  rankedPreferences: Joi.array().items(rankedPreferenceSchema).default([]),
  note: Joi.string().trim().max(1000).allow('', null)
});

const createSchema = Joi.object({
  fullName: Joi.string().min(2).max(60).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid('student', 'advisor', 'admin')});

const updateSchema = Joi.object({
  fullName: Joi.string().min(2).max(60),
  email: Joi.string().email(),
  role: Joi.string().valid('student', 'advisor', 'admin'),
    studentId: Joi.string().pattern(/^\d{2}-\d{5}$/),
  role: Joi.string().valid(...ROLES),
  assignedAdvisor: Joi.string().hex().length(24),
  major: Joi.string().trim().max(120),
  gpa: Joi.number().min(0).max(4),
  completedHours: Joi.number().integer().min(0),
  currentSemester: Joi.string().trim().max(80),
  completedCourses: Joi.array().items(courseSchema),
  currentCourses: Joi.array().items(courseSchema),
  remainingCourses: Joi.array().items(courseSchema),
  academicHistory: academicHistorySchema
});



function userLookup(idOrStudentId) {
  if (mongoose.Types.ObjectId.isValid(idOrStudentId)) {
    return { _id: idOrStudentId };
  }
  return { studentId: idOrStudentId };
}

function publicUser(u) {
  const assignedAdvisor =
    u.assignedAdvisor && u.assignedAdvisor.email
      ? publicAdvisor(u.assignedAdvisor)
      : u.assignedAdvisor
      ? u.assignedAdvisor.toString()
      : null;

  const user = {
    id: u._id.toString(),
    name: u.name || u.fullName,
    fullName: u.fullName || u.name,
    email: u.email,
    studentId: u.studentId,
    role: u.role,
    isActive: u.isActive,
    assignedAdvisor,
    createdAt: u.createdAt
  };

  if (normalizeRole(u.role) === 'advisor') {
    user.isAdvisingAdvisor = advisorIsActiveInSystem(u);
  }

  return user;
}

function publicAdvisor(u, includeAdvisingStatus = false) {
  const advisor = {
    id: u._id.toString(),
    name: u.name || u.fullName,
    email: u.email
  };

  if (includeAdvisingStatus) {
    advisor.isAdvisingAdvisor = advisorIsActiveInSystem(u);
  }

  return advisor;
}

function normalizeRole(role) {
  return role ? role.replace(/_/g, '-') : '';
}

function advisorIsActiveInSystem(user) {
  return normalizeRole(user?.role) === 'advisor' && !user.removedFromAdvisingSystemAt;
}

function requesterLookup(req) {
  const authenticatedId = req.user?.id || req.user?._id;
  if (authenticatedId) return userLookup(authenticatedId);

  const id =
    req.get('x-user-id') ||
    req.get('x-requester-id') ||
    req.get('x-actor-id') ||
    req.query.viewerId ||
    req.query.requesterId;
  if (id) return userLookup(id);

  const studentId = req.get('x-student-id') || req.get('x-requester-student-id');
  if (studentId) return { studentId };

  const email = req.get('x-user-email') || req.get('x-requester-email') || req.query.viewerEmail;
  if (email) return { email: email.trim().toLowerCase() };

  return null;
}

function minutesFromTime(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function invalidTimeRange(preferences) {
  const ranges = [
    ...(preferences.preferredTimeRanges || []),
    ...(preferences.avoidedTimeRanges || [])
  ];

  return ranges.find((range) => minutesFromTime(range.start) >= minutesFromTime(range.end));
}

// The advising deadline of the term that is in progress right now.
// Picked by date range, NOT "nearest future deadline", otherwise a later term's
// deadline would reopen the window after the current one passes.
async function advisingPreferencesDeadline({ allowClosed = false } = {}) {
  const now = new Date();
  const term = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
    .sort({ termStart: -1 })
    .select('advisingDeadline')
    .lean();
  if (!term) return { error: { status: 403, message: 'No term is currently in progress' } };
  if (!term.advisingDeadline) {
    return { error: { status: 503, message: 'No advising deadline is configured for this term. Contact your coordinator.' } };
  }
  const canEdit = now < new Date(term.advisingDeadline);
  if (!canEdit && !allowClosed) {
    return {
      error: { status: 403, message: 'The advising deadline has passed', deadline: term.advisingDeadline }
    };
  }
  return { deadline: term.advisingDeadline, canEdit };
}

function schedulingPreferencePolicyNotice() {
  return (
    'Scheduling preferences are not guaranteed and cannot override mandatory courses, prerequisites, ' +
    'published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.'
  );
}

function publicSchedulingPreferences(student) {
  const preferences = student.schedulingPreferences || {};
  const rankedPreferences = Array.isArray(preferences.rankedPreferences)
    ? [...preferences.rankedPreferences].sort((a, b) => a.priority - b.priority)
    : [];

  const hasLegacySubmission = Boolean(preferences.submittedAt || preferences.updatedAt || preferences.note ||
    ['preferredDays', 'avoidedDays', 'preferredTimeRanges', 'avoidedTimeRanges', 'preferredGroups', 'desiredDaysOff'].some(key => preferences[key]?.length));
  const submissions = preferences.submissions?.length
    ? preferences.submissions.map((submission, index) => ({
      id: submission._id?.toString() || `submission-${index + 1}`,
      preferredDays: submission.preferredDays || [],
      avoidedDays: submission.avoidedDays || [],
      preferredTimeRanges: submission.preferredTimeRanges || [],
      avoidedTimeRanges: submission.avoidedTimeRanges || [],
      preferredGroups: submission.preferredGroups || [],
      desiredDaysOff: submission.desiredDaysOff || [],
      rankedPreferences: submission.rankedPreferences || [],
      note: submission.note || '',
      submittedAt: submission.submittedAt || null,
      updatedAt: submission.updatedAt || null
    }))
    : hasLegacySubmission ? [{
      id: 'legacy',
      preferredDays: preferences.preferredDays || [],
      avoidedDays: preferences.avoidedDays || [],
      preferredTimeRanges: preferences.preferredTimeRanges || [],
      avoidedTimeRanges: preferences.avoidedTimeRanges || [],
      preferredGroups: preferences.preferredGroups || [],
      desiredDaysOff: preferences.desiredDaysOff || [],
      rankedPreferences,
      note: preferences.note || '',
      submittedAt: preferences.submittedAt || null,
      updatedAt: preferences.updatedAt || null
    }] : [];

  return {
    student: {
      id: student._id.toString(),
      name: student.name || student.fullName,
      fullName: student.fullName || student.name,
      email: student.email,
      studentId: student.studentId
    },
    preferredDays: preferences.preferredDays || [],
    avoidedDays: preferences.avoidedDays || [],
    preferredTimeRanges: preferences.preferredTimeRanges || [],
    avoidedTimeRanges: preferences.avoidedTimeRanges || [],
    preferredGroups: preferences.preferredGroups || [],
    desiredDaysOff: preferences.desiredDaysOff || [],
    rankedPreferences,
    note: preferences.note || '',
    submittedAt: preferences.submittedAt || null,
    updatedAt: preferences.updatedAt || null,
    submissions,
    policyNotice: schedulingPreferencePolicyNotice()
  };
}

async function advisingStudentFromRequest(req) {
  const requesterCriteria = requesterLookup(req);
  if (!requesterCriteria) {
    return { status: 401, message: 'Requester identity is required' };
  }

  const student = await User.findOne(requesterCriteria);
  if (!student) return { status: 401, message: 'Requester not found' };
  if (!ADVISING_STUDENT_ROLES.includes(student.role)) {
    return { status: 403, message: 'Only advising students can manage scheduling preferences' };
  }

  return { student };
}

function courseView(course = {}, includeGrade = false) {
  const view = {
    code: course.code || course.courseCode || null,
    name: course.name || course.title || null,
    creditHours: course.creditHours ?? 0
  };

  if (includeGrade) view.grade = course.grade || null;
  if (!includeGrade) {
    view.prerequisites = course.prerequisites || [];
    view.offeringSeason = course.offeringSeason || null;
  }

  return view;
}

function coursesFrom(user, field) {
  if (
    user.academicHistory &&
    Array.isArray(user.academicHistory[field]) &&
    user.academicHistory[field].length > 0
  ) {
    return user.academicHistory[field];
  }
  return Array.isArray(user[field]) ? user[field] : [];
}

function academicField(user, field) {
  return user.academicHistory && user.academicHistory[field] !== undefined
    ? user.academicHistory[field]
    : user[field];
}

function completedHoursFor(user, completedCourses) {
  const stored = academicField(user, 'completedHours');
  if (stored !== undefined && stored !== null) return stored;

  return completedCourses.reduce((sum, course) => sum + (Number(course.creditHours) || 0), 0);
}

function publicAcademicHistory(student, currentCourses) {
  const completedCourses = coursesFrom(student, 'completedCourses');
  const remainingCourses = coursesFrom(student, 'remainingCourses');

  return {
    student: {
      id: student._id.toString(),
      name: student.name || student.fullName,
      fullName: student.fullName || student.name,
      email: student.email,
      studentId: student.studentId,
      role: student.role
    },
    advisor:
      student.assignedAdvisor && student.assignedAdvisor.email
        ? publicAdvisor(student.assignedAdvisor)
        : null,
    major: academicField(student, 'major') || null,
    gpa: academicField(student, 'gpa') ?? null,
    completedHours: completedHoursFor(student, completedCourses),
    currentSemester: academicField(student, 'currentSemester') || null,
    completedCourses: completedCourses.map((course) => courseView(course, true)),
    currentCourses: currentCourses.map((course) => courseView(course)),
    remainingCourses: remainingCourses.map((course) => courseView(course))
  };
}

function isSameUser(a, b) {
  return a && b && a._id.toString() === b._id.toString();
}

async function academicHistoryForRequest(req) {
  const requesterCriteria = requesterLookup(req);
  if (!requesterCriteria) {
    return { status: 401, message: 'Requester identity is required' };
  }

  const [requester, student] = await Promise.all([
    User.findOne(requesterCriteria),
    User.findOne(userLookup(req.params.id)).populate(
      'assignedAdvisor',
      'name fullName email role removedFromAdvisingSystemAt'
    )
  ]);

  if (!requester) return { status: 401, message: 'Requester not found' };
  if (!student) return { status: 404, message: 'User not found' };
  if (!ADVISING_STUDENT_ROLES.includes(student.role)) {
    return { status: 400, message: 'User is not an advising student' };
  }

  const requesterRole = normalizeRole(requester.role);
  const requesterIsOwnAdvisingStudent =
    ADVISING_STUDENT_ROLES.includes(requester.role) && isSameUser(requester, student);
  const requesterCanViewAny = HISTORY_READER_ROLES.includes(requesterRole);

  if (!requesterIsOwnAdvisingStudent && !requesterCanViewAny) {
    return { status: 403, message: 'Not authorized to view this academic history' };
  }

  // Current enrollments are live registrations, not the copied history arrays.
  // An empty registration list must stay empty even if an older snapshot has courses.
  const currentCourses = await registeredCoursesForStudent(student._id, student.studentType || 'advising');
  return { academicHistory: publicAcademicHistory(student, currentCourses) };
}

function pdfText(value) {
  const text = String(value ?? 'N/A');
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i += 1) {
    hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return `<${hex}>`;
}

function wrapText(value, maxChars) {
  const words = String(value ?? 'N/A').split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!word) continue;

    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }

    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }

  if (current) lines.push(current);
  return lines.length ? lines : ['N/A'];
}

function courseSummary(course, includeGrade = false) {
  const pieces = [
    course.code || 'No code',
    course.name || 'Untitled course',
    `${course.creditHours ?? 0} credit hours`
  ];

  if (includeGrade) {
    pieces.push(`Grade: ${course.grade || 'N/A'}`);
  } else {
    pieces.push(`Prerequisites: ${(course.prerequisites || []).join(', ') || 'None'}`);
    pieces.push(`Offering: ${course.offeringSeason || 'N/A'}`);
  }

  return pieces.join(' | ');
}

function buildTranscriptPdf(history) {
  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 50;
  const bottom = 48;
  const pages = [];
  let commands = [];
  let y = pageHeight - margin;

  function newPage() {
    if (commands.length) pages.push(commands.join('\n'));
    commands = [];
    y = pageHeight - margin;
  }

  function addLine(text, { size = 10, bold = false, indent = 0, gap = 14 } = {}) {
    const maxChars = Math.max(24, Math.floor((pageWidth - margin * 2 - indent) / (size * 0.55)));
    const lines = wrapText(text, maxChars);

    for (const line of lines) {
      if (y < bottom) newPage();
      commands.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${margin + indent} ${y} Td ${pdfText(line)} Tj ET`);
      y -= gap;
    }
  }

  function addBlank(height = 8) {
    y -= height;
    if (y < bottom) newPage();
  }

  function addSection(title, courses, includeGrade = false) {
    addBlank(8);
    addLine(title, { size: 13, bold: true, gap: 18 });

    if (!courses.length) {
      addLine('No courses to display.', { indent: 14 });
      return;
    }

    courses.forEach((course, index) => {
      addLine(`${index + 1}. ${courseSummary(course, includeGrade)}`, { indent: 14 });
    });
  }

  addLine('Academic Transcript', { size: 18, bold: true, gap: 24 });
  addLine(`Student: ${history.student.fullName || history.student.name}`, { bold: true });
  addLine(`Student ID: ${history.student.studentId || 'N/A'}`);
  addLine(`Email: ${history.student.email || 'N/A'}`);
  addLine(`Advisor: ${history.advisor ? history.advisor.name : 'N/A'}`);
  addBlank();
  addLine(`Major: ${history.major || 'N/A'}`);
  addLine(`GPA: ${history.gpa ?? 'N/A'}`);
  addLine(`Completed Hours: ${history.completedHours ?? 0}`);
  addLine(`Current Semester: ${history.currentSemester || 'N/A'}`);

  addSection('Completed Courses', history.completedCourses, true);
  addSection('Current Courses', history.currentCourses);
  addSection('Remaining Courses', history.remainingCourses);

  if (commands.length) pages.push(commands.join('\n'));

  const objects = [];
  const addObject = (content) => {
    objects.push(content);
    return objects.length;
  };

  const catalogId = addObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pagesId = addObject('');
  const fontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = [];

  pages.forEach((content) => {
    const contentId = addObject(`<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}\nendstream`);
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldFontId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];

  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(pdf, 'utf8');
}

function transcriptFilename(history) {
  const identifier = history.student.studentId || history.student.id || 'student';
  return `transcript-${String(identifier).replace(/[^a-zA-Z0-9-]/g, '-')}.pdf`;
}

// GET /api/users
export async function getAllUsers(req, res, next) {
  try {
    const users = await User.find().sort({ createdAt: -1 }).lean();
    res.json({ users: users.map(publicUser) });
  } catch (err) { next(err); }
}

// GET /api/users/:id
export async function getUser(req, res, next) {
  try {
    const filter = userFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Invalid user id' });

    const user = await User.findOne(filter).populate(
      'assignedAdvisor',
      'name fullName email role removedFromAdvisingSystemAt'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

// POST /api/users
export async function createUser(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body);
    if (error) return res.status(400).json({ message: error.message });

    const existing = await User.findOne({ email: value.email });
    if (existing) return res.status(409).json({ message: 'Email already used' });

    if (value.assignedAdvisor) {
      const advisor = await User.findById(value.assignedAdvisor);
      if (!advisor || advisor.role !== 'advisor') {
        return res.status(400).json({ message: 'Assigned advisor must be an existing advisor' });
      }
    }

    const password = await bcrypt.hash(value.password, 10);
    const user = await User.create({ fullName: value.fullName, email: value.email, password,role: value.role,
      studentId: value.studentId,
      major: value.major });
    res.status(201).json({ user: publicUser(user) });
  } catch (err) { next(err); }
}

// PATCH /api/users/:id
export async function updateUser(req, res, next) {
  try {
    const { value, error } = updateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    if (value.gpa !== undefined && value.academicHistory?.gpa !== undefined
      && value.gpa !== value.academicHistory.gpa) {
      return res.status(400).json({ message: 'GPA values must agree' });
    }
    const filter = userFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Invalid user id' });
    const oldDoc = await User.findOne(filter);
    if (!oldDoc) return res.status(404).json({ message: 'User not found' });

    /*const doc = await User.findByIdAndUpdate(req.params.id, { $set: value }, { new: true, runValidators: true });*/

    // Role change notification logic
    if (value.role && oldDoc.role !== value.role) {
      if (value.role === 'advisor') {
        sendAdvisorAddedEmail(oldDoc.email, oldDoc.name).catch(err => console.error('Email Error:', err));
      } else if (oldDoc.role === 'advisor') {
        sendAdvisorRemovedEmail(oldDoc.email, oldDoc.name).catch(err => console.error('Email Error:', err));
      }
    }

    if (value.assignedAdvisor) {
      const advisor = await User.findById(value.assignedAdvisor);
      if (!advisor || advisor.role !== 'advisor') {
        return res.status(400).json({ message: 'Assigned advisor must be an existing advisor' });
      }
    }

    // Both accepted GPA representations update the same value and standing.
    const gpa = value.gpa ?? value.academicHistory?.gpa;
    const changes = { ...value };
    if (value.academicHistory) {
      delete changes.academicHistory;
      for (const [field, entry] of Object.entries(value.academicHistory)) {
        changes['academicHistory.' + field] = entry;
      }
    }
    if (gpa !== undefined) {
      changes.gpa = gpa;
      changes['academicHistory.gpa'] = gpa;
      if (isAdvisingStudent({ role: value.role ?? oldDoc.role })) {
        changes.academicStanding = probationStandingForGpa(gpa);
      }
    }
    const doc = await User.findByIdAndUpdate(oldDoc._id, { $set: changes }, { new: true, runValidators: true })
      .populate('assignedAdvisor', 'name fullName email role removedFromAdvisingSystemAt');
    if (!doc) return res.status(404).json({ message: 'User not found' });
    // Warning delivery is triggered by successful login, not by a GPA edit.
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/advisor
export async function getAssignedAdvisor(req, res, next) {
  try {
    const user = await User.findOne(userLookup(req.params.id)).populate(
      'assignedAdvisor',
      'name email role removedFromAdvisingSystemAt'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (!ADVISING_STUDENT_ROLES.includes(user.role)) {
      return res.status(400).json({ message: 'User is not an advising student' });
    }
    if (!user.assignedAdvisor) {
      return res.status(404).json({ message: 'Assigned advisor not found' });
    }

    res.json({ advisor: publicAdvisor(user.assignedAdvisor) });
  } catch (err) { next(err); }
}

// GET /api/users/:id/academic-history
export async function getAcademicHistory(req, res, next) {
  try {
    const result = await academicHistoryForRequest(req);
    if (result.status) return res.status(result.status).json({ message: result.message });

    res.json({ academicHistory: result.academicHistory });
  } catch (err) { next(err); }
}

// GET /api/users/:id/academic-history/pdf
export async function downloadAcademicHistoryPdf(req, res, next) {
  try {
    const result = await academicHistoryForRequest(req);
    if (result.status) return res.status(result.status).json({ message: result.message });

    const pdf = buildTranscriptPdf(result.academicHistory);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${transcriptFilename(result.academicHistory)}"`,
      'Content-Length': pdf.length
    });
    res.send(pdf);
  } catch (err) { next(err); }
}

// GET /api/users/me/scheduling-preferences
export async function getMySchedulingPreferences(req, res, next) {
  try {
    const result = await advisingStudentFromRequest(req);
    if (result.status) return res.status(result.status).json({ message: result.message });

    const { deadline, canEdit, error } = await advisingPreferencesDeadline({ allowClosed: true });
    if (error) return res.status(error.status).json({ message: error.message, deadline: error.deadline });

    res.json({
      schedulingPreferences: publicSchedulingPreferences(result.student),
      deadline,
      canEdit
    });
  } catch (err) { next(err); }
}

// PUT /api/users/me/scheduling-preferences
export async function upsertMySchedulingPreferences(req, res, next) {
  try {
    const studentResult = await advisingStudentFromRequest(req);
    if (studentResult.status) {
      return res.status(studentResult.status).json({ message: studentResult.message });
    }

    const { deadline, error: deadlineError } = await advisingPreferencesDeadline();
    if (deadlineError) {
      return res
        .status(deadlineError.status)
        .json({ message: deadlineError.message, deadline: deadlineError.deadline });
    }

    const { value, error } = schedulingPreferencesSchema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true
    });
    if (error) return res.status(400).json({ message: error.message });

    const hasPreference = [
      'preferredDays', 'avoidedDays', 'preferredTimeRanges', 'avoidedTimeRanges',
      'preferredGroups', 'desiredDaysOff'
    ].some(key => value[key]?.length > 0);
    if (!hasPreference) {
      return res.status(400).json({ message: 'Add at least one scheduling preference before saving.' });
    }

    const badRange = invalidTimeRange(value);
    if (badRange) {
      return res.status(400).json({
        message: `Time range start must be before end for ${badRange.start}-${badRange.end}`
      });
    }

    const now = new Date();
    const student = studentResult.student;
    const existing = student.schedulingPreferences || {};
    const submissions = existing.submissions || [];
    const hasLegacy = Boolean(existing.submittedAt || existing.updatedAt || existing.note ||
      ['preferredDays', 'avoidedDays', 'preferredTimeRanges', 'avoidedTimeRanges', 'preferredGroups', 'desiredDaysOff'].some(key => existing[key]?.length));
    if (!submissions.length && hasLegacy) {
      submissions.push({
        preferredDays: existing.preferredDays || [],
        avoidedDays: existing.avoidedDays || [],
        preferredTimeRanges: existing.preferredTimeRanges || [],
        avoidedTimeRanges: existing.avoidedTimeRanges || [],
        preferredGroups: existing.preferredGroups || [],
        desiredDaysOff: existing.desiredDaysOff || [],
        rankedPreferences: existing.rankedPreferences || [],
        note: existing.note || '',
        submittedAt: existing.submittedAt || now,
        updatedAt: existing.updatedAt || existing.submittedAt || now
      });
    }

    const action = req.body?.submissionAction === 'update' ? 'update' : 'add';
    const submissionId = String(req.body?.submissionId || '');
    let record;
    if (action === 'update') {
      record = submissionId === 'legacy' ? submissions[0] : submissions.id(submissionId);
      if (!record) return res.status(404).json({ message: 'Scheduling preference submission not found' });
      Object.assign(record, value, { note: value.note || '', updatedAt: now });
    } else {
      // A student has one scheduling preference: create it once, then keep updating it.
      if (submissions.length) {
        return res.status(409).json({ message: 'You already have a scheduling preference. Update it instead of adding a new one.' });
      }
      record = { ...value, note: value.note || '', submittedAt: now, updatedAt: now };
      submissions.push(record);
      record = submissions[submissions.length - 1];
    }

    student.schedulingPreferences = {
      ...value,
      note: value.note || '',
      submittedAt: record.submittedAt || now,
      updatedAt: now,
      submissions
    };
    await student.save();

    res.json({
      schedulingPreferences: publicSchedulingPreferences(student),
      deadline,
      canEdit: true,
      message: action === 'update' ? 'Scheduling preferences updated' : 'Scheduling preferences added'
    });
  } catch (err) { next(err); }
}

// DELETE /api/users/:id
export async function deleteUser(req, res, next) {
  try {
    const filter = userFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Invalid user id' });
    const doc = await User.findOneAndDelete(filter);
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ ok: true });
  } catch (err) { next(err); }
}

// PATCH /api/users/:id/active   body: { "isActive": false }
// Deactivating only flips the flag; the user's academic, scheduling and audit history is kept.
// Your login handler must reject users where isActive === false.
export async function setUserActive(req, res, next) {
  try {
    const { value, error } = Joi.object({ isActive: Joi.boolean().required() }).validate(req.body);
    if (error) return res.status(400).json({ message: error.message });

    const filter = userFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Invalid user id' });
    const doc = await User.findOneAndUpdate(filter, { $set: { isActive: value.isActive } }, { new: true });
    if (!doc) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(doc) });
  } catch (err) { next(err); }
}

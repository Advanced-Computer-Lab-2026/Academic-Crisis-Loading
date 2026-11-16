import mongoose from 'mongoose';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import { StudentCourse } from '../models/StudentCourse.js';
import { Course } from '../models/Course.js';
import { User } from '../models/User.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import { phaseOf } from '../services/scheduleStatus.js';
import { releaseEntrySeats, removeRegistration } from '../services/advisingScheduleService.js';

export const STATUSES = ['pending', 'approved', 'rejected'];
const MAX_NOTE_LENGTH = 1000;

const HEX24 = /^[a-f\d]{24}$/i;
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (text) => new RegExp(escapeRegex(String(text).trim()), 'i');

// "csen401", "CSEN 401" and "csen  401" all find "CSEN 401".
function courseCodePattern(text) {
  const t = String(text).trim();
  const m = t.match(/^([a-z]+)\s*(\d+[a-z]?)$/i);
  return m ? new RegExp(`^${escapeRegex(m[1])}\\s*${escapeRegex(m[2])}$`, 'i') : contains(t);
}

// "2026-10-31" is a whole day (UTC); as the END of a range it includes that entire day.
function parseDate(value, name, isEnd) {
  const text = String(value).trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const date = new Date(dateOnly ? `${text}T00:00:00.000Z` : text);
  if (Number.isNaN(date.getTime())) return { error: `${name} must be a date like 2026-10-31` };
  if (dateOnly && isEnd) {
    date.setUTCDate(date.getUTCDate() + 1);
    return { date, exclusive: true };
  }
  return { date, exclusive: false };
}

// Req 65 + 66 + 67: search (q) and filters by status, advisor and submission date. All combine with AND.
export function buildFilter(query = {}) {
  const match = {};
  if (query.student) {
    if (typeof query.student !== 'string' || !HEX24.test(query.student)) return { error: 'Invalid student id' };
    match.student = query.student;
  }
  let advisorText = '';

  const status = String(query.status ?? '').trim().toLowerCase();
  if (status) {
    if (!STATUSES.includes(status)) return { error: `status must be one of ${STATUSES.join(', ')}` };
    match.status = status;
  }

  const advisor = String(query.advisor ?? '').trim();
  if (advisor) {
    if (HEX24.test(advisor)) match.advisor = advisor;
    else advisorText = advisor;
  }

  const range = {};
  let from = null;
  let to = null;
  if (String(query.submittedFrom ?? '').trim()) {
    from = parseDate(query.submittedFrom, 'submittedFrom', false);
    if (from.error) return { error: from.error };
    range.$gte = from.date;
  }
  if (String(query.submittedTo ?? '').trim()) {
    to = parseDate(query.submittedTo, 'submittedTo', true);
    if (to.error) return { error: to.error };
    range[to.exclusive ? '$lt' : '$lte'] = to.date;
  }
  if (from && to && (to.exclusive ? from.date >= to.date : from.date > to.date)) {
    return { error: 'submittedFrom must be on or before submittedTo' };
  }
  if (Object.keys(range).length) match.submittedAt = range;

  return { match, advisorText, searchText: String(query.q ?? '').trim() };
}

// Req 66: one box that matches a student ID, a course code, an advisor's name, or a GUC email.
async function buildMatch({ match, advisorText, searchText }) {
  const full = { ...match };
  const and = [];

  if (advisorText) {
    const rx = contains(advisorText);
    const advisors = await User.find({ $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean();
    and.push({ advisor: { $in: advisors.map((u) => u._id) } });
  }
  if (searchText) {
    const rx = contains(searchText);
    const [students, advisors] = await Promise.all([
      User.find({ $or: [{ studentId: rx }, { email: rx }] }).select('_id').lean(),
      User.find({ $or: [{ name: rx }, { fullName: rx }, { email: rx }] }).select('_id').lean()
    ]);
    and.push({
      $or: [
        { student: { $in: students.map((u) => u._id) } },
        { advisor: { $in: advisors.map((u) => u._id) } },
        { 'course.code': new RegExp(escapeRegex(searchText.replace(/\s+/g, '')).split('').join('\\s*'), 'i') }
      ]
    });
  }
  if (and.length) full.$and = and;
  return full;
}

async function loadUsers(idList) {
  const unique = [...new Map(idList.filter(Boolean).map((id) => [String(id), id])).values()];
  const map = new Map();
  if (!unique.length) return map;
  const rows = await User.find({ _id: { $in: unique } })
    .select('name fullName email studentId major completedHours gpa academicStanding')
    .lean();
  rows.forEach((u) => map.set(String(u._id), u));
  return map;
}

const person = (user, id) => ({
  id: user?._id ? String(user._id) : id ? String(id) : null,
  name: user?.fullName || user?.name || null,
  email: user?.email ?? null
});

export function shapeRequest(doc, users) {
  const student = users.get(String(doc.student));
  return {
    id: String(doc._id),
    status: doc.status ?? 'pending',
    submittedAt: doc.submittedAt ?? null,
    reasonType: doc.reasonType ?? null,
    student: { ...person(student, doc.student), studentId: student?.studentId ?? null },
    advisor: person(users.get(String(doc.advisor)), doc.advisor),
    course: {
      code: doc.course?.code ?? null,
      name: doc.course?.name ?? null,
      creditHours: doc.course?.creditHours ?? null,
      status: doc.courseStatus ?? null // failed | unattended
    }
  };
}

// Req 68: everything the Coordinator needs to open one request.
export function shapeDetails(doc, users) {
  const base = shapeRequest(doc, users);
  const s = users.get(String(doc.student)) || {};
  const decider = users.get(String(doc.decidedBy));
  return {
    ...base,
    reason: doc.reason ?? null,
    student: {
      ...base.student,
      major: s.major ?? null,
      completedHours: s.completedHours ?? null,
      gpa: s.gpa ?? null,
      academicStanding: s.academicStanding ?? null
    },
    decision:
      doc.decidedAt || doc.decisionNote || doc.decidedBy
        ? { decidedAt: doc.decidedAt ?? null, decidedBy: person(decider, doc.decidedBy), note: doc.decisionNote ?? null }
        : null,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null
  };
}

// The advisors who have at least one request, for the advisor dropdown.
async function advisorOptions() {
  const ids = await MandatoryCourseRemovalRequest.distinct('advisor');
  const users = await loadUsers(ids);
  return [...users.values()]
    .map((u) => ({ id: String(u._id), name: u.fullName || u.name || u.email, email: u.email ?? null }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

async function detailsFor(id) {
  const doc = await MandatoryCourseRemovalRequest.findById(id).lean();
  if (!doc) return null;
  const users = await loadUsers([doc.student, doc.advisor, doc.decidedBy]);
  return shapeDetails(doc, users);
}

// GET /api/coordinator/mandatory-course-removal-requests?q=&status=&advisor=&submittedFrom=&submittedTo=
export async function listRemovalRequests(req, res, next) {
  try {
    const filter = buildFilter(req.query);
    if (filter.error) return res.status(400).json({ message: filter.error });

    const docs = await MandatoryCourseRemovalRequest.find(await buildMatch(filter)).sort({ submittedAt: -1, _id: -1 }).lean();
    const users = await loadUsers(docs.flatMap((d) => [d.student, d.advisor]));
    const body = { total: docs.length, requests: docs.map((d) => shapeRequest(d, users)), advisors: await advisorOptions() };
    if (!docs.length) body.message = 'No mandatory-course removal requests match your search and filters.';
    res.json(body);
  } catch (err) {
    next(err);
  }
}

// GET /api/coordinator/mandatory-course-removal-requests/:id
export async function getRemovalRequest(req, res, next) {
  try {
    if (!HEX24.test(req.params.id)) return res.status(400).json({ message: 'Invalid request id' });
    const body = await detailsFor(req.params.id);
    if (!body) return res.status(404).json({ message: 'Removal request not found' });
    res.json(body);
  } catch (err) {
    next(err);
  }
}

// ---- Req 69: approve or reject ---------------------------------------------------------------
// Approval removes the course from the mandatory list and from any UNPROCESSED draft schedule.
//  * Mandatory list: the student's failed/unattended StudentCourse records get hasApprovedRemoval = true.
//  * Draft schedules: the course is taken out of every draft of this student that is not processed.
//    This goes through the schedule service so the seats the course held are given back and its
//    registration is removed, which a raw $pull on the collection would not do.
//    A processed schedule is final and never changed (phaseOf copes with any processed label).
// Rejection leaves the course mandatory and changes nothing else.
async function applyApproval(doc, coordinatorId) {
  const code = String(doc.course?.code ?? '').trim();
  if (!code) return { drafts: 0, flagged: 0 };
  const pattern = courseCodePattern(code);

  // 1. Take the course off the mandatory list.
  const courses = await Course.find({ code: pattern }).select('_id').lean();
  const flagged = await StudentCourse.updateMany(
    { student: doc.student, course: { $in: courses.map((c) => c._id) }, status: { $in: ['failed', 'unattended'] } },
    { $set: { hasApprovedRemoval: true } }
  );

  // 2. Remove it from every UNPROCESSED draft schedule of the student.
  let drafts = 0;
  const candidates = await ScheduleDraft.find({ student: doc.student, 'entries.courseCode': pattern });
  for (const draft of candidates) {
    if (phaseOf(draft.status) === 'processed') continue;
    const removed = draft.entries.filter((e) => pattern.test(e.courseCode));
    if (!removed.length) continue;
    draft.entries = draft.entries.filter((e) => !pattern.test(e.courseCode));
    draft.history.push({
      action: `Mandatory Course Removed (${code})`,
      version: draft.version,
      by: coordinatorId,
      byRole: 'coordinator'
    });
    await draft.save();
    for (const entry of removed) {
      await releaseEntrySeats(entry); // give the seats back
      // The registration is shared by every term's draft: keep it while another draft still has the course.
      const stillUsed = await ScheduleDraft.exists({ student: doc.student, 'entries.course': entry.course });
      if (!stillUsed) await removeRegistration(doc.student, entry.course);
    }
    drafts += 1;
  }
  return { drafts, flagged: flagged.modifiedCount ?? 0 };
}

// PATCH /api/coordinator/mandatory-course-removal-requests/:id/decision
// body { decision: 'approved' | 'rejected', note }   (a note is required only to reject)
export async function decideRemovalRequest(req, res, next) {
  try {
    const id = req.params.id;
    if (!HEX24.test(id)) return res.status(400).json({ message: 'Invalid request id' });

    const decision = String(req.body?.decision ?? '').trim().toLowerCase();
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ message: 'decision must be approved or rejected' });

    const rawNote = req.body?.note;
    if (rawNote !== undefined && rawNote !== null && typeof rawNote !== 'string') return res.status(400).json({ message: 'note must be text' });
    const note = (rawNote ?? '').trim();
    if (note.length > MAX_NOTE_LENGTH) return res.status(400).json({ message: `note can be at most ${MAX_NOTE_LENGTH} characters` });
    if (decision === 'rejected' && !note) return res.status(400).json({ message: 'A response note is required when rejecting a request' });

    const coordinator = String(req.user?.id ?? req.user?._id ?? '');
    if (!HEX24.test(coordinator)) return res.status(401).json({ message: 'The Coordinator could not be identified' });

    const doc = await MandatoryCourseRemovalRequest.findById(id).lean();
    if (!doc) return res.status(404).json({ message: 'Removal request not found' });
    const current = doc.status ?? 'pending';
    if (current !== 'pending') return res.status(409).json({ message: `This request was already ${current}.` });

    // Only a request that is still pending can be decided, even if two coordinators click at once.
    const result = await MandatoryCourseRemovalRequest.updateOne(
      { _id: doc._id, status: { $in: ['pending', null] } },
      { $set: { status: decision, decidedBy: coordinator, decidedAt: new Date(), decisionNote: note || null } }
    );
    if (result.matchedCount === 0) return res.status(409).json({ message: 'This request was just decided by someone else.' });

    let applied = { drafts: 0, flagged: 0 };
    if (decision === 'approved') applied = await applyApproval(doc, coordinator);

    const body = await detailsFor(id);
    body.message =
      decision === 'approved'
        ? `Request approved. The course is removed from the mandatory list${
            applied.drafts
              ? ` and from ${applied.drafts} unprocessed draft schedule${applied.drafts === 1 ? '' : 's'}`
              : ' (no unprocessed draft schedule contained it)'
          }.`
        : 'Request rejected. The course stays mandatory.';
    res.json(body);
  } catch (err) {
    next(err);
  }
}
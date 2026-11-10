import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { Term } from '../models/Term.js';
import { findUserByRef } from '../utils/resolveRef.js';
import { SwapRequest } from '../models/SwapRequest.js';
import {
  SwapError,
  getNormalStudent,
  getSwapTerm,
  loadProcessedSchedule,
  listEligibleGroups,
  expireStaleRequests,
  runAtomically,
  swapEvents,
  sOpt
} from '../services/swapService.js';

const ObjectId = mongoose.Types.ObjectId;

const norm = (v) => (v === null || v === undefined ? null : Number(v));

// GET /api/schedule-swap/groups?userId=...
// Standard schedule groups (same term) whose course set exactly matches the student's registered courses.
export async function getEligibleSwapGroups(req, res, next) {
  try {
    if (!req.query.userId) {
      return res.status(400).json({ message: 'userId is required' });
    }

    const db = mongoose.connection.db;

    const user = await findUserByRef(req.query.userId, {}, { _id: 1, studentType: 1 });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const userId = user._id.toString();

    if (user.studentType === 'advising') {
      return res.status(403).json({
        message: 'Whole-schedule swap is only for normal students'
      });
    }

    const registrations = await Registration.find({
      student: new ObjectId(userId)
    });

    if (registrations.length === 0) {
      return res.json({
        groups: [],
        message: 'You have no registered courses'
      });
    }

    const courseIds = registrations.map((r) => r.course);

    // The term is the one in progress right now (server clock), never taken from the
    // offerings or the client. Its swapDeadline decides whether swapping is still open.
    const now = new Date();
    const termDoc = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
      .sort({ termStart: -1 })
      .lean();

    if (!termDoc) {
      return res.status(403).json({ message: 'No term is currently in progress' });
    }
    if (!termDoc.swapDeadline) {
      return res.status(503).json({ message: 'swapDeadline is not set for this term' });
    }
    if (new Date() >= new Date(termDoc.swapDeadline)) {
      return res.status(403).json({
        message: 'The swap deadline for this term has passed',
        deadline: termDoc.swapDeadline
      });
    }

    const academicYear = termDoc.academicYear;
    const term = termDoc.season;
    const yearText = String(academicYear);

    // Only published offerings in THIS term count.
    const publishedOfferings = await db
      .collection('courseofferings')
      .find({
        course: { $in: courseIds },
        academicYear: { $in: [yearText.replace('/', '-'), yearText.replace('-', '/')] },
        term,
        status: 'published'
      })
      .toArray();

    if (publishedOfferings.length === 0) {
      return res.json({
        groups: [],
        message: 'No published offering found for your registered courses in the current term'
      });
    }

    const key = (s) => String(s).replace(/\s+/g, '').toUpperCase();

    const courses = await db
      .collection('courses')
      .find({ _id: { $in: courseIds } }, { projection: { code: 1, name: 1 } })
      .toArray();

    const mineByCode = new Map(
      registrations.map((r) => {
        const c = courses.find((x) => String(x._id) === String(r.course));
        return [
          key(c?.code),
          { lecture: norm(r.lectureGroup), tutorial: norm(r.tutorialGroup), lab: norm(r.labGroup) }
        ];
      })
    );

    const candidates = await db
      .collection('standardscheduletemplates')
      .find({
        academicYear: { $in: [yearText.replace('/', '-'), yearText.replace('-', '/')] },
        term
      })
      .sort({ studyGroup: 1 })
      .toArray();

    const eligible = candidates
      .map((g) => {
        const byCode = new Map();
        for (const s of g.sessions || []) {
          const k = key(s.courseCode);
          if (!byCode.has(k)) byCode.set(k, []);
          byCode.get(k).push(s);
        }
        return { g, byCode };
      })
      .filter(({ byCode }) => {
        // Exact same set of subjects: nothing extra and nothing missing.
        if (byCode.size !== mineByCode.size || ![...byCode.keys()].every((k) => mineByCode.has(k))) {
          return false;
        }

        // Skip the group the student is already in.
        const sameAsMine = [...byCode].every(([k, ss]) => {
          const m = mineByCode.get(k);
          return ['lecture', 'tutorial', 'lab'].every((t) => {
            const s = ss.find((x) => x.activityType === t);
            return m[t] === (s ? norm(s.groupNumber) : null);
          });
        });

        return !sameAsMine;
      });

    if (eligible.length === 0) {
      return res.json({
        academicYear,
        term,
        groups: [],
        message: 'No eligible groups to swap to'
      });
    }

    const slotOf = (ss, t) => {
      const s = ss.find((x) => x.activityType === t);
      return s
        ? { groupNumber: s.groupNumber, day: s.day, startTime: s.startTime, endTime: s.endTime, room: s.room }
        : null;
    };

    res.json({
      academicYear,
      term,
      groups: eligible.map(({ g, byCode }) => ({
        groupNumber: g.studyGroup,
        major: g.major,
        semester: g.semester,
        courses: [...byCode.values()]
          .map((ss) => ({
            code: ss[0].courseCode,
            name: ss[0].courseName,
            lecture: slotOf(ss, 'lecture'),
            tutorial: slotOf(ss, 'tutorial'),
            lab: slotOf(ss, 'lab')
          }))
          .sort((a, b) => String(a.code).localeCompare(String(b.code)))
      }))
    });
  } catch (err) {
    next(err);
  }
}

/* ======================================================================================
   Whole-schedule swap requests
   ====================================================================================== */

const handle = (res, next, err) => {
  if (err instanceof SwapError) return res.status(err.status).json({ message: err.message, ...err.extra });
  if (err?.code === 11000) {
    return res.status(409).json({ message: 'You already have an open swap request' });
  }
  return next(err);
};

const parseId = (id) => {
  if (!mongoose.isValidObjectId(id)) throw new SwapError(400, 'Invalid swap request id');
  return new ObjectId(id);
};

const parseGroups = (raw) => {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  return [...new Set(list.map((g) => String(g ?? '').trim()).filter(Boolean))];
};

const needSchedule = (schedule) => {
  if (!schedule.ok) throw new SwapError(409, `Your schedule is not processed yet: ${schedule.reason}`);
  return schedule;
};

// GET /api/schedule-swap/my-schedule
// Auto-populated (read-only) current group, full schedule and the groups the student may ask for.
export async function getMySwapSchedule(req, res, next) {
  try {
    await expireStaleRequests();
    const user = await getNormalStudent(req);
    const termDoc = await getSwapTerm();
    const schedule = needSchedule(await loadProcessedSchedule(user, termDoc));
    const eligibleGroups = await listEligibleGroups(user, termDoc, schedule);
    const active = await SwapRequest.findOne({ requester: user._id, status: 'Open' }).lean();

    res.json({
      academicYear: termDoc.academicYear,
      term: termDoc.season,
      swapDeadline: termDoc.swapDeadline,
      currentGroup: schedule.studyGroup,
      courses: schedule.courses,
      eligibleGroups,
      activeRequestId: active ? String(active._id) : null
    });
  } catch (err) {
    handle(res, next, err);
  }
}

// POST /api/schedule-swap/requests   body: { desiredGroups: ["3","5"] }
export async function submitSwapRequest(req, res, next) {
  try {
    await expireStaleRequests();
    const user = await getNormalStudent(req);
    const termDoc = await getSwapTerm(); // deadline check

    if (await SwapRequest.exists({ requester: user._id, status: 'Open' })) {
      throw new SwapError(409, 'You already have an open swap request. Withdraw it before submitting another one');
    }

    const schedule = needSchedule(await loadProcessedSchedule(user, termDoc));

    // current group and schedule always come from the processed record, never from the client
    const desired = parseGroups(req.body?.desiredGroups);
    if (!desired.length) throw new SwapError(400, 'Select at least one desired group');

    const eligible = await listEligibleGroups(user, termDoc, schedule);
    const invalid = desired.filter((g) => !eligible.includes(g));
    if (invalid.length) {
      throw new SwapError(400, 'Some desired groups are not eligible for your registered courses', {
        invalidGroups: invalid,
        eligibleGroups: eligible
      });
    }

    const doc = await SwapRequest.create({
      requester: user._id,
      term: termDoc._id,
      academicYear: termDoc.academicYear,
      season: termDoc.season,
      major: schedule.major,
      semester: schedule.semester,
      currentGroup: schedule.studyGroup,
      desiredGroups: desired,
      courseKey: schedule.courseKey,
      schedule: schedule.courses
    });

    await swapEvents.submitted(user._id);

    res.status(201).json({ message: 'Swap request submitted', request: ownView(doc.toObject(), user._id) });
  } catch (err) {
    handle(res, next, err);
  }
}

// GET /api/schedule-swap/requests/open
// Open requests the signed-in student is eligible to complete. Requester identity is never shown.
export async function getOpenSwapRequests(req, res, next) {
  try {
    await expireStaleRequests();
    const viewer = await getNormalStudent(req);
    const termDoc = await getSwapTerm();

    const mine = await loadProcessedSchedule(viewer, termDoc);
    if (!mine.ok) {
      return res.json({ requests: [], message: `Your schedule is not processed yet: ${mine.reason}` });
    }

    const candidates = await SwapRequest.find({
      status: 'Open',
      term: termDoc._id,
      desiredGroups: mine.studyGroup, // my current group is one of the requester's desired groups
      courseKey: mine.courseKey, // exact same registered course-code set
      major: mine.major,
      semester: mine.semester,
      requester: { $ne: viewer._id }
    })
      .sort({ createdAt: 1 })
      .lean();

    const requests = [];
    for (const r of candidates) {
      const requester = await findUserByRef(String(r.requester));
      if (!requester || String(requester.studyGroup ?? '').trim() !== r.currentGroup) continue;
      const theirs = await loadProcessedSchedule(requester, termDoc);
      if (!theirs.ok || theirs.courseKey !== mine.courseKey) continue; // both schedules processed
      requests.push({
        id: String(r._id),
        currentGroup: theirs.studyGroup,
        desiredGroups: r.desiredGroups,
        schedule: theirs.courses,
        submittedAt: r.createdAt
      });
    }

    const body = { academicYear: termDoc.academicYear, term: termDoc.season, requests };
    if (!requests.length) body.message = 'There are no open swap requests you can complete';
    res.json(body);
  } catch (err) {
    handle(res, next, err);
  }
}

// POST /api/schedule-swap/requests/:id/complete
export async function completeSwapRequest(req, res, next) {
  try {
    await expireStaleRequests();
    const viewer = await getNormalStudent(req);
    const termDoc = await getSwapTerm();
    const requestId = parseId(req.params.id);
    const db = mongoose.connection.db;

    const outcome = await runAtomically(async (session, undo) => {
      // ---- 1. revalidate everything immediately before completing ----
      const request = await SwapRequest.findById(requestId, null, sOpt(session)).lean();
      if (!request) throw new SwapError(404, 'Swap request not found');
      if (request.status !== 'Open') {
        throw new SwapError(409, `This swap request is no longer open (${request.status})`);
      }
      if (String(request.term) !== String(termDoc._id) || new Date() >= new Date(termDoc.swapDeadline)) {
        throw new SwapError(403, 'The swap deadline for this request has passed');
      }
      if (String(request.requester) === String(viewer._id)) {
        throw new SwapError(403, 'You cannot complete your own swap request');
      }
      if (await SwapRequest.exists({ requester: viewer._id, status: 'Open' }).session(session || null)) {
        throw new SwapError(409, 'Withdraw your own open swap request before completing another one');
      }

      const viewerNow = await findUserByRef(String(viewer._id));
      const requester = await db.collection('users').findOne({ _id: request.requester }, sOpt(session));
      if (!requester) throw new SwapError(409, 'This swap request is no longer valid');

      const viewerGroup = String(viewerNow.studyGroup ?? '').trim();
      const requesterGroup = String(requester.studyGroup ?? '').trim();

      if (!request.desiredGroups.includes(viewerGroup)) {
        throw new SwapError(403, 'Your current group is not one of the requester\'s desired groups');
      }
      if (requesterGroup !== request.currentGroup) {
        throw new SwapError(409, 'The requester is no longer in the group this request was made from');
      }

      const mine = await loadProcessedSchedule(viewerNow, termDoc, session);
      const theirs = await loadProcessedSchedule(requester, termDoc, session);
      if (!mine.ok || !theirs.ok) {
        throw new SwapError(409, 'Both students must have processed schedules to swap');
      }
      if (
        mine.courseKey !== theirs.courseKey ||
        mine.courseKey !== request.courseKey ||
        mine.major !== theirs.major ||
        mine.semester !== theirs.semester
      ) {
        throw new SwapError(409, 'The registered subjects (or term) of the two schedules do not match exactly');
      }

      // ---- 2. claim the request: only the first valid completion can succeed ----
      const now = new Date();
      const claimed = await SwapRequest.findOneAndUpdate(
        { _id: requestId, status: 'Open' },
        { $set: { status: 'Completed', completedBy: viewer._id, completedAt: now, completedFromGroup: viewerGroup } },
        { new: false, ...sOpt(session) }
      );
      if (!claimed) throw new SwapError(409, 'This swap request was already completed by someone else');
      undo.push(() =>
        SwapRequest.updateOne(
          { _id: requestId },
          { $set: { status: 'Open', completedBy: null, completedAt: null, completedFromGroup: null } }
        )
      );

      // ---- 3. exchange group assignments and every lecture / tutorial / lab group ----
      const regs = await Registration.find(
        { student: { $in: [viewer._id, requester._id] } },
        null,
        sOpt(session)
      ).lean();
      const byStudent = (id) => new Map(regs.filter((r) => String(r.student) === String(id)).map((r) => [String(r.course), r]));
      const vRegs = byStudent(viewer._id);
      const rRegs = byStudent(requester._id);

      if (vRegs.size !== rRegs.size || ![...vRegs.keys()].every((c) => rRegs.has(c))) {
        throw new SwapError(409, 'The registered subjects of the two students do not match exactly');
      }

      const FIELDS = ['lectureGroup', 'tutorialGroup', 'labGroup'];
      const pick = (r) => Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? null]));
      const ops = [];
      for (const [course, v] of vRegs) {
        const r = rRegs.get(course);
        ops.push({ updateOne: { filter: { _id: v._id }, update: { $set: pick(r) } } });
        ops.push({ updateOne: { filter: { _id: r._id }, update: { $set: pick(v) } } });
        undo.push(() => Registration.collection.bulkWrite([
          { updateOne: { filter: { _id: v._id }, update: { $set: pick(v) } } },
          { updateOne: { filter: { _id: r._id }, update: { $set: pick(r) } } }
        ]));
      }
      await Registration.bulkWrite(ops, sOpt(session)); // ordered: any failure aborts the whole swap

      const users = db.collection('users');
      await users.updateOne({ _id: viewer._id }, { $set: { studyGroup: requesterGroup, updatedAt: now } }, sOpt(session));
      undo.push(() => users.updateOne({ _id: viewer._id }, { $set: { studyGroup: viewerGroup } }));
      await users.updateOne({ _id: requester._id }, { $set: { studyGroup: viewerGroup, updatedAt: now } }, sOpt(session));
      undo.push(() => users.updateOne({ _id: requester._id }, { $set: { studyGroup: requesterGroup } }));

      return { requesterId: requester._id, viewerGroup, requesterGroup };
    });

    await swapEvents.completed(
      outcome.requesterId,
      viewer._id,
      outcome.viewerGroup, // requester's new group
      outcome.requesterGroup // completing student's new group
    );

    res.json({
      message: 'Swap completed',
      request: { id: String(requestId), status: 'Completed' },
      fromGroup: outcome.viewerGroup,
      newGroup: outcome.requesterGroup
    });
  } catch (err) {
    handle(res, next, err);
  }
}

// Request as seen by the student who submitted it
function ownView(r, userId) {
  const completer = String(r.completedBy ?? '') === String(userId);
  return {
    id: String(r._id),
    role: completer ? 'completer' : 'requester',
    status: r.status,
    academicYear: r.academicYear,
    term: r.season,
    // for a completer the roles are mirrored: they left the requester's "desired" group
    currentGroup: completer ? r.completedFromGroup : r.currentGroup,
    desiredGroups: completer ? [] : r.desiredGroups,
    newGroup: r.status === 'Completed' ? (completer ? r.currentGroup : r.completedFromGroup) : null,
    schedule: r.schedule,
    submittedAt: completer ? null : r.createdAt,
    completedAt: r.completedAt,
    withdrawnAt: r.withdrawnAt,
    expiredAt: r.expiredAt
  };
}

// GET /api/schedule-swap/requests/mine
// Requests I submitted and requests I completed, with group details and statuses.
export async function getMySwapRequests(req, res, next) {
  try {
    await expireStaleRequests();
    const user = await getNormalStudent(req);
    const rows = await SwapRequest.find({
      $or: [{ requester: user._id }, { completedBy: user._id }]
    })
      .sort({ createdAt: -1 })
      .lean();

    const body = { requests: rows.map((r) => ownView(r, user._id)) };
    if (!rows.length) body.message = 'You have no swap requests';
    res.json(body);
  } catch (err) {
    handle(res, next, err);
  }
}

// PATCH /api/schedule-swap/requests/:id/withdraw
export async function withdrawSwapRequest(req, res, next) {
  try {
    await expireStaleRequests();
    const user = await getNormalStudent(req);
    const requestId = parseId(req.params.id);

    // only my own request, and only while it is still Open
    const done = await SwapRequest.findOneAndUpdate(
      { _id: requestId, requester: user._id, status: 'Open' },
      { $set: { status: 'Withdrawn', withdrawnAt: new Date() } },
      { new: true }
    ).lean();

    if (!done) {
      const existing = await SwapRequest.findOne({ _id: requestId, requester: user._id }).lean();
      if (!existing) throw new SwapError(404, 'Swap request not found');
      throw new SwapError(409, `A ${existing.status.toLowerCase()} request cannot be withdrawn`);
    }

    await swapEvents.withdrawn(user._id);
    res.json({ message: 'Swap request withdrawn', request: ownView(done, user._id) });
  } catch (err) {
    handle(res, next, err);
  }
}
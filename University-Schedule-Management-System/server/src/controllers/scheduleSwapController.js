import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { findUserByRef } from '../utils/resolveRef.js';
import { SwapRequest } from '../models/SwapRequest.js';
import { findScheduleProblems } from './standardScheduleTemplateController.js';
import {
  SwapError,
  getNormalStudent,
  getSwapTerm,
  loadProcessedSchedule,
  loadStudyGroupTemplate,
  registrationGroupsForSection,
  sectionSessions,
  templateTutorialOptions,
  normalizeSection,
  codeKey,
  listEligibleSections,
  describeSection,
  expireStaleRequests,
  runAtomically,
  swapEvents,
  sOpt
} from '../services/swapService.js';

const ObjectId = mongoose.Types.ObjectId;

// GET /api/schedule-swap/groups
// Use the signed-in student and enforce the same normal-student constraints as the request flow.
export async function getEligibleSwapGroups(req, res, next) {
  try {
    const user = await getNormalStudent(req);
    const userRecord = await findUserByRef(user._id, {}, {
      _id: 1, studentType: 1, major: 1, currentSemester: 1, studyGroup: 1
    });
    if (!userRecord) return res.status(404).json({ message: 'User not found' });

    const termDoc = await getSwapTerm(user);
    const schedule = needSchedule(await loadProcessedSchedule(user, termDoc));
    const sections = await listEligibleSections(user, termDoc, schedule);
    const groups = sections.map(({ template, tutorialGroup }) => describeSection(template, tutorialGroup));

    res.json({
      academicYear: termDoc.academicYear,
      term: termDoc.season,
      swapDeadline: termDoc.swapDeadline,
      currentGroup: schedule.sectionKey,
      currentGroupDetail: schedule.groupDetail,
      groups,
      ...(!groups.length ? {message: 'No eligible groups to swap to'} : {})
    });
  } catch (err) {
    handle(res, next, err);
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
  // "l1 g2" and "L1 G2" are the same section; anything else is kept as typed so it is reported as invalid
  return [...new Set(list.map((g) => normalizeSection(g) || String(g ?? '').trim()).filter(Boolean))];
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
    const termDoc = await getSwapTerm(user);
    const schedule = needSchedule(await loadProcessedSchedule(user, termDoc));
    const eligibleSections = await listEligibleSections(user, termDoc, schedule);
    const eligibleGroups = eligibleSections.map((section) => section.key);
    const active = await SwapRequest.findOne({ requester: user._id, status: 'Open' }).lean();

    res.json({
      academicYear: termDoc.academicYear,
      term: termDoc.season,
      swapDeadline: termDoc.swapDeadline,
      currentGroup: schedule.sectionKey,
      currentGroupDetail: schedule.groupDetail,
      courses: schedule.courses,
      eligibleGroups,
      eligibleGroupDetails: eligibleSections.map(({ template, tutorialGroup }) => {
        const { courses, ...summary } = describeSection(template, tutorialGroup);
        return summary;
      }),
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
    const termDoc = await getSwapTerm(user); // term from registered courses + deadline check

    if (await SwapRequest.exists({ requester: user._id, status: 'Open' })) {
      throw new SwapError(409, 'You already have an open swap request. Withdraw it before submitting another one');
    }

    const schedule = needSchedule(await loadProcessedSchedule(user, termDoc));

    // current group and schedule always come from the processed record, never from the client
    const desired = parseGroups(req.body?.desiredGroups);
    if (!desired.length) throw new SwapError(400, 'Select at least one desired group');

    const eligible = (await listEligibleSections(user, termDoc, schedule)).map((section) => section.key);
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
      currentGroup: schedule.sectionKey,
      desiredGroups: desired,
      courseKey: schedule.courseKey,
      schedule: schedule.courses
    });

    await swapEvents.submitted(user._id, doc, termDoc);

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
    const termDoc = await getSwapTerm(viewer);

    const mine = await loadProcessedSchedule(viewer, termDoc);
    if (!mine.ok) {
      return res.json({ requests: [], message: `Your schedule is not processed yet: ${mine.reason}` });
    }

    const candidates = await SwapRequest.find({
      status: 'Open',
      term: termDoc._id,
      desiredGroups: mine.sectionKey, // my current section is one of the requester's desired sections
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
      if (!requester) continue;
      const theirs = await loadProcessedSchedule(requester, termDoc);
      if (!theirs.ok || theirs.courseKey !== mine.courseKey) continue; // both schedules processed
      if (theirs.sectionKey !== r.currentGroup) continue; // requester is no longer in the section the request was made from
      requests.push({
        id: String(r._id),
        currentGroup: theirs.sectionKey,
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
    const termDoc = await getSwapTerm(viewer);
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
      if (!viewerNow || !requester) throw new SwapError(409, 'This swap request is no longer valid');

      const mine = await loadProcessedSchedule(viewerNow, termDoc, session);
      const theirs = await loadProcessedSchedule(requester, termDoc, session);
      if (!mine.ok || !theirs.ok) {
        throw new SwapError(409, 'Both students must have processed schedules to swap');
      }

      // a section is lecture group + tutorial group, e.g. "L1 G2"
      const viewerGroup = mine.sectionKey;
      const requesterGroup = theirs.sectionKey;

      if (!request.desiredGroups.includes(viewerGroup)) {
        throw new SwapError(403, 'Your current group is not one of the requester\'s desired groups');
      }
      if (requesterGroup !== request.currentGroup) {
        throw new SwapError(409, 'The requester is no longer in the group this request was made from');
      }
      if (
        mine.courseKey !== theirs.courseKey ||
        mine.courseKey !== request.courseKey ||
        mine.major !== theirs.major ||
        mine.semester !== theirs.semester
      ) {
        throw new SwapError(409, 'The registered subjects (or term) of the two schedules do not match exactly');
      }

      // the viewer moves into the requester's section and the requester into the viewer's
      const viewerTargetTemplate = await loadStudyGroupTemplate(viewerNow, termDoc, theirs.studyGroup, session);
      const requesterTargetTemplate = await loadStudyGroupTemplate(requester, termDoc, mine.studyGroup, session);
      if (!viewerTargetTemplate?.sessions?.length || !requesterTargetTemplate?.sessions?.length) {
        throw new SwapError(409, 'A destination study-group schedule is no longer available');
      }
      const targets = [
        { template: viewerTargetTemplate, tutorialGroup: theirs.tutorialGroup },
        { template: requesterTargetTemplate, tutorialGroup: mine.tutorialGroup }
      ];
      for (const { template, tutorialGroup } of targets) {
        if (!templateTutorialOptions(template).some((option) => String(option) === String(tutorialGroup))) {
          throw new SwapError(409, 'A destination tutorial group is no longer available in its schedule');
        }
      }
      const registeredCodes = new Set(mine.codes);
      const matchesRegisteredCourses = (sessions) => {
        const codes = new Set(sessions.map((item) => codeKey(item.courseCode)));
        return codes.size === registeredCodes.size && [...codes].every((code) => registeredCodes.has(code));
      };
      const targetSessions = targets.map(({ template, tutorialGroup }) => sectionSessions(template, tutorialGroup));
      if (!targetSessions.every(matchesRegisteredCourses)) {
        throw new SwapError(409, 'A destination study-group schedule no longer matches the registered courses');
      }
      const scheduleProblems = targetSessions.flatMap((sessions) => findScheduleProblems(sessions));
      if (scheduleProblems.length) {
        throw new SwapError(409, `A destination study-group schedule is invalid: ${scheduleProblems[0]}`);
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

      // ---- 3. rebuild both students' registrations from their destination group schedules ----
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
      const viewerGroups = registrationGroupsForSection(viewerTargetTemplate, theirs.tutorialGroup);
      const requesterGroups = registrationGroupsForSection(requesterTargetTemplate, mine.tutorialGroup);
      const courseIds = [...vRegs.values()].map((registration) => registration.course);
      const courses = await db.collection('courses')
        .find({ _id: { $in: courseIds } }, { projection: { code: 1 }, ...sOpt(session) })
        .toArray();
      const codeByCourse = new Map(courses.map((course) => [String(course._id), codeKey(course.code)]));
      const years = [...new Set([
        String(termDoc.academicYear).replace('/', '-'),
        String(termDoc.academicYear).replace('-', '/')
      ])];
      const offerings = await db.collection('courseofferings')
        .find({
          course: { $in: courseIds },
          academicYear: { $in: years },
          term: termDoc.season,
          status: 'published'
        }, sOpt(session))
        .sort({ createdAt: -1 })
        .toArray();
      const offeringByCourse = new Map();
      for (const offering of offerings) {
        if (!offeringByCourse.has(String(offering.course))) offeringByCourse.set(String(offering.course), offering);
      }
      const seatChanges = new Map();
      const registrationOps = [];
      const registrationUndo = [];

      const assign = (registration, templateGroups) => {
        const code = codeByCourse.get(String(registration.course));
        const desired = templateGroups.get(code);
        const offering = offeringByCourse.get(String(registration.course));
        if (!code || !desired || !offering) {
          throw new SwapError(409, 'A registered course is missing from its destination schedule or published offering');
        }

        for (const type of ['lecture', 'tutorial', 'lab']) {
          const field = `${type}Group`;
          const currentGroup = registration[field] ?? null;
          const targetGroup = desired[field];
          const slots = (offering.slots || []).filter((slot) => slot.type === type);
          const currentSlots = currentGroup === null
            ? []
            : slots.filter((slot) => Number(slot.groupNumber) === Number(currentGroup));
          const targetSlots = targetGroup === null
            ? []
            : slots.filter((slot) => Number(slot.groupNumber) === Number(targetGroup));

          if (targetGroup !== null && !targetSlots.length) {
            throw new SwapError(409, `${code} ${type} group ${targetGroup} is no longer available`);
          }

          const change = (slot, delta) => {
            if (!slot._id) throw new SwapError(409, `${code} ${type} slot is missing its identifier`);
            const key = `${String(offering._id)}:${String(slot._id)}`;
            const existing = seatChanges.get(key);
            seatChanges.set(key, existing
              ? { ...existing, delta: existing.delta + delta }
              : { offering, slot, delta });
          };
          for (const slot of currentSlots) {
            if (!targetSlots.some((target) => String(target._id) === String(slot._id))) change(slot, -1);
          }
          for (const slot of targetSlots) {
            if (!currentSlots.some((current) => String(current._id) === String(slot._id))) change(slot, 1);
          }
        }

        registrationOps.push({
          updateOne: {
            filter: { _id: registration._id },
            update: { $set: Object.fromEntries(FIELDS.map((field) => [field, desired[field]])) }
          }
        });
        registrationUndo.push({
          updateOne: {
            filter: { _id: registration._id },
            update: { $set: Object.fromEntries(FIELDS.map((field) => [field, registration[field] ?? null])) }
          }
        });
      };

      for (const registration of vRegs.values()) {
        assign(registration, viewerGroups);
        assign(rRegs.get(String(registration.course)), requesterGroups);
      }

      const offeringCollection = db.collection('courseofferings');
      for (const { offering, slot, delta } of seatChanges.values()) {
        for (let i = 0; i < Math.abs(delta); i += 1) {
          const increment = Math.sign(delta);
          const result = await offeringCollection.updateOne(
            {
              _id: offering._id,
              slots: {
                $elemMatch: {
                  _id: slot._id,
                  assignedCount: increment > 0
                    ? { $not: { $gte: slot.maxCapacity } }
                    : { $gt: 0 }
                }
              }
            },
            { $inc: { 'slots.$.assignedCount': increment } },
            sOpt(session)
          );
          if (result.modifiedCount !== 1 && increment > 0) {
            throw new SwapError(409, `No capacity left in ${slot.type} group ${slot.groupNumber}`);
          }
          if (result.modifiedCount === 1) {
            undo.push(() => offeringCollection.updateOne(
              { _id: offering._id, 'slots._id': slot._id },
              { $inc: { 'slots.$.assignedCount': -increment } }
            ));
          }
        }
      }

      undo.push(() => Registration.collection.bulkWrite(registrationUndo));
      await Registration.bulkWrite(registrationOps, sOpt(session));

      const users = db.collection('users');
      // the user's studyGroup is the lecture group; the tutorial group lives on the registrations
      await users.updateOne({ _id: viewer._id }, { $set: { studyGroup: theirs.studyGroup, updatedAt: now } }, sOpt(session));
      undo.push(() => users.updateOne({ _id: viewer._id }, { $set: { studyGroup: mine.studyGroup } }));
      await users.updateOne({ _id: requester._id }, { $set: { studyGroup: mine.studyGroup, updatedAt: now } }, sOpt(session));
      undo.push(() => users.updateOne({ _id: requester._id }, { $set: { studyGroup: theirs.studyGroup } }));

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
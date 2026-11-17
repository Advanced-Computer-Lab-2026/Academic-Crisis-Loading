import mongoose from 'mongoose';
import * as StudentModule from '../models/Student.js';
import { StandardScheduleTemplate } from '../models/StandardScheduleTemplate.js';
import { CourseOffering } from '../models/CourseOffering.js';
import { Registration } from '../models/Registration.js';
import { recordWorkflowAction } from './workflowController.js';
import { closeOpenRequestsOf, registeredTermMismatch } from '../services/swapService.js';
import { userFilter } from '../utils/resolveRef.js';
import { findScheduleProblems } from './standardScheduleTemplateController.js';
import { overlaps } from '../services/offeringService.js';
 
const Student = StudentModule.default ?? StudentModule.StudentProfile ?? StudentModule.Student;
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
 
async function loadNormalStudent(ref, res) {
  const filter = userFilter(ref);
  if (!filter) {
    res.status(400).json({ message: 'Invalid student id' });
    return null;
  }
  const student = await Student.findOne({ ...filter, role: { $in: ['normal_student', 'advising_student'] } });
  if (!student) {
    res.status(404).json({ message: 'Student not found' });
    return null;
  }
  if (student.studentType !== 'normal') {
    res.status(400).json({ message: 'Only normal students use standard schedule groups' });
    return null;
  }
  return student;
}
 
const GROUP_FIELD = { lecture: 'lectureGroup', tutorial: 'tutorialGroup', lab: 'labGroup' };
// Offerings store the year as "2026/2027"; templates use "2026-2027".
const toOfferingYear = (year) => String(year).replace('-', '/');
const sessionKey = (courseCode, type) => `${courseCode}|${type}`;
const slotLabel = (courseCode, type, group) => `${courseCode} ${type} group ${group}`;
 
// Course codes are compared without spaces or case ("CSEN 102" == "csen102").
const norm = (code) => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const codeOf = (offering) => offering.courseCode ?? offering.course?.code ?? '';
const courseIdOf = (offering) => String(offering.course?._id ?? offering.course);
 
// Published offerings of the template's year and term, keyed by normalized course code.
// The code is read from the offering, or from its course when the offering has no copy of it.
async function offeringsForTemplate(template) {
  const list = await CourseOffering.find({
    academicYear: toOfferingYear(template.academicYear),
    term: template.term,
    status: 'published',
  }).populate('course', 'code name');
  const needed = new Set(template.sessions.map((x) => norm(x.courseCode)));
  const map = new Map();
  for (const offering of list) {
    const key = norm(codeOf(offering));
    if (needed.has(key)) map.set(key, offering);
  }
  return map;
}
 
const addGroup = (map, session, offering, slots) => {
  const key = sessionKey(norm(session.courseCode), session.activityType);
  const entry = map.get(key) ?? { offering, options: new Map() };
  entry.options.set(Number(slots[0].groupNumber), slots);
  map.set(key, entry);
};
const belongsTo = (slot, studyGroup) => slot.type === 'lecture' || slot.parentGroup == null || String(slot.parentGroup) === String(studyGroup).trim();

// +1 to a slot's assignedCount, only if it is still below maxCapacity (atomic).
const takeSeat = (offering, slot) =>
  CourseOffering.updateOne(
    { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: { $not: { $gte: slot.maxCapacity } } } } },
    { $inc: { 'slots.$.assignedCount': 1 } }
  );
// -1 to a slot's assignedCount, never below zero (atomic).
const freeSeat = (offering, slot) =>
  CourseOffering.updateOne(
    { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: { $gt: 0 } } } },
    { $inc: { 'slots.$.assignedCount': -1 } }
  );
 
// Coordinator: assign or reassign a normal student to a study group
export const assignStudyGroup = async (req, res) => {
  try {
    const student = await loadNormalStudent(req.params.id, res);
    if (!student) return;
 
    const group = str(req.body?.studyGroup);
    if (!group) return res.status(400).json({ message: 'studyGroup is required' });
    if (!str(req.body?.academicYear)) return res.status(400).json({ message: 'academicYear is required' });
    if (!str(req.body?.term)) return res.status(400).json({ message: 'term is required' });
    const termMismatch = await registeredTermMismatch(
      [student._id, student.user],
      str(req.body.academicYear),
      str(req.body.term)
    );
    if (termMismatch) return res.status(400).json({ message: termMismatch });
    if (student.studyGroup === group) {
      return res.status(400).json({ message: `Student is already assigned to group ${group}` });
    }
 
    // The group must have a template for the student's major and semester
    const template = await StandardScheduleTemplate.findForGroup({
      major: student.major,
      semester: student.currentSemester,
      studyGroup: group,
      academicYear: str(req.body?.academicYear) ?? undefined,
      term: str(req.body?.term) ?? undefined,
    }).lean();
    if (!template) {
      return res.status(404).json({
        message: `No standard schedule template found for ${student.major} semester ${student.currentSemester}, group ${group}`,
      });
    }
 
    // Templates can be created without sessions; they cannot be assigned until sessions are added
    if (!template.sessions?.length) {
      return res.status(400).json({
        message: `The template for ${student.major} semester ${student.currentSemester}, group ${group} has no sessions yet. Add sessions first.`,
      });
    }
 
    // A schedule that breaks the group rules (two lectures of a course, time clashes) cannot be assigned (or reassigned) to anyone
    const clashes = findScheduleProblems(template.sessions);
    if (clashes.length) {
      return res.status(409).json({ message: `The schedule of group ${group} cannot be assigned: ${clashes.join('; ')}` });
    }

    const reassigned = Boolean(student.studyGroup);
 
    // ---- 1. What the new group needs: one slot of a published offering per session ----
    const newOfferings = await offeringsForTemplate(template);
    const wanted = new Map(); // courseCode|type -> { offering, slots, groupNumbers }
    const problems = [];
    for (const session of template.sessions) {
      const offering = newOfferings.get(norm(session.courseCode));
      if (!offering) {
        problems.push(`${session.courseCode} has no published course offering for ${toOfferingYear(template.academicYear)} ${template.term}`);
        continue;
      }
      const slots = offering.slots.filter(
        (x) => x.type === session.activityType && String(x.groupNumber) === String(session.groupNumber) && belongsTo(x, template.studyGroup)
      );
      if (!slots.length) {
        problems.push(`${slotLabel(session.courseCode, session.activityType, session.groupNumber)} no longer exists in the course offering`);
        continue;
      }
      addGroup(wanted, session, offering, slots);
    }
    if (problems.length) return res.status(400).json({ message: problems.join('; ') });
 
    // ---- 2. What the student holds now (only matters when reassigning) ----
    const held = new Map(); // courseCode|type -> { offering, slots, groupNumbers }
    if (student.studyGroup) {
      const oldTemplate = await StandardScheduleTemplate.findForGroup({
        major: student.major,
        semester: student.currentSemester,
        studyGroup: student.studyGroup,
        academicYear: template.academicYear,
        term: template.term,
      }).lean();
      if (oldTemplate?.sessions?.length) {
        const oldOfferings = await offeringsForTemplate(oldTemplate);
        for (const session of oldTemplate.sessions) {
          const offering = oldOfferings.get(norm(session.courseCode));
          if (!offering) continue;
          const slots = offering.slots.filter(
            (x) => x.type === session.activityType && String(x.groupNumber) === String(session.groupNumber) && belongsTo(x, student.studyGroup)
          );
          if (slots.length) addGroup(held, session, offering, slots);
        }
      }
    }
 
    // ---- 3. The student must be registered in every course of the template ----
    const courseIds = new Set();
    for (const { offering } of wanted.values()) courseIds.add(courseIdOf(offering));
    for (const { offering } of held.values()) courseIds.add(courseIdOf(offering));
    const studentIds = [student._id, student.user].filter(Boolean);
    const registrations = await Registration.find({ student: { $in: studentIds }, course: { $in: [...courseIds] } });
    const registrationOf = new Map(registrations.map((r) => [String(r.course), r]));
 
    // The student does not need every course of the schedule: only the courses the student
    // is registered in are assigned (seats + groups); the others are skipped.
    const isRegistered = (x) => registrationOf.has(courseIdOf(x.offering));
    const skippedCourses = [...new Set([...wanted.values()].filter((x) => !isRegistered(x)).map((x) => codeOf(x.offering)))];
    for (const [key, x] of wanted) if (!isRegistered(x)) wanted.delete(key);
    for (const [key, x] of held) if (!isRegistered(x)) held.delete(key);
    if (!wanted.size) {
      return res.status(400).json({
        message: `The student is not registered in any course of group ${group}'s schedule. Register the student in at least one of its courses first.`,
      });
    }

    const inSlots = (slots, slot) => (slots ?? []).some((y) => String(y._id) === String(slot._id));
    const heldSlotsOf = (key) => {
      const entry = held.get(key);
      const registration = registrationOf.get(courseIdOf(entry.offering));
      const number = registration?.[GROUP_FIELD[key.split('|')[1]]];
      if (number != null && entry.options.has(Number(number))) return entry.options.get(Number(number));
      // The registration does not say which group: assume the student holds every group of the old template.
      const all = [...entry.options.values()].flat();
      return all.filter((slot, i) => all.findIndex((y) => String(y._id) === String(slot._id)) === i);
    };
    const heldSlots = new Map([...held.keys()].map((key) => [key, heldSlotsOf(key)]));

    const chosen = new Map(); // courseCode|type -> { number, slots, added, label }
    const attended = []; // { slot, label } meetings the student will attend (for clash checks)
    const unplaced = [];
    let anyClash = false;
    // lectures first: everyone in the study group attends them
    const order = [...wanted.keys()].sort((a, b) => Number(!a.endsWith('|lecture')) - Number(!b.endsWith('|lecture')));
    for (const key of order) {
      const target = wanted.get(key);
      const type = key.split('|')[1];
      const oldSlots = heldSlots.get(key) ?? [];
      const keep = oldSlots.length ? Number(oldSlots[0].groupNumber) : null;
      const numbers = [...target.options.keys()].sort((a, b) => a - b);
      if (keep != null && numbers.includes(keep)) numbers.unshift(...numbers.splice(numbers.indexOf(keep), 1));
      const reasons = [];
      let pick = null;
      for (const number of numbers) {
        const slots = target.options.get(number);
        const added = slots.filter((slot) => !inSlots(oldSlots, slot));
        const fullSlot = added.find((slot) => (slot.assignedCount ?? 0) >= slot.maxCapacity);
        if (fullSlot) {
          reasons.push(`group ${number} is full (${fullSlot.assignedCount ?? 0}/${fullSlot.maxCapacity})`);
          continue;
        }
        const clash = attended.find((x) => slots.some((slot) => overlaps(x.slot, slot)));
        if (clash) {
          anyClash = true;
          reasons.push(`group ${number} would clash with ${clash.label}`);
          continue;
        }
        pick = { number, slots, added };
        break;
      }
      if (!pick) {
        unplaced.push(`${codeOf(target.offering)} ${type}: ${reasons.join(', ')}`);
        continue;
      }
      const label = slotLabel(codeOf(target.offering), type, pick.number);
      chosen.set(key, { ...pick, label });
      for (const slot of pick.slots) attended.push({ slot, label });
    }
    if (unplaced.length) {
      return res.status(409).json({ message: `${anyClash ? 'Cannot assign' : 'No capacity left in'}: ${unplaced.join('; ')}` });
    }

    // Seats follow the chosen groups: take a seat in each meeting of a newly chosen group, give back
    // the seats of groups the student leaves. A meeting that is kept keeps its seat.
    const takes = []; // { offering, slot, label }
    const frees = [];
    const registrationUpdates = new Map(); // registration _id -> $set fields
    for (const key of new Set([...wanted.keys(), ...held.keys()])) {
      const target = chosen.get(key);
      const offering = (wanted.get(key) || held.get(key)).offering;
      const type = key.split('|')[1];
      for (const slot of heldSlots.get(key) ?? []) if (!inSlots(target?.slots, slot)) frees.push({ offering, slot });
      if (target) for (const slot of target.added) takes.push({ offering, slot, label: target.label });

      // Keep the student's registration in line with the chosen group
      const registration = registrationOf.get(courseIdOf(offering));
      if (registration) {
        const field = GROUP_FIELD[type];
        const desired = target ? target.number : null;
        if ((registration[field] ?? null) !== desired) {
          const id = String(registration._id);
          registrationUpdates.set(id, { ...(registrationUpdates.get(id) || {}), [field]: desired });
        }
      }
    }

    // ---- 5. Apply: seats first (atomic, checked again), then registrations, then the student ----
    const appliedTakes = [];
    const appliedFrees = [];
    const undo = async () => {
      for (const t of appliedTakes) await freeSeat(t.offering, t.slot);
      for (const f of appliedFrees) await takeSeat(f.offering, { _id: f.slot._id, maxCapacity: Number.MAX_SAFE_INTEGER });
    };
    try {
      for (const take of takes) {
        const done = await takeSeat(take.offering, take.slot);
        if (done.modifiedCount !== 1) {
          await undo();
          return res.status(409).json({ message: `No capacity left in: ${take.label}` });
        }
        appliedTakes.push(take);
      }
      for (const free of frees) {
        const done = await freeSeat(free.offering, free.slot);
        if (done.modifiedCount === 1) appliedFrees.push(free);
      }
      if (registrationUpdates.size) {
        await Registration.bulkWrite(
          [...registrationUpdates.entries()].map(([id, fields]) => ({
            updateOne: { filter: { _id: id }, update: { $set: fields } },
          }))
        );
      }
      // updateOne skips full-document validation (normal students have no assignedAdvisor)
      await Student.updateOne({ _id: student._id }, { $set: { studyGroup: group } });
    } catch (err) {
      await undo().catch(() => {});
      throw err;
    }
    student.studyGroup = group;

    // an open swap request was made from the old group: close it, then log the new status last
    await closeOpenRequestsOf(student._id, { log: false });
 
    await recordWorkflowAction({
      student,
      action: reassigned ? 'Schedule Reassigned' : 'Schedule Assigned',
      toStatus: 'Schedule Assigned',
      performedBy: req.user?.id ?? req.user?._id ?? null,
    });
 
    res.status(200).json({
      id: student._id,
      studyGroup: group,
      workflowStatus: 'Schedule Assigned',
      seatsTaken: takes.map((t) => ({
        slot: t.label,
        assignedCount: (t.slot.assignedCount ?? 0) + 1,
        maxCapacity: t.slot.maxCapacity,
      })),
      seatsReleased: appliedFrees.length,
      skippedCourses,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
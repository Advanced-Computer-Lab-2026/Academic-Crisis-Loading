import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { Term } from '../models/Term.js';
import { findUserByRef } from '../utils/resolveRef.js';

const ObjectId = mongoose.Types.ObjectId;

const norm = (v) => (v === null || v === undefined ? null : Number(v));

// Finds the slot of the given type and group number inside an offering's slots
function pickSlot(slots, type, group) {
  if (group === null || group === undefined) return null;

  const slot = slots.find(
    (s) => s.type === type && Number(s.groupNumber) === Number(group)
  );

  if (!slot) return null;

  return {
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room
  };
}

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

    // The student's own subjects and their current lecture/tutorial/lab groups
    const mine = new Map(
      registrations.map((r) => [
        String(r.course),
        {
          lecture: norm(r.lectureGroup),
          tutorial: norm(r.tutorialGroup),
          lab: norm(r.labGroup)
        }
      ])
    );

    const courseIds = registrations.map((r) => r.course);

    // Find all published offerings for the student's courses.
    const publishedOfferings = await db
      .collection('courseofferings')
      .find({
        course: { $in: courseIds },
        status: 'published'
      })
      .sort({ createdAt: -1 })
      .toArray();

    if (publishedOfferings.length === 0) {
      return res.json({
        groups: [],
        message: 'No published offering found for your registered courses'
      });
    }

    // The student's term is taken from the newest published offering.
    const { academicYear, term } = publishedOfferings[0];

    // Swap deadline check. Terms are stored with academicYear + season,
    // and the year may be saved as 2025-2026 or 2025/2026.
    const yearText = String(academicYear);
    const termDoc = await Term.findOne({
      academicYear: { $in: [yearText.replace('/', '-'), yearText.replace('-', '/')] },
      season: term
    });

    if (!termDoc) {
      return res.status(404).json({ message: 'Term not found' });
    }

    if (!termDoc.swapDeadline) {
      return res.status(500).json({
        message: 'swapDeadline is not set for this term'
      });
    }

    if (new Date() > termDoc.swapDeadline) {
      return res.status(403).json({
        message: 'The swap deadline for this term has passed'
      });
    }

    const candidates = await db
      .collection('schedule-groups')
      .find({
        academicYear,
        term,
        status: 'published'
      })
      .sort({ groupNumber: 1 })
      .toArray();

    const eligible = candidates.filter((g) => {
      const ids = new Set(
        (g.courses || []).map((c) => String(c.course))
      );

      // Exact same set of subjects: nothing extra and nothing missing.
      if (
        ids.size !== mine.size ||
        ![...ids].every((id) => mine.has(id))
      ) {
        return false;
      }

      // Skip the group the student is already in.
      const sameAsMine = g.courses.every((c) => {
        const m = mine.get(String(c.course));

        return (
          m.lecture === norm(c.lectureGroup) &&
          m.tutorial === norm(c.tutorialGroup) &&
          m.lab === norm(c.labGroup)
        );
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

    const offerings = await db
      .collection('courseofferings')
      .find({
        course: { $in: courseIds },
        academicYear,
        term,
        status: 'published'
      })
      .toArray();

    const slotsByCourse = new Map(
      offerings.map((o) => [
        String(o.course),
        o.slots || []
      ])
    );

    const courses = await db
      .collection('courses')
      .find(
        { _id: { $in: courseIds } },
        { projection: { code: 1, name: 1 } }
      )
      .toArray();

    const courseInfo = new Map(
      courses.map((c) => [String(c._id), c])
    );

    res.json({
      academicYear,
      term,
      groups: eligible.map((g) => ({
        groupNumber: g.groupNumber,
        major: g.major,
        semester: g.semester,

        courses: g.courses
          .map((c) => {
            const info = courseInfo.get(String(c.course)) || {};
            const slots =
              slotsByCourse.get(String(c.course)) || [];

            return {
              code: info.code,
              name: info.name,
              lecture: pickSlot(
                slots,
                'lecture',
                c.lectureGroup
              ),
              tutorial: pickSlot(
                slots,
                'tutorial',
                c.tutorialGroup
              ),
              lab: pickSlot(
                slots,
                'lab',
                c.labGroup
              )
            };
          })
          .sort((a, b) =>
            String(a.code).localeCompare(String(b.code))
          )
      }))
    });
  } catch (err) {
    next(err);
  }
}
import mongoose from 'mongoose';
import { Registration } from '../models/Registration.js';
import { Term } from '../models/Term.js';
import { findUserByRef } from '../utils/resolveRef.js';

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
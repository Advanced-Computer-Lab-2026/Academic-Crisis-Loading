import { User } from '../models/User.js';
import ExitExamRequest from '../models/ExitExamRequest.js';

const person = (user) => user ? {
  name: user.fullName || user.name || null,
  email: user.email ?? null
} : null;

export async function getMyExitExamRequests(req, res, next) {
  try {
    const studentId = req.user?.id;
    if (!/^[a-f\d]{24}$/i.test(String(studentId ?? ''))) {
      return res.status(401).json({ message: 'Please sign in again.' });
    }
    // Check the current account rather than relying on a possibly stale JWT role.
    const student = await User.findById(studentId).select('role isActive').lean();
    if (!student || student.isActive === false) {
      return res.status(401).json({ message: 'Invalid or inactive account. Please sign in again.' });
    }
    if (!['advising-student', 'advising_student'].includes(student.role)) {
      return res.status(403).json({ message: 'Only advising students can view their own exit-exam requests.' });
    }
    if (Object.keys(req.query).length) {
      return res.status(400).json({ message: 'This service only shows your own exit-exam requests and takes no query parameters.' });
    }

    // Ownership is part of the database query; no client-supplied student selector.
    const docs = await ExitExamRequest.find({ student: studentId })
      .select('course reason status submittedAt advisor decidedBy decidedAt decisionNote')
      .sort({ submittedAt: -1, _id: -1 })
      .populate('advisor', 'name fullName email')
      .populate({ path: 'decidedBy', model: User, select: 'name fullName email' })
      .lean();
    const requests = docs.map(doc => {
      const status = doc.status ?? 'pending';
      return {
        id: String(doc._id),
        status,
        submittedAt: doc.submittedAt ?? null,
        course: { code: doc.course?.code ?? null, name: doc.course?.name ?? null, creditHours: doc.course?.creditHours ?? null },
        reason: doc.reason ?? null,
        advisor: person(doc.advisor),
        // A pending request must never show an old or incomplete decision note.
        decision: ['approved', 'rejected'].includes(status) ? {
          decidedAt: doc.decidedAt ?? null,
          decidedBy: person(doc.decidedBy),
          note: doc.decisionNote ?? null
        } : null
      };
    });
    return res.json({ total: requests.length, requests,
      ...(!requests.length ? { message: 'No exit-exam requests have been submitted for you yet.' } : {})
    });
  } catch (err) {
    next(err);
  }
}

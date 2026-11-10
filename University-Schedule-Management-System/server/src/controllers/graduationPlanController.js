import mongoose from 'mongoose';
import User from '../models/User.js';

const ALLOWED = ['advisor', 'coordinator'];
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nameOf = (u) => u?.fullName || u?.name || null;

function describeStatus(plan) {
  if (plan.status === 'draft') {
    return plan.returnedAt
      ? { statusLabel: 'Returned for changes', isPrivate: true }
      : { statusLabel: 'Private draft', isPrivate: true };
  }
  if (plan.status === 'submitted') return { statusLabel: 'Submitted – awaiting decision', isPrivate: false };
  if (plan.status === 'approved') return { statusLabel: 'Approved', isPrivate: false };
  const s = String(plan.status || 'unknown');
  return { statusLabel: s.charAt(0).toUpperCase() + s.slice(1), isPrivate: false };
}

// GET /api/graduation-plans?search=&status=&advisorId=&fromDate=&toDate=
// Advisor: the plans they created (their own private drafts included).
// Coordinator: every submitted plan from all advisors. Nobody else's drafts are ever returned.
export async function getGraduationPlans(req, res, next) {
  try {
    const role = String(req.user?.role || '').replace(/_/g, '-').toLowerCase();
    if (!ALLOWED.includes(role)) {
      return res.status(403).json({ message: 'Only advisors and coordinators can view graduation plans' });
    }
    const viewerId = req.user?.id || req.user?._id;
    if (!viewerId || !mongoose.isValidObjectId(viewerId)) return res.status(401).json({ message: 'Authentication required' });

    const { status, advisorId, fromDate, toDate } = req.query;
    const search = String(req.query.search || '').trim().toLowerCase();

    const filter = {};
    if (role === 'advisor') {
      filter.advisor = new mongoose.Types.ObjectId(String(viewerId)); // creator only
    } else {
      filter.status = { $ne: 'draft' }; // coordinators never see drafts
      if (advisorId) {
        if (!mongoose.isValidObjectId(advisorId)) return res.status(400).json({ message: 'Invalid advisor ID' });
        filter.advisor = new mongoose.Types.ObjectId(String(advisorId));
      }
    }

    if (status) {
      if (!/^[a-z_-]+$/i.test(status)) return res.status(400).json({ message: 'Invalid status' });
      if (role === 'coordinator' && status === 'draft') return res.json({ count: 0, plans: [], advisors: [] });
      filter.status = status;
    }

    if (fromDate || toDate) {
      filter.submittedAt = {};
      if (fromDate) {
        const from = new Date(fromDate);
        if (Number.isNaN(from.getTime())) return res.status(400).json({ message: 'Invalid fromDate' });
        filter.submittedAt.$gte = from;
      }
      if (toDate) {
        const to = new Date(toDate);
        if (Number.isNaN(to.getTime())) return res.status(400).json({ message: 'Invalid toDate' });
        to.setUTCHours(23, 59, 59, 999);
        filter.submittedAt.$lte = to;
      }
    }

    const plans = await mongoose.connection.db
      .collection('graduationplans')
      .find(filter)
      .sort({ submittedAt: -1, updatedAt: -1 })
      .toArray();

    const ids = new Set();
    for (const p of plans) {
      [p.student, p.advisor, p.decidedBy, ...(p.decisionHistory || []).map((h) => h.decidedBy)]
        .filter(Boolean)
        .forEach((id) => ids.add(String(id)));
    }
    const users = await User.find({ _id: { $in: [...ids] } })
      .select('studentId fullName name email major currentSemester')
      .lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));

    let result = plans.map((p) => {
      const student = byId.get(String(p.student));
      const advisor = byId.get(String(p.advisor));
      const terms = (p.terms || []).map((t) => ({
        season: t.season,
        academicYear: t.academicYear,
        totalCreditHours: t.totalCreditHours ?? (t.courses || []).reduce((n, c) => n + (c.creditHours || 0), 0),
        courses: (t.courses || []).map((c) => ({ code: c.code, name: c.name, creditHours: c.creditHours }))
      }));
      return {
        id: p._id,
        status: p.status,
        ...describeStatus(p),
        student: student
          ? { id: student._id, studentId: student.studentId, fullName: nameOf(student), email: student.email, major: student.major, currentSemester: student.currentSemester }
          : null,
        advisor: advisor ? { id: advisor._id, fullName: nameOf(advisor), email: advisor.email } : null,
        submittedAt: p.submittedAt ?? null,
        decidedAt: p.decidedAt ?? null,
        decidedBy: nameOf(byId.get(String(p.decidedBy))),
        decisionNote: p.decisionNote ?? null,
        returnedAt: p.returnedAt ?? null,
        exitExam: p.exitExam?.course ? { course: p.exitExam.course } : null,
        terms,
        termCount: terms.length,
        courseCount: terms.reduce((n, t) => n + t.courses.length, 0),
        totalCreditHours: terms.reduce((n, t) => n + (t.totalCreditHours || 0), 0),
        decisionHistory: (p.decisionHistory || []).map((h) => ({
          decision: h.decision,
          note: h.note ?? null,
          decidedBy: nameOf(byId.get(String(h.decidedBy))),
          decidedAt: h.decidedAt ?? null,
          submittedAt: h.submittedAt ?? null
        })),
        createdAt: p.createdAt,
        updatedAt: p.updatedAt
      };
    });

    if (search) {
      result = result.filter((p) =>
        [p.student?.studentId, p.student?.fullName, p.student?.email, p.advisor?.fullName, p.advisor?.email]
          .filter(Boolean).join(' ').toLowerCase().includes(search)
      );
    }

    const body = { count: result.length, plans: result };
    if (role === 'coordinator') {
      const advisors = await User.find({ role: 'advisor' }).select('fullName name email').sort({ fullName: 1, name: 1 }).lean();
      body.advisors = advisors.map((a) => ({ id: String(a._id), name: nameOf(a), email: a.email }));
    }
    res.json(body);
  } catch (err) {
    next(err);
  }
}
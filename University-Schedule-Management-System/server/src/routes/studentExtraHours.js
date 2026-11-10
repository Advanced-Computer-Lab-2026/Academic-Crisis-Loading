import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
// TODO: use the model that coordinatorExtraHoursController.js imports (check its first lines).
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { getMyApprovedExtraHoursRequests } from '../controllers/studentExtraHoursController.js';

const router = Router();

router.get('/me', protect, getMyApprovedExtraHoursRequests);

// Same role normalisation as the coordinator router (advising_student -> advising-student).
function advisingStudentOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'advising-student') {
    return res.status(403).json({ message: 'Only advising students can view their extra-hours requests' });
  }
  next();
}

router.use(protect, advisingStudentOnly);

// GET /api/extra-hours-requests/me
// Coordinator-approved extra-hours requests for the signed-in advising student.
router.get('/me', async (req, res, next) => {
  try {
    // TODO: match how the model links a request to a student (ObjectId, studentId or email).
    const docs = await ExtraHoursRequest.find({
      student: req.user._id,
      status: 'approved'
    }).sort({ approvedAt: -1 });

    res.json({
      requests: docs.map(d => ({
        id: d._id,
        term: { season: d.term?.season, academicYear: d.term?.academicYear },
        approvedAt: d.approvedAt,
        currency: d.currency || 'EGP',
        totalCost: d.totalCost,
        response: d.response,
        courses: (d.courses || []).map(c => ({
          code: c.code,
          name: c.name,
          kind: c.kind, // 'new' or 'repeated'
          hours: c.hours,
          pricePerHour: c.pricePerHour,
          subtotal: c.subtotal ?? (Number(c.hours) || 0) * (Number(c.pricePerHour) || 0)
        }))
      }))
    });
  } catch (err) {
    next(err);
  }
});

export default router;

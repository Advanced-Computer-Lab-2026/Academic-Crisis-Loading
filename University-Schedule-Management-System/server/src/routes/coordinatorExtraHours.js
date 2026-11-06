import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { listExtraHoursRequests, getExtraHoursRequest } from '../controllers/coordinatorExtraHoursController.js';

// Req 84-86: coordinator-only, read-only view of extra-hours requests.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can view extra-hours requests' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/', listExtraHoursRequests); // req 84 (list) + 85 (studentId=) + 86 (advisor, decision, settlementOption, settlementStatus)
router.get('/:id', getExtraHoursRequest); // one request with all its details

export default router;

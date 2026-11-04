import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  listSubmittedPlans,
  searchSubmittedPlans
} from '../controllers/coordinatorGraduationPlanController.js';

// Req 111 (filter) and 112 (search): coordinator-only, read-only.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can view submitted graduation plans' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/search', searchSubmittedPlans); // req 112
router.get('/', listSubmittedPlans);         // req 111

export default router;
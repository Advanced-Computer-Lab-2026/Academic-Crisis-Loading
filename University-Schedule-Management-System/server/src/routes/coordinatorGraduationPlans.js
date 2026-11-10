import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  listSubmittedPlans,
  searchSubmittedPlans,
  getGraduationPlan,
  decideGraduationPlan
} from '../controllers/coordinatorGraduationPlanController.js';

// Req 111 (filter) and 112 (search): list and search. Req 113: open a plan and accept or reject it.
// Coordinator-only.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can view submitted graduation plans' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/search', searchSubmittedPlans);          // req 112
router.get('/', listSubmittedPlans);                  // req 111
router.get('/:id', getGraduationPlan);                // one plan: exit exam + completion check (after /search)
router.patch('/:id/decision', decideGraduationPlan);  // req 113: accept, or reject (returns it to the advisor as a draft)

export default router;
import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getMyAcceptedGraduationPlan } from '../controllers/studentGraduationPlanController.js';

const router = Router();
router.get('/mine', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, protect, getMyAcceptedGraduationPlan);

export default router;

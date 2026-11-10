import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getGraduationPlans } from '../controllers/graduationPlanController.js';

const router = Router();

// GET /api/graduation-plans  (advisor: own plans; coordinator: all submitted plans)
router.get('/', protect, getGraduationPlans);

export default router;
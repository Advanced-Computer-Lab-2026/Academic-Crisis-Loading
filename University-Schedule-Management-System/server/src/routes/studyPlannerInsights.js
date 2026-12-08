import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { insights } from '../services/studyPlannerInsights.js';
import { PlannerError } from '../services/studyPlannerService.js';

// GET /api/study-planner-insights?period=week|term (administrators and coordinators)
const router = Router();
const STAFF = ['administrator', 'coordinator'];

router.get('/', protect, async (req, res, next) => {
  try {
    if (!STAFF.includes(String(req.user?.role || '').toLowerCase())) {
      return res.status(403).json({ message: 'Only administrators can see Study Planner insights' });
    }
    res.set('Cache-Control', 'no-store');
    res.json(await insights({ period: req.query.period === 'term' ? 'term' : 'week' }));
  } catch (err) {
    if (err instanceof PlannerError) return res.status(err.status).json({ message: err.message });
    next(err);
  }
});

export default router;

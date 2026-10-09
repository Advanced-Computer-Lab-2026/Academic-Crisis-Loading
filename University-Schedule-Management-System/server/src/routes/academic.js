import { Router } from 'express';
import { getMandatoryCourses, getStudentPreferences } from '../controllers/academicController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/students/:id/mandatory-courses', getMandatoryCourses);
router.get('/students/:id/preferences', protect, (req, res, next) => {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (!['advisor', 'coordinator'].includes(role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators can view submitted preferences' });
  }
  next();
}, getStudentPreferences);

export default router;

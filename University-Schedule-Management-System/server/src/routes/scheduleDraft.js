import { Router } from 'express';
import { getStudentPreferencesForScheduleDraft } from '../controllers/scheduleDraftController.js';
import { protect } from '../middleware/authMiddleware.js';
import { addBachelorProject } from '../controllers/bachelorProjectController.js';

const router = Router();

// GET /api/schedule-draft/student-preferences/:studentId
// View an advising student's submitted scheduling preferences while creating/updating their draft schedule
router.get('/student-preferences/:studentId', protect, (req, res, next) => {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (!['advisor', 'coordinator'].includes(role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators can view scheduling preferences for schedule drafts' });
  }
  next();
}, getStudentPreferencesForScheduleDraft);

// POST /api/schedule-draft/:studentId/bachelor-project
// Add the bachelor project to an eligible advising student's draft schedule (Winter or Spring)
router.post('/:studentId/bachelor-project', protect, addBachelorProject);

export default router;  
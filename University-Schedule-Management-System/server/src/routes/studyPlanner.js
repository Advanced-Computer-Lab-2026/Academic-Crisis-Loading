import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  getOverview, getClassmates, getAvailability, getRooms, getSessions,
  createSession, acceptSession, declineSession, cancelSession, rebookSession, rescheduleSession
} from '../controllers/studyPlannerController.js';

const router = Router();

// The Study Planner is for students only (normal and advising).
const STUDENT_ROLES = ['normal_student', 'normal-student', 'advising_student', 'advising-student'];
router.use(protect, (req, res, next) => {
  if (!STUDENT_ROLES.includes(String(req.user?.role || '').toLowerCase())) {
    return res.status(403).json({ message: 'The Study Planner is available to students only' });
  }
  next();
});

router.get('/overview', getOverview);
router.get('/classmates', getClassmates);
router.get('/availability', getAvailability);
router.get('/rooms', getRooms);
router.get('/sessions', getSessions);
router.post('/sessions', createSession);
router.post('/sessions/:id/accept', acceptSession);
router.post('/sessions/:id/decline', declineSession);
router.post('/sessions/:id/cancel', cancelSession);
router.post('/sessions/:id/rebook', rebookSession);
router.patch('/sessions/:id', rescheduleSession);

export default router;

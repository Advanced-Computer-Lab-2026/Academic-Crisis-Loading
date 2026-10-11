import { Router } from 'express';
import { getWeeklySchedule } from '../controllers/weeklyScheduleController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/:studentId', protect, getWeeklySchedule);

export default router;

import { Router } from 'express';
import { getWeeklySchedule } from '../controllers/weeklyScheduleController.js';

const router = Router();

router.get('/:studentId', getWeeklySchedule);

export default router;
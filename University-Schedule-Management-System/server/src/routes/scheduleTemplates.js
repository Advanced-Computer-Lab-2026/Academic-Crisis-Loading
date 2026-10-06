import { Router } from 'express';
import { createStandardScheduleTemplate } from '../controllers/standardScheduleTemplateController.js';
import { scheduleTemplateAccess } from '../middleware/scheduleTemplateAccess.js';

const router = Router();

router.use(scheduleTemplateAccess);
router.post('/', createStandardScheduleTemplate);

export default router;

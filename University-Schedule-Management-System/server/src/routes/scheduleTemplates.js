import { Router } from 'express';
import { createStandardScheduleTemplate } from '../controllers/standardScheduleTemplateController.js';
import { scheduleTemplateAccess } from '../middleware/scheduleTemplateAccess.js';
import { updateStandardScheduleTemplate } from '../controllers/standardScheduleTemplateController.js';

const router = Router();

router.use(scheduleTemplateAccess);
router.post('/', createStandardScheduleTemplate);
router.patch(
  '/:academicYear/:term/:major/:semester/:studyGroup',
  updateStandardScheduleTemplate
);
export default router;

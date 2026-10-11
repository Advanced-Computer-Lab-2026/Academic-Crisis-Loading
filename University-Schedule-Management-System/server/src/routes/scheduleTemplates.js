import { Router } from 'express';
import {
  createStandardScheduleTemplate,
  updateStandardScheduleTemplate,
  listAvailableOfferingSlots,
  listStandardScheduleTemplates
} from '../controllers/standardScheduleTemplateController.js';
import { scheduleTemplateAccess } from '../middleware/scheduleTemplateAccess.js';
import { protect } from '../middleware/authMiddleware.js';
 
const router = Router();
 
router.use(protect, scheduleTemplateAccess);
// Templates are built only from published course offerings.
router.get('/', listStandardScheduleTemplates);
router.get('/available-offerings', listAvailableOfferingSlots);
router.post('/', createStandardScheduleTemplate);
router.patch(
  '/:academicYear/:term/:major/:semester/:studyGroup',
  updateStandardScheduleTemplate
);
export default router;
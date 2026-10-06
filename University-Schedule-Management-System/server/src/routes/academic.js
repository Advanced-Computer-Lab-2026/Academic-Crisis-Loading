import { Router } from 'express';
import { getMandatoryCourses, getStudentPreferences } from '../controllers/academicController.js';

const router = Router();

router.get('/students/:id/mandatory-courses', getMandatoryCourses);
router.get('/students/:id/preferences', getStudentPreferences);

export default router;

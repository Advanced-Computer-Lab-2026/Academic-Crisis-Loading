import { Router } from 'express';
import { getAdvisingStudents, getStudentDetails } from '../controllers/advisorController.js';

const router = Router();

router.get('/students', getAdvisingStudents);
router.get('/students/:id', getStudentDetails);

export default router;

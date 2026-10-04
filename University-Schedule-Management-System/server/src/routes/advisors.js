import { Router } from 'express';
import { getAdvisingStudents } from '../controllers/advisorController.js';

const router = Router();

router.get('/students', getAdvisingStudents);

export default router;

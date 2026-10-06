import { Router } from 'express';
import { getInstructors, getInstructor } from '../controllers/instructorController.js';

const router = Router();

router.get('/', getInstructors);
router.get('/:id', getInstructor);

export default router;
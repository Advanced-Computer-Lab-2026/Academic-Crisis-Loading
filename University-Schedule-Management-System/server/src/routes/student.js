import express from 'express';
import { authorize } from '../middleware/studentauth.js';import { getAllStudents, getStudentById } from '../controllers/studentController.js';
import { assignStudyGroup } from '../controllers/scheduleassignmentController.js';

const router = express.Router();

router.get('/', getAllStudents);
router.get('/:id', getStudentById);
router.patch('/:id/study-group', assignStudyGroup);

export default router;
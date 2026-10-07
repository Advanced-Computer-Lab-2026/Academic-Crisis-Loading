import express from 'express';
import { authorize } from '../middleware/studentauth.js';
import { getAllStudents, getStudentById } from '../controllers/studentController.js';
import { assignStudyGroup } from '../controllers/scheduleassignmentController.js';

const router = express.Router();

router.get('/', authorize('coordinator', 'administrator'), getAllStudents);
router.get('/:id', authorize('coordinator', 'administrator'), getStudentById);
router.patch('/:id/study-group', authorize('coordinator'), assignStudyGroup);

export default router;

import { Router } from 'express';
import {
  getMyRegisteredCourses,
  getRegisteredCourseDetails
} from '../controllers/registeredCoursesController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/', protect, getMyRegisteredCourses);
router.get('/:courseId', protect, getRegisteredCourseDetails);

export default router;
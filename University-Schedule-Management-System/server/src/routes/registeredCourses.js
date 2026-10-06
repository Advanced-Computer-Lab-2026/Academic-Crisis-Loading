import { Router } from 'express';
import {
  getMyRegisteredCourses,
  getRegisteredCourseDetails
} from '../controllers/registeredCoursesController.js';

const router = Router();

router.get('/', getMyRegisteredCourses);
router.get('/:courseId', getRegisteredCourseDetails);

export default router;
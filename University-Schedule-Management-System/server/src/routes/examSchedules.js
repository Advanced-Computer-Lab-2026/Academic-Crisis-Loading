import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  deleteSchedule, generateSchedule, getExamOptions, getMyExams, getOverview, getSchedule,
  listSchedules, moveExam, publishSchedule
} from '../controllers/examScheduleController.js';

const router = Router();
const roleOf = (req) => String(req.user?.role || '').toLowerCase().replace(/_/g, '-');
const allow = (...roles) => (req, res, next) => (roles.includes(roleOf(req))
  ? next()
  : res.status(403).json({ message: 'You do not have access to exam scheduling.' }));

const staff = allow('coordinator', 'administrator');
const student = allow('normal-student', 'advising-student');

router.use(protect);
router.get('/me', student, getMyExams);
router.get('/overview', staff, getOverview);
router.get('/', staff, listSchedules);
router.post('/', staff, generateSchedule);
router.get('/:id', staff, getSchedule);
router.get('/:id/exams/:courseId/options', staff, getExamOptions);
router.patch('/:id/exams/:courseId', staff, moveExam);
router.post('/:id/publish', staff, publishSchedule);
router.delete('/:id', staff, deleteSchedule);

export default router;

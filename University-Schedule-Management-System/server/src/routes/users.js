import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  getAllUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  getAssignedAdvisor,
  getAcademicHistory,
  downloadAcademicHistoryPdf,
  getMySchedulingPreferences,
  upsertMySchedulingPreferences
} from '../controllers/userController.js';

const router = Router();

// Account management is staff-only; there is no public sign-up.
router.use(authenticate, requireRole('administrator'));

router.get('/', getAllUsers);
router.get('/me/scheduling-preferences', getMySchedulingPreferences);
router.put('/me/scheduling-preferences', upsertMySchedulingPreferences);
router.get('/:id/advisor', getAssignedAdvisor);
router.get('/:id/academic-history/pdf', downloadAcademicHistoryPdf);
router.get('/:id/academic-history', getAcademicHistory);
router.get('/:id', getUser);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;

import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  getAllUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  setUserActive,
  getAssignedAdvisor,
  getAcademicHistory,
  downloadAcademicHistoryPdf,
  getMySchedulingPreferences,
  upsertMySchedulingPreferences
} from '../controllers/userController.js';

const router = Router();

router.get('/', getAllUsers);
router.get('/me/scheduling-preferences', protect, getMySchedulingPreferences);
router.put('/me/scheduling-preferences', protect, upsertMySchedulingPreferences);
router.get('/:id/advisor', getAssignedAdvisor);
router.get('/:id/academic-history/pdf', protect, downloadAcademicHistoryPdf);
router.get('/:id/academic-history', protect, getAcademicHistory);
router.get('/:id', getUser);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.patch('/:id/active', setUserActive);
router.delete('/:id', deleteUser);

export default router;
import { Router } from 'express';
import {
  getAllUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  getAssignedAdvisor,
  getAcademicHistory,
  downloadAcademicHistoryPdf
} from '../controllers/userController.js';

const router = Router();

router.get('/', getAllUsers);
router.get('/:id/advisor', getAssignedAdvisor);
router.get('/:id/academic-history/pdf', downloadAcademicHistoryPdf);
router.get('/:id/academic-history', getAcademicHistory);
router.get('/:id', getUser);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;

import { Router } from 'express';
import {
  getAllUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  getAssignedAdvisor
} from '../controllers/userController.js';

const router = Router();

router.get('/', getAllUsers);
router.get('/:id/advisor', getAssignedAdvisor);
router.get('/:id', getUser);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;

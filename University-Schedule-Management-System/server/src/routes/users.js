import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  getAllUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser
} from '../controllers/userController.js';

const router = Router();

// Account management is staff-only; there is no public sign-up.
router.use(authenticate, requireRole('administrator'));

router.get('/', getAllUsers);
router.get('/:id', getUser);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;

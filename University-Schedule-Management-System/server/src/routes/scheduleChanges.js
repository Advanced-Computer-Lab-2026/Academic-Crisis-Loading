import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  createScheduleChangeRequest,
  getMyScheduleChangeRequests,
  withdrawScheduleChangeRequest
} from '../controllers/scheduleChangeController.js';

const router = Router();

router.get('/me', protect, getMyScheduleChangeRequests);
router.post('/', protect, createScheduleChangeRequest);
router.post('/:requestId/withdraw', protect, withdrawScheduleChangeRequest);

export default router;

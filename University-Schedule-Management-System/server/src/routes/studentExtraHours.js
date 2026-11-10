import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getMyApprovedExtraHoursRequests } from '../controllers/studentExtraHoursController.js';

const router = Router();

router.get('/me', protect, getMyApprovedExtraHoursRequests);

export default router;

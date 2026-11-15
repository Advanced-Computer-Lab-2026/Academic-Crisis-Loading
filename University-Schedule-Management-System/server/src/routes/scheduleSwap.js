import { Router } from 'express';
import {
  getEligibleSwapGroups,
  getMySwapSchedule,
  submitSwapRequest,
  getOpenSwapRequests,
  completeSwapRequest,
  getMySwapRequests,
  withdrawSwapRequest
} from '../controllers/scheduleSwapController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/groups', protect, getEligibleSwapGroups);

// whole-schedule swap requests (normal students only)
router.get('/my-schedule', protect, getMySwapSchedule);
router.post('/requests', protect, submitSwapRequest);
router.get('/requests/open', protect, getOpenSwapRequests);
router.get('/requests/mine', protect, getMySwapRequests);
router.post('/requests/:id/complete', protect, completeSwapRequest);
router.patch('/requests/:id/withdraw', protect, withdrawSwapRequest);

export default router;
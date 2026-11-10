
import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';

import {
  getSlotChangeRequests,
  getSlotChangeRequestDetails,
  decideSlotChangeRequest
} from '../controllers/advisingSlotChangeController.js';

const router = Router();

// Advisor / Coordinator: list, search and filter requests.
router.get('/', protect, getSlotChangeRequests);

// Advisor / Coordinator: view request details.
router.get('/:requestId', protect, getSlotChangeRequestDetails);

// Advisor / Coordinator: approve or reject.
router.patch('/:requestId/decision', protect, decideSlotChangeRequest);

export default router;

import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getAdvisingSummaries } from '../controllers/advisingSummaryController.js';

const router = Router();

// GET /api/advising-summary?search=...
router.get('/', protect, getAdvisingSummaries);

export default router;
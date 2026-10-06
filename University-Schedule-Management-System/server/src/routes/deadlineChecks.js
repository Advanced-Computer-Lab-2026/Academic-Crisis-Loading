import { Router } from 'express';
import { requireBeforeDeadline } from '../middleware/deadlines.js';

// Placeholder routes that show the deadline blocking working.
// Replace the handlers with the real advising / schedule-swap logic later.
const router = Router();

// POST /api/deadline-checks/advising   body: { "termId": "<id>" }
router.post('/advising', requireBeforeDeadline('advisingDeadline'), (req, res) => {
  res.json({ message: 'Allowed: advising deadline has not passed' });
});

// POST /api/deadline-checks/swap   body: { "termId": "<id>" }
router.post('/swap', requireBeforeDeadline('swapDeadline'), (req, res) => {
  res.json({ message: 'Allowed: swap deadline has not passed' });
});

export default router;
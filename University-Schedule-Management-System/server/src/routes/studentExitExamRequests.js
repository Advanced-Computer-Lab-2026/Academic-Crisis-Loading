import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getMyExitExamRequests } from '../controllers/studentExitExamController.js';

const router = Router();
router.get('/mine', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, protect, getMyExitExamRequests);

export default router;

import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getPendingWork } from '../controllers/coordinatorPendingWorkController.js';

// Req 122: coordinator-only, read-only pending-work dashboard.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can view the pending-work dashboard' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/', getPendingWork); // req 122

export default router;
import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  listRemovalRequests,
  getRemovalRequest,
  decideRemovalRequest
} from '../controllers/coordinatorRemovalRequestController.js';

// Req 65-69: coordinator-only view of mandatory-course removal requests, and approve/reject.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can use mandatory-course removal requests' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/', listRemovalRequests);              // req 65 (list) + 66 (q=) + 67 (status, advisor, dates)
router.get('/:id', getRemovalRequest);             // req 68 (details)
router.patch('/:id/decision', decideRemovalRequest); // req 69 (approve / reject)

export default router;
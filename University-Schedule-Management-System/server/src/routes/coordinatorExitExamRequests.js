import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { listExitExamRequests, getExitExamRequest, decideExitExamRequest } from '../controllers/coordinatorExitExamController.js';

// Req 109: coordinator-only. Approve or reject an exit-exam request, with a response note.
const router = Router();

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can use exit-exam requests' });
  }
  next();
}

router.use(protect, coordinatorOnly);

router.get('/', listExitExamRequests);                  // list + search (q=) + filter (status=)
router.get('/:id', getExitExamRequest);                 // one request, with hints
router.patch('/:id/decision', decideExitExamRequest);   // req 109: approve or reject, with a note

export default router;
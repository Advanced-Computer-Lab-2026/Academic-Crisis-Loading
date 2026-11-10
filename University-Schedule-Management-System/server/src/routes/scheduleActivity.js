import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { coordinatorOrAdministratorAccess } from '../middleware/financeAccess.js';
import { listActivity, exportActivity } from '../controllers/scheduleActivityController.js';

const router = Router();

router.use(protect, coordinatorOrAdministratorAccess);
router.get('/export', exportActivity);
router.get('/', listActivity);

export default router;

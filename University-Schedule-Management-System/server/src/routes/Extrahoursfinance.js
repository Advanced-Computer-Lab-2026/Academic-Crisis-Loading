import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { coordinatorOrAdministratorAccess } from '../middleware/Financeaccess.js';
import { listRecords, getRecord, exportRecords } from '../controllers/Extrahoursfinancecontroller.js';

const router = Router();

router.use(protect, coordinatorOrAdministratorAccess);

// '/export' must stay above '/:id' or Express will treat "export" as an id.
router.get('/export', exportRecords);
router.get('/', listRecords);
router.get('/:id', getRecord);

export default router;
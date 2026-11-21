import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { coordinatorOrAdministratorAccess } from '../middleware/financeAccess.js';
import { listRecords, getRecord, exportRecords } from '../controllers/extraHoursFinanceController.js';
import { reverseRecord, cancelSettledRequest } from '../controllers/extraHoursReversalController.js';

const router = Router();

router.use(protect, coordinatorOrAdministratorAccess);

// '/export' must stay above '/:id' or Express will treat "export" as an id.
router.get('/export', exportRecords);
router.get('/', listRecords);
router.post('/requests/:id/cancel', cancelSettledRequest);
router.get('/:id', getRecord);
router.post('/:id/reversal', reverseRecord); // req 102: refund a paid charge / cancel a deferred one

export default router;

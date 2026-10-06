import { Router } from 'express';
import { getEligibleSwapGroups } from '../controllers/scheduleSwapController.js';

const router = Router();

router.get('/groups', getEligibleSwapGroups);

export default router;
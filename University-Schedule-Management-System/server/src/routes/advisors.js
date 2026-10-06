import { Router } from 'express';
import { lookupAdvisor, addAdvisor } from '../controllers/advisorController.js';
import { advisorAccess } from '../middleware/advisorAccess.js';

const router = Router();

router.use(advisorAccess);
router.get('/lookup', lookupAdvisor);
router.post('/', addAdvisor);

export default router;

import { Router } from 'express';
import { removeAdvisor } from '../controllers/advisorController.js';

const router = Router();

router.delete('/', removeAdvisor);

export default router;

import { Router } from 'express';
import { createTerm, getAllTerms, getTerm, updateTerm } from '../controllers/termController.js';

const router = Router();
router.get('/', getAllTerms);
router.get('/:id', getTerm);
router.post('/', createTerm);
router.patch('/:id', updateTerm);
export default router;
import { Router } from 'express';
import { lookupAdvisor, addAdvisor } from '../controllers/advisorController.js';
import { advisorAccess } from '../middleware/advisorAccess.js';
import { getAdvisorAssignment, assignAdvisor, searchAdvisingStudents } from '../controllers/advisorAssignmentController.js';
import { removeAdvisor } from '../controllers/advisorController.js';

const router = Router();

router.use(advisorAccess);
router.get('/lookup', lookupAdvisor);
router.post('/', addAdvisor);
router.get('/assignments', getAdvisorAssignment);
router.post('/assignments', assignAdvisor);
router.patch('/assignments', assignAdvisor);
router.get('/students/search', searchAdvisingStudents);
router.delete('/', removeAdvisor);

export default router;

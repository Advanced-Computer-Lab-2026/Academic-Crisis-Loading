import { Router } from 'express';
import { getAdvisingStudents, getStudentDetails, lookupAdvisor, addAdvisor, removeAdvisor } from '../controllers/advisorController.js';
import { advisorAccess } from '../middleware/advisorAccess.js';
import { getAdvisorAssignment, assignAdvisor, searchAdvisingStudents } from '../controllers/advisorAssignmentController.js';

const router = Router();

// GET /students handles the listing, filtering, and our updated search logic
router.get('/students', getAdvisingStudents);

// Apply advisor access middleware for the remaining routes
router.use(advisorAccess);

router.get('/lookup', lookupAdvisor);
router.post('/', addAdvisor);
router.get('/assignments', getAdvisorAssignment);
router.post('/assignments', assignAdvisor);
router.patch('/assignments', assignAdvisor);
router.delete('/', removeAdvisor);

// Ensure static paths like /search are defined BEFORE parameterized paths like /:id
router.get('/students/search', searchAdvisingStudents);

// CRITICAL FIX: Moved /students/:id to the very end of the router stack
router.get('/students/:id', getStudentDetails);

export default router;
import { GraduationPlan, AdvisorRequest } from '../models/AdvisorRequest.js';
import slotChangeRequests from './slotChangeRequests.js';
import advisorSprint2 from './advisorSprint2.js';
import { Router } from 'express';
import { getAdvisingStudents, getStudentDetails, lookupAdvisor, addAdvisor, removeAdvisor } from '../controllers/advisorController.js';
import { protect } from '../middleware/authMiddleware.js';
import { advisorOrCoordinatorAccess } from '../middleware/advisorAccess.js';
import { getAdvisorAssignment, assignAdvisor, searchAdvisingStudents } from '../controllers/advisorAssignmentController.js';

const router = Router();
router.use('/slot-change-requests', slotChangeRequests);
router.use('/students/:studentId/sprint2', advisorSprint2);

function coordinatorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'coordinator') {
    return res.status(403).json({ message: 'Only coordinators can manage advisor membership' });
  }
  next();
}

router.get('/graduation-plans', protect, coordinatorOnly, async (req,res,next) => {
  try { res.json({plans: await GraduationPlan.find({status: {$ne: 'draft'}}).sort({submittedAt:-1})}); } catch(e) { next(e); }
});
router.get('/requests', protect, coordinatorOnly, async (req,res,next) => {
  try { res.json({requests: await AdvisorRequest.find().sort({createdAt:-1})}); } catch(e) { next(e); }
});

// GET /students handles the listing, filtering, and our updated search logic
router.get('/students', protect, advisorOrCoordinatorAccess, getAdvisingStudents);

router.get('/lookup', protect, coordinatorOnly, lookupAdvisor);
router.post('/', protect, coordinatorOnly, addAdvisor);
router.get('/assignments', protect, coordinatorOnly, getAdvisorAssignment);
router.post('/assignments', protect, coordinatorOnly, assignAdvisor);
router.patch('/assignments', protect, coordinatorOnly, assignAdvisor);
router.delete('/', protect, coordinatorOnly, removeAdvisor);

// Ensure static paths like /search are defined BEFORE parameterized paths like /:id
router.get('/students/search', protect, coordinatorOnly, searchAdvisingStudents);

// CRITICAL FIX: Moved /students/:id to the very end of the router stack
router.get('/students/:id', protect, advisorOrCoordinatorAccess, getStudentDetails);

export default router;

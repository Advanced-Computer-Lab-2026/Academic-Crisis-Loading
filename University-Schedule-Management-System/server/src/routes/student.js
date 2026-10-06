import express from 'express';
import { authorize } from '../middleware/studentauth.js';
import { getAllStudents, getStudentById } from '../controllers/studentController.js';
 
const router = express.Router();
 

router.get('/', authorize('coordinator', 'administrator'), getAllStudents);
 
router.get('/:id', authorize('coordinator', 'administrator'), getStudentById);
 
export default router;
 
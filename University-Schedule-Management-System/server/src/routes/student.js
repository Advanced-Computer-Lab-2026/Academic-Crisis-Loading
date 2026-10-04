import express from 'express';
import { authorize } from '../middleware/studentauth.js';
import { getAllStudents } from '../controllers/studentController.js';

const router = express.Router();

router.get('/', authorize('coordinator', 'administrator'), getAllStudents);


export default router;
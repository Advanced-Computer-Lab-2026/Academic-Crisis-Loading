import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import * as scheduleController from '../controllers/scheduleController.js';

const router = express.Router();

// Protected Schedule Endpoint (Req 31 & Req 49)
router.get('/processed', protect, scheduleController.getProcessedSchedule);

export default router;
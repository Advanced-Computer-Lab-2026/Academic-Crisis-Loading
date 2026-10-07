import { Router } from 'express';
import {
  getMyNotifications,
  markAsRead,
  markAllAsRead
} from '../controllers/notificationController.js';

const router = Router();

router.get('/', getMyNotifications);
router.patch('/read-all', markAllAsRead); // must be before '/:id/read'
router.patch('/:id/read', markAsRead);

export default router;
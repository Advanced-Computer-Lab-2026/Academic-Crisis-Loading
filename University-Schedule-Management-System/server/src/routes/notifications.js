import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import mongoose from 'mongoose';
import {
  getMyNotifications,
  markAsRead,
  markAllAsRead
} from '../controllers/notificationController.js';

const router = Router();

router.use(protect, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.user?.id)) return res.status(401).json({ message: 'Please sign in again.' });
    const user = await User.findById(req.user.id).select('_id isActive').lean();
    if (!user || user.isActive === false) return res.status(401).json({ message: 'Invalid or inactive account.' });
    res.set('Cache-Control', 'no-store');
    req.notificationUserId = user._id;
    next();
  } catch (error) { next(error); }
});

router.get('/', getMyNotifications);
router.patch('/read-all', markAllAsRead); // must be before '/:id/read'
router.patch('/:id/read', markAsRead);

export default router;
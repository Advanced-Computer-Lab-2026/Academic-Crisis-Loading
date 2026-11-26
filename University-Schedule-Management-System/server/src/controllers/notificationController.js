import Joi from 'joi';
import { Notification } from '../models/Notification.js';
import { Term } from '../models/Term.js';

const notificationIdSchema = Joi.string().hex().length(24).required();
const ADVISING_DEADLINE_REMINDER = 'advising-deadline-reminder';

function publicNotification(n) {
  return {
    id: n._id.toString(),
    type: n.type,
    title: n.title,
    message: n.message,
    isRead: n.isRead,
    readAt: n.readAt,
    createdAt: n.createdAt
  };
}

// GET /api/notifications?unread=true
export async function getMyNotifications(req, res, next) {
  try {
    const userId = req.notificationUserId;

    const onlyUnread = req.query.unread === 'true';
    const filter = { recipient: userId };
    if (onlyUnread) filter.isRead = false;

    const expiredTerms = await Term.find({ advisingDeadline: { $lte: new Date() } }).select('_id').lean();
    if (expiredTerms.length) {
      await Notification.deleteMany({
        recipient: userId,
        type: ADVISING_DEADLINE_REMINDER,
        refKey: { $in: expiredTerms.map((term) => String(term._id)) }
      });
    }

    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }),
      Notification.countDocuments({ recipient: userId, isRead: false })
    ]);

    const body = { unreadCount, notifications: notifications.map(publicNotification) };
    if (notifications.length === 0) {
      body.message = onlyUnread ? 'You have no unread notifications' : 'You have no notifications';
    }
    res.json(body);
  } catch (err) { next(err); }
}

// PATCH /api/notifications/:id/read
export async function markAsRead(req, res, next) {
  try {
    const userId = req.notificationUserId;

    const { error: idError } = notificationIdSchema.validate(req.params.id);
    if (idError) return res.status(400).json({ message: 'Invalid notification id' });

    // recipient in the filter makes sure users can only touch their own notifications
    const doc = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: userId },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ message: 'Notification not found' });

    res.json({ notification: publicNotification(doc) });
  } catch (err) { next(err); }
}

// PATCH /api/notifications/read-all
export async function markAllAsRead(req, res, next) {
  try {
    const userId = req.notificationUserId;

    const result = await Notification.updateMany(
      { recipient: userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ updated: result.modifiedCount });
  } catch (err) { next(err); }
}
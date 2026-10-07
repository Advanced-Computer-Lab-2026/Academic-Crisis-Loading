import Joi from 'joi';
import { Notification } from '../models/Notification.js';

const userIdSchema = Joi.string().hex().length(24).required();
const notificationIdSchema = Joi.string().hex().length(24).required();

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

// GET /api/notifications?userId=...&unread=true
export async function getMyNotifications(req, res, next) {
  try {
    const { error, value: userId } = userIdSchema.validate(req.query.userId);
    if (error) return res.status(400).json({ message: 'userId is required' });

    const onlyUnread = req.query.unread === 'true';
    const filter = { recipient: userId };
    if (onlyUnread) filter.isRead = false;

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

// PATCH /api/notifications/:id/read   body: { userId }
export async function markAsRead(req, res, next) {
  try {
    const { error, value: userId } = userIdSchema.validate(req.body.userId);
    if (error) return res.status(400).json({ message: 'userId is required' });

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

// PATCH /api/notifications/read-all   body: { userId }
export async function markAllAsRead(req, res, next) {
  try {
    const { error, value: userId } = userIdSchema.validate(req.body.userId);
    if (error) return res.status(400).json({ message: 'userId is required' });

    const result = await Notification.updateMany(
      { recipient: userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ updated: result.modifiedCount });
  } catch (err) { next(err); }
}
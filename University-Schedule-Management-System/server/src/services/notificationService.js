import { Notification } from '../models/Notification.js';

// Call this from any feature that should notify someone.
export async function notifyUser(recipientId, { type, title, message }) {
  return Notification.create({ recipient: recipientId, type, title, message });
}

export async function notifyMany(recipientIds, payload) {
  return Notification.insertMany(
    recipientIds.map((id) => ({ recipient: id, ...payload }))
  );
}
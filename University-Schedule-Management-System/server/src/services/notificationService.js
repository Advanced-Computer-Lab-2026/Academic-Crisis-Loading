import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';

// Call this from any feature that should notify someone.
export async function notifyUser(recipientId, { type, title, message }) {
  return Notification.create({ recipient: recipientId, type, title, message });
}

export async function notifyMany(recipientIds, payload) {
  return Notification.insertMany(
    recipientIds.map((id) => ({ recipient: id, ...payload }))
  );
}

// ---- Coordinator notifications ----

export const COORDINATOR_NOTIFICATION_TYPES = {
  GRADUATION_PLAN: 'graduation-plan-submitted',
  EXIT_EXAM: 'exit-exam-request',
  MANDATORY_REMOVAL: 'mandatory-removal-request',
  EXTRA_HOURS: 'extra-hours-request',
  FINANCIAL_REVERSAL: 'financial-reversal-request'
};

// Sends the same notification to every active coordinator.
// excludeIds: users who should not be notified (e.g. the coordinator who did the action).
// Never throws: a notification failure must not break the main request.
export async function notifyCoordinators(payload, { excludeIds = [] } = {}) {
  try {
    const exclude = excludeIds.filter(Boolean);
    const coordinators = await User.find({
      role: 'coordinator',
      isActive: { $ne: false },
      _id: { $nin: exclude }
    })
      .select('_id')
      .lean();
    if (coordinators.length === 0) return [];
    return await notifyMany(coordinators.map((c) => c._id), payload);
  } catch (err) {
    console.error('notifyCoordinators failed:', err);
    return [];
  }
}
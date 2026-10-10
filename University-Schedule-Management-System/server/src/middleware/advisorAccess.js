import { User } from '../models/User.js';

// Must run after authentication (it relies on req.user)
export async function advisorAccess(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ message: 'Authentication required' });
  if (String(user.role || '').replace(/_/g, '-') !== 'advisor') {
    return res.status(403).json({ message: 'Access denied' });
  }

  const advisor = await User.findById(user.id || user._id).select('role isAdvisingAdvisor isActive');
  if (!advisor || advisor.isActive === false || advisor.role !== 'advisor') {
    return res.status(403).json({ message: 'Access denied' });
  }
  if (advisor.isAdvisingAdvisor !== true) {
    return res.status(403).json({ message: 'You are not part of the advising system' });
  }
  next();
}

// For the Advisor / Coordinator requirements (mandatory courses, scheduling preferences)
export function advisorOrCoordinatorAccess(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ message: 'Authentication required' });
  if (String(user.role || '').replace(/_/g, '-') === 'coordinator') return next();
  return advisorAccess(req, res, next);
}

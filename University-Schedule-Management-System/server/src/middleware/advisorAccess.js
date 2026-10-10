// Must run after authenticate (it relies on req.user)
export function advisorAccess(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ message: 'Authentication required' });
  if (user.role !== 'advisor') return res.status(403).json({ message: 'Access denied' });
  if (user.isAdvisingAdvisor !== true) {
    return res.status(403).json({ message: 'You are not part of the advising system' });
  }
  next();
}

// For the Advisor / Coordinator requirements (mandatory courses, scheduling preferences)
export function advisorOrCoordinatorAccess(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ message: 'Authentication required' });
  if (user.role === 'coordinator') return next();
  return advisorAccess(req, res, next);
}
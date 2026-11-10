import { User } from '../models/User.js';

// Run after `protect`. Only active Coordinators and Administrators may continue.
export async function coordinatorOrAdministratorAccess(req, res, next) {
  try {
    if (!req.user) return res.status(401).json({ message: 'Authentication required' });
    const account = await User.findById(req.user.id).select('role isActive name fullName email');
    const role = String(account?.role || '').replace(/_/g, '-');
    if (!account || account.isActive === false || !['coordinator', 'administrator'].includes(role)) {
      return res.status(403).json({ message: 'Only the Coordinator or Administrator can access financial records' });
    }
    req.staff = {
      id: String(account._id || req.user.id),
      name: account.fullName || account.name || null,
      email: account.email || null,
      role
    };
    next();
  } catch (err) {
    next(err);
  }
}

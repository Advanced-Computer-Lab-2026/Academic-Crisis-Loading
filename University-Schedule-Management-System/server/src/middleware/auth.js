import { createHash } from 'node:crypto';
import { Session } from '../models/Session.js';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function authenticate(req, res, next) {
  try {
    const authorization = req.get('Authorization') || '';
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    if (!match) return res.status(401).json({ message: 'Authentication required' });

    // Check expiration explicitly: MongoDB TTL deletion can be delayed.
    const session = await Session.findOne({
      tokenHash: hashToken(match[1]),
      expiresAt: { $gt: new Date() }
    }).populate('user');
    if (!session || !session.user || session.user.isActive !== true) {
      return res.status(401).json({ message: 'Invalid or expired session' });
    }

    req.user = session.user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  };
}

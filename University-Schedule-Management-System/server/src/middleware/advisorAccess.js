import { authenticate, requireRole } from './auth.js';

const coordinatorOnly = requireRole('coordinator');

export function advisorAccess(req, res, next) {
  const localRequest = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    .includes(req.socket.remoteAddress);

  // Explicit local test mode assumes a Coordinator without creating a session.
  if (process.env.ADVISOR_TEST_MODE === 'true'
    && process.env.NODE_ENV !== 'production' && localRequest) {
    req.user = { role: 'coordinator' };
    return next();
  }

  authenticate(req, res, err => {
    if (err) return next(err);
    coordinatorOnly(req, res, next);
  });
}

import { authenticate, requireRole } from './auth.js';

export function scheduleTemplateAccess(req, res, next) {
  const localRequest = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    .includes(req.socket.remoteAddress);
  if (process.env.SCHEDULE_TEMPLATE_TEST_MODE === 'true'
    && process.env.NODE_ENV !== 'production' && localRequest) {
    req.user = { role: 'coordinator', _id: null };
    req.scheduleTemplateTestMode = true;
    return next();
  }

  authenticate(req, res, err => {
    if (err) return next(err);
    requireRole('coordinator')(req, res, next);
  });
}

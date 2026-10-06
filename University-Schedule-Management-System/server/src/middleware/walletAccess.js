import { authenticate } from './auth.js';

export function walletAccess(req, res, next) {
  const localRequest = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    .includes(req.socket.remoteAddress);
  if (process.env.WALLET_TEST_MODE === 'true'
    && process.env.NODE_ENV !== 'production' && localRequest) {
    req.walletTestMode = true;
    return next();
  }

  authenticate(req, res, err => {
    if (err) return next(err);
    if (!['advising-student', 'advising_student'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Only advising students may view their wallet' });
    }
    next();
  });
}

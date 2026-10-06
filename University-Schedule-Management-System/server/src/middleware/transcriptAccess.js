import { authenticate } from './auth.js';

export function transcriptAccess(req, res, next) {
  const localRequest = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    .includes(req.socket.remoteAddress);
  const testRoles = ['advising-student', 'advising_student', 'advisor', 'coordinator'];
  if (process.env.TRANSCRIPT_TEST_MODE === 'true'
    && process.env.NODE_ENV !== 'production' && localRequest) {
    const { testRole, studentId } = req.query;
    if (!testRoles.includes(testRole) || !/^[a-f\d]{24}$/i.test(studentId || '')) {
      return res.status(400).json({
        message: 'Local transcript test mode requires testRole and a 24-character studentId'
      });
    }
    req.user = { role: testRole, _id: studentId };
    req.transcriptTestMode = true;
    return next();
  }

  authenticate(req, res, err => {
    if (err) return next(err);
    if (!['advising-student', 'advising_student', 'advisor', 'coordinator'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Only Advising Students, Advisors, and Coordinators may view transcripts' });
    }
    next();
  });
}

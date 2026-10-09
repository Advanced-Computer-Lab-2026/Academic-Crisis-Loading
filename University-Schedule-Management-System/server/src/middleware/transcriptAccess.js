import { protect } from './authMiddleware.js';

function normalizedRole(role) {
  return String(role || '').replace(/_/g, '-');
}

export function transcriptAccess(req, res, next) {
  protect(req, res, () => {
    const role = normalizedRole(req.user?.role);
    if (!['advising-student', 'advisor', 'coordinator'].includes(role)) {
      return res.status(403).json({ message: 'You are not authorized to view transcripts' });
    }
    req.transcriptRole = role;
    next();
  });
}

export function staffTranscriptAccess(req, res, next) {
  if (!['advisor', 'coordinator'].includes(req.transcriptRole)) {
    return res.status(403).json({ message: 'Only advisors and coordinators can view all transcripts' });
  }
  next();
}

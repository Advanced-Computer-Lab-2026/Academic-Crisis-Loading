import { Term } from '../models/Term.js';

// Use as middleware on any route that must stop working after a term deadline.
// field: 'advisingDeadline' | 'swapDeadline'
// Reads the term id from req.body.termId, req.query.termId or req.params.termId.
// Example: router.post('/advising/submit', requireBeforeDeadline('advisingDeadline'), handler);
export function requireBeforeDeadline(field) {
  return async (req, res, next) => {
    try {
      const termId = req.body?.termId || req.query.termId || req.params.termId;
      if (!termId) return res.status(400).json({ message: 'termId is required' });

      const term = await Term.findById(termId);
      if (!term) return res.status(404).json({ message: 'Term not found' });

      if (new Date() > term[field]) {
        return res.status(403).json({ message: `The ${field} for this term has passed` });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
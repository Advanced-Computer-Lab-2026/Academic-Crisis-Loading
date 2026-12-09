import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import { AdvisorHours } from '../models/AdvisorHours.js';

const router = Router();
const DEFAULTS = { openDays: [0, 2, 3], from: '12:00', to: '15:00' };
const TIME = /^([01]\d|2[0-3]):(00|30)$/;
const LATEST_END = '17:00'; // nothing may run past 5 PM

// An advisor gets their own hours; a student gets their advisor's.
router.get('/mine', protect, async (req, res, next) => {
  try {
    const me = await User.findById(req.user.id).select('role assignedAdvisor advisor').lean();
    if (!me) return res.status(401).json({ message: 'Not signed in.' });
    const advisorId = me.role === 'advisor' ? me._id : (me.assignedAdvisor || me.advisor);
    const doc = advisorId ? await AdvisorHours.findOne({ advisor: advisorId }).lean() : null;
    res.json({ openDays: doc?.openDays ?? DEFAULTS.openDays, from: doc?.from ?? DEFAULTS.from, to: doc?.to ?? DEFAULTS.to });
  } catch (e) { next(e); }
});

router.put('/mine', protect, async (req, res, next) => {
  try {
    const me = await User.findById(req.user.id).select('role').lean();
    if (!me || me.role !== 'advisor') return res.status(403).json({ message: 'Only advisors can change office hours.' });
    const openDays = [...new Set((req.body?.openDays || []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 4).sort();
    const { from, to } = req.body || {};
    if (!openDays.length) return res.status(400).json({ message: 'Pick at least one day (Sunday to Thursday).' });
    if (!TIME.test(from || '') || !TIME.test(to || '')) return res.status(400).json({ message: 'Times must be on the hour or half hour.' });
    if (from < '09:00' || to > LATEST_END) return res.status(400).json({ message: 'Office hours must be between 09:00 and 17:00.' });
    if (from >= to) return res.status(400).json({ message: 'The start must be before the end.' });
    const doc = await AdvisorHours.findOneAndUpdate({ advisor: req.user.id }, { openDays, from, to }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
    res.json({ openDays: doc.openDays, from: doc.from, to: doc.to });
  } catch (e) { next(e); }
});

export default router;
import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { User } from '../models/User.js';
import { AdvisorHours } from '../models/AdvisorHours.js';

const router = Router();
const DEFAULTS = { openDays: [0, 2, 3], from: '08:00', to: '17:00' };
const TIME = /^(?:([01]\d|2[0-3]):(00|30)|24:00)$/;
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const normalizeHours = (openDays, from, to) => ({
  openDays: [...new Set((openDays || []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 4).sort(),
  from: TIME.test(from || '') && toMin(from) >= 480 && toMin(from) <= 990 ? from : DEFAULTS.from,
  to: TIME.test(to || '') && toMin(to) >= 510 && toMin(to) <= 1020 ? to : DEFAULTS.to
});

// An advisor gets their own hours; a student gets their advisor's.
router.get('/mine', protect, async (req, res, next) => {
  try {
    const me = await User.findById(req.user.id).select('role assignedAdvisor advisor').lean();
    if (!me) return res.status(401).json({ message: 'Not signed in.' });
    const advisorId = me.role === 'advisor' ? me._id : (me.assignedAdvisor || me.advisor);
    const doc = advisorId ? await AdvisorHours.findOne({ advisor: advisorId }).lean() : null;
    const hours = normalizeHours(doc?.openDays, doc?.from, doc?.to);
    res.json(hours.openDays.length ? hours : { ...hours, openDays: DEFAULTS.openDays });
  } catch (e) { next(e); }
});

router.put('/mine', protect, async (req, res, next) => {
  try {
    const me = await User.findById(req.user.id).select('role').lean();
    if (!me || me.role !== 'advisor') return res.status(403).json({ message: 'Only advisors can change office hours.' });
    const openDays = [...new Set((req.body?.openDays || []).map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 4).sort();
    const { from, to } = req.body || {};
    if (!openDays.length) return res.status(400).json({ message: 'Pick at least one day.' });
    if (!TIME.test(from || '') || !TIME.test(to || '')) return res.status(400).json({ message: 'Times must be on the hour or half hour.' });
    if (from >= to) return res.status(400).json({ message: 'The start must be before the end.' });
    if (toMin(from) < 480 || toMin(from) > 990) return res.status(400).json({ message: 'Office hours must start between 08:00 and 16:30.' });
    if (toMin(to) < 510 || toMin(to) > 1020) return res.status(400).json({ message: 'Office hours must end between 08:30 and 17:00.' });
    const doc = await AdvisorHours.findOneAndUpdate({ advisor: req.user.id }, { openDays, from, to }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
    res.json({ openDays: doc.openDays, from: doc.from, to: doc.to });
  } catch (e) { next(e); }
});

export default router;
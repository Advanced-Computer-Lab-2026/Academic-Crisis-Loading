import Joi from 'joi';
import { Term } from '../models/Term.js';
import { termFilter } from '../utils/resolveRef.js';
import { syncAdvisingDeadlineReminders } from '../services/advisingDeadlineReminders.js';

// A new or changed advising deadline updates the advisors' and coordinators' reminders at once
// (requirement 121) instead of at the next hourly check. It never delays or fails the term request.
const refreshDeadlineReminders = () =>
  syncAdvisingDeadlineReminders().catch((err) => console.error('Advising deadline reminders failed:', err));

const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
const date = () => Joi.date().iso();
const DATE_FIELDS = [
  'termStart',
  'termEnd',
  'teachingStart',
  'teachingEnd',
  'advisingDeadline',
  'swapDeadline'
];

const createSchema = Joi.object({
  academicYear: Joi.string().pattern(/^\d{4}-\d{4}$/).required(), // "2025-2026"
  season: Joi.string().valid(...SEASONS).required(),
  termStart: date().required(),
  termEnd: date().required(),
  teachingStart: date().required(),
  teachingEnd: date().required(),
  advisingDeadline: date().required(),
  swapDeadline: date().required()
});

const updateSchema = Joi.object({
  academicYear: Joi.string().pattern(/^\d{4}-\d{4}$/),
  season: Joi.string().valid(...SEASONS),
  termStart: date(),
  termEnd: date(),
  teachingStart: date(),
  teachingEnd: date(),
  advisingDeadline: date(),
  swapDeadline: date()
}).min(1);

// Cross-field rules on the full set of dates
function checkDateOrder(t) {
  const yearMatch = /^(\d{4})-(\d{4})$/.exec(t.academicYear || '');
  if (!yearMatch) return 'academicYear must use the form YYYY-YYYY';
  const startYear = Number(yearMatch[1]);
  const endYear = Number(yearMatch[2]);
  if (endYear !== startYear + 1) return 'academicYear must cover consecutive years, for example 2029-2030';

  const yearStart = new Date(Date.UTC(startYear, 0, 1));
  const yearEnd = new Date(Date.UTC(endYear, 11, 31, 23, 59, 59, 999));
  for (const f of DATE_FIELDS) {
    if (t[f] < yearStart || t[f] > yearEnd) {
      return `${f} must fall within academic year ${t.academicYear}`;
    }
  }

  if (t.termStart >= t.termEnd) return 'termStart must be before termEnd';
  if (t.teachingStart >= t.teachingEnd) return 'teachingStart must be before teachingEnd';
  if (t.teachingStart < t.termStart || t.teachingEnd > t.termEnd)
    return 'Teaching period must fall within the term';
  for (const f of ['advisingDeadline', 'swapDeadline']) {
    if (t[f] < t.termStart || t[f] > t.termEnd) return `${f} must fall within the term`;
  }
  return null;
}

function publicTerm(t) {
  return {
    id: t._id.toString(),
    academicYear: t.academicYear,
    season: t.season,
    termStart: t.termStart,
    termEnd: t.termEnd,
    teachingStart: t.teachingStart,
    teachingEnd: t.teachingEnd,
    advisingDeadline: t.advisingDeadline,
    swapDeadline: t.swapDeadline,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt
  };
}

// POST /api/terms
export async function createTerm(req, res, next) {
  try {
    const { value, error } = createSchema.validate(req.body, { abortEarly: false });
    if (error) return res.status(400).json({ message: error.message });

    const orderError = checkDateOrder(value);
    if (orderError) return res.status(400).json({ message: orderError });

    const dup = await Term.findOne({ academicYear: value.academicYear, season: value.season });
    if (dup) return res.status(409).json({ message: 'This term already exists' });

    const term = await Term.create(value);
    res.status(201).json({ term: publicTerm(term) });
    refreshDeadlineReminders();
  } catch (err) { next(err); }
}

// GET /api/terms
export async function getAllTerms(req, res, next) {
  try {
    const terms = await Term.find().sort({ termStart: -1 });
    res.json({ terms: terms.map(publicTerm) });
  } catch (err) { next(err); }
}

// GET /api/terms/:id
export async function getTerm(req, res, next) {
  try {
    const filter = termFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Use a term id or the form 2025-2026-Fall' });
    const term = await Term.findOne(filter);
    if (!term) return res.status(404).json({ message: 'Term not found' });
    res.json({ term: publicTerm(term) });
  } catch (err) { next(err); }
}

// PATCH /api/terms/:id
export async function updateTerm(req, res, next) {
  try {
    const { value, error } = updateSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) return res.status(400).json({ message: error.message });

    const filter = termFilter(req.params.id);
    if (!filter) return res.status(400).json({ message: 'Use a term id or the form 2025-2026-Fall' });
    const term = await Term.findOne(filter);
    if (!term) return res.status(404).json({ message: 'Term not found' });

    // validate the merged result, not just the patch
    const merged = { ...term.toObject(), ...value };
    const orderError = checkDateOrder(merged);
    if (orderError) return res.status(400).json({ message: orderError });

    if (value.academicYear || value.season) {
      const dup = await Term.findOne({
        _id: { $ne: term._id },
        academicYear: merged.academicYear,
        season: merged.season
      });
      if (dup) return res.status(409).json({ message: 'This term already exists' });
    }

    Object.assign(term, value);
    await term.save();
    res.json({ term: publicTerm(term) });
    refreshDeadlineReminders();
  } catch (err) { next(err); }
}

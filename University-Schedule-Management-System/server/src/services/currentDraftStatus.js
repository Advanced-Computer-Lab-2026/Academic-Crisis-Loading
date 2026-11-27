import { Term } from '../models/Term.js';
import { ScheduleDraft } from '../models/ScheduleDraft.js';
import { phaseOf } from './scheduleStatus.js';

// Status of the advisor's schedule draft for the term in progress, or null when there is no such draft
// (or no term is in progress). Terms store "2026-2027" while drafts store "2026/2027", so both are matched.
export async function currentTermDraftStatus(studentId) {
  const now = new Date();
  const term = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } })
    .sort({ termStart: -1 })
    .lean();
  if (!term) return null;
  const year = String(term.academicYear);
  const years = [...new Set([year, year.replace('-', '/'), year.replace('/', '-')])];
  const draft = await ScheduleDraft.findOne({ student: studentId, term: term.season, academicYear: { $in: years } })
    .select('status')
    .lean();
  return draft?.status ?? null;
}

// The draft is what the advisor actually edits. While it is still in the draft phase, the schedule is
// not ready for the student, whatever an older workflow entry or account field says.
export function applyDraftStatus(status, draftStatus) {
  if (draftStatus && phaseOf(draftStatus) === 'draft') return draftStatus;
  return status;
}

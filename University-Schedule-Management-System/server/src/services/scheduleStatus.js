import { ALL_STATUSES } from '../models/Workflow.js';

// The Workflow model only accepts the statuses listed in ALL_STATUSES, so the labels this feature
// writes are picked from that list (first match wins) instead of being hard-coded.
const known = Array.isArray(ALL_STATUSES) ? ALL_STATUSES : [];

function pick(name, candidates, pattern, fallback) {
  const found = candidates.find((c) => known.includes(c)) ?? known.find((s) => pattern.test(s));
  if (!found) {
    console.warn(
      `[advising schedule] No "${name}" status exists in the workflow, so "${fallback}" is only stored on the ` +
        'schedule itself and no workflow step is recorded for it.'
    );
  }
  return found ?? fallback;
}

export const STATUS = {
  DRAFT: pick('draft', ['Draft', 'Draft In Progress'], /^draft/i, 'Draft'),
  READY: pick('ready', ['Ready for Student Review'], /ready.*review/i, 'Ready for Student Review'),
  PROCESSED: pick('processed', ['Final Processed', 'Processed'], /process/i, 'Final Processed')
};

// Which stage a stored status belongs to, whatever its exact label ("Processed", "Final Processed"...).
export const phaseOf = (status) => {
  const s = String(status ?? '');
  if (/process/i.test(s)) return 'processed';
  if (/ready/i.test(s)) return 'ready';
  return 'draft';
};

// True when the workflow knows this status. The workflow is left untouched: a status it does not
// know is stored on the schedule only, and no workflow step is recorded for it.
export const isWorkflowStatus = (status) => known.includes(status);
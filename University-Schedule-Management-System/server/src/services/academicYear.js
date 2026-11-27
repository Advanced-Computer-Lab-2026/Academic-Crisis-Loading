import { Term } from '../models/Term.js';

// "2026-2027" / "2026/2027" -> 2026 (NaN when the value is not an academic year)
export const academicYearStart = (year) => {
  const match = /^(\d{4})[-/]\d{4}$/.exec(String(year ?? '').trim());
  return match ? Number(match[1]) : NaN;
};

const formatYear = (start) => `${start}-${start + 1}`;

// The current academic year is the one of the term in progress. Between terms it is the year of
// the next term to start. Without term data, an academic year runs from September to August.
export async function currentAcademicYear(now = new Date()) {
  const inProgress = await Term.findOne({ termStart: { $lte: now }, termEnd: { $gte: now } }).sort({ termStart: -1 }).lean();
  const term = inProgress || await Term.findOne({ termStart: { $gt: now } }).sort({ termStart: 1 }).lean();
  const fromTerm = academicYearStart(term?.academicYear);
  const start = Number.isFinite(fromTerm) ? fromTerm : (now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1);
  return formatYear(start);
}

// True for the current academic year and any later one.
export const isCurrentOrFutureYear = (year, current) => academicYearStart(year) >= academicYearStart(current);

// Academic order of terms: academic year, then Winter -> Spring -> Summer. Unlike the start date, it cannot be
// thrown off by a term whose dates were entered wrongly (e.g. a "Summer 2027-2028" dated February 2027).
export const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };
export const termRank = (term) => academicYearStart(term?.academicYear) * 3 + (SEASON_ORDER[term?.season] ?? NaN);

// The next Winter, Spring and Summer terms after the one in progress at `at` (requirements 103, 108, 113),
// in academic order. Without a term in progress, the last term that has already ended is the reference.
// The current term at `at`: the term in progress (the earliest in academic order if dates overlap), otherwise
// the term that ended most recently. Either way a wrongly dated later term cannot become the reference.
export function currentTermOf(terms, at = new Date()) {
  const valid = (terms || []).filter((t) => Number.isFinite(termRank(t))).sort((a, b) => termRank(a) - termRank(b));
  const when = new Date(at);
  const inProgress = valid.filter((t) => t.termStart && t.termEnd && new Date(t.termStart) <= when && new Date(t.termEnd) >= when);
  const ended = valid.filter((t) => t.termEnd && new Date(t.termEnd) < when).sort((a, b) => new Date(b.termEnd) - new Date(a.termEnd));
  return inProgress[0] || ended[0] || null;
}

export function nextThreeTerms(terms, at = new Date()) {
  const valid = (terms || []).filter((t) => Number.isFinite(termRank(t))).sort((a, b) => termRank(a) - termRank(b));
  const reference = currentTermOf(valid, at);
  const after = reference ? termRank(reference) : -Infinity;
  const next = [];
  for (const t of valid) {
    if (termRank(t) > after && !next.some((n) => n.season === t.season)) next.push(t);
    if (next.length === 3) break;
  }
  return next;
}

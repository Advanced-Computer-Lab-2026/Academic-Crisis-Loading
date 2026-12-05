function calendarDay(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isPastTerm(term, now = new Date()) {
  if (!term?.termEnd) return false;
  const end = new Date(term.termEnd);
  if (Number.isNaN(end.getTime()) || Number.isNaN(now.getTime())) return false;
  const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  return endDay < calendarDay(now);
}

export const PAST_CLUB_PUBLISH_MESSAGE = 'This term has ended. Clubs cannot be published for past terms.';
export const PAST_CLUBS_UNAVAILABLE_MESSAGE = 'This term has ended. Clubs are no longer available.';
export const PAST_CLUB_SCHEDULE_MESSAGE = 'This term has ended. Club schedules can no longer be changed.';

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

export function isClubApplicationDeadlinePassed(deadline, now = new Date()) {
  if (!deadline || Number.isNaN(now.getTime())) return false;
  const value = deadline instanceof Date ? deadline.toISOString() : String(deadline);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const deadlineDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return deadlineDay < calendarDay(now);
}

export function isCalendarDateInPast(date, now = new Date()) {
  if (!date || Number.isNaN(now.getTime())) return false;
  const value = date instanceof Date ? date.toISOString() : String(date);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return false;
  const dateDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dateDay < calendarDay(now);
}

export const PAST_CLUB_PUBLISH_MESSAGE = 'This term has ended. Clubs cannot be published for past terms.';
export const PAST_CLUBS_UNAVAILABLE_MESSAGE = 'This term has ended. Clubs are no longer available.';
export const PAST_CLUB_SCHEDULE_MESSAGE = 'This term has ended. Club schedules can no longer be changed.';
export const CLUB_APPLICATION_DEADLINE_PASSED_MESSAGE = 'The application deadline for this club has passed.';

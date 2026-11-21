// Date filters in the application represent calendar days in Cairo, including DST changes.
const cairoDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function cairoDayStart(day) {
  const target = Date.parse(`${day}T00:00:00.000Z`);
  let low = target - 36 * 60 * 60 * 1000;
  let high = target + 36 * 60 * 60 * 1000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const parts = Object.fromEntries(cairoDate.formatToParts(new Date(mid)).map(p => [p.type, p.value]));
    const localDay = `${parts.year}-${parts.month}-${parts.day}`;
    if (localDay < day) low = mid + 1;
    else high = mid;
  }
  return new Date(low);
}

export function nextCalendarDay(day) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10);
}

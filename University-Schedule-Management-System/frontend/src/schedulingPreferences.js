// What a scheduling preference is made of, shared by its page and its window.
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const preferenceSections = [
  { key: 'preferredDays', icon: 'dayYes', tone: 'green', title: 'Preferred days', kind: 'day', description: 'Days you would prefer to attend classes.' },
  { key: 'avoidedDays', icon: 'dayNo', tone: 'red', title: 'Avoided days', kind: 'day', description: 'Days you would prefer not to attend classes.' },
  { key: 'preferredTimeRanges', icon: 'clock', tone: 'green', title: 'Preferred time ranges', kind: 'time', description: 'Preferred time windows; optionally apply a window to one day.' },
  { key: 'avoidedTimeRanges', icon: 'clockNo', tone: 'red', title: 'Avoided time ranges', kind: 'time', description: 'Time windows you would prefer not to attend.' },
  { key: 'preferredGroups', icon: 'users', tone: 'violet', title: 'Preferred groups', kind: 'group', description: 'Course groups you would prefer, optionally for a specific course.' },
  { key: 'desiredDaysOff', icon: 'rest', tone: 'blue', title: 'Desired days off', kind: 'day', description: 'Days you would ideally like to keep free.' }
];

export function createEntry(kind, priority) {
  if (kind === 'day') return { day: 'Sunday', priority };
  if (kind === 'time') return { day: '', start: '09:00', end: '10:00', priority };
  return { group: '', courseCode: '', priority };
}

// An optional day or course code left empty is not sent: the server accepts it missing, not empty.
export function preferenceBody(value) {
  const tidy = ({ day, courseCode, ...entry }) => ({ ...entry, ...(String(day || '').trim() ? { day } : {}), ...(String(courseCode || '').trim() ? { courseCode } : {}) });
  return { ...value, ...Object.fromEntries(preferenceSections.map(({ key }) => [key, (value[key] || []).map(tidy)])) };
}

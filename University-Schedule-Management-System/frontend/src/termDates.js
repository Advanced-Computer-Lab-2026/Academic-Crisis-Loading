export const termDateFields = ['termStart', 'termEnd', 'teachingStart', 'teachingEnd', 'advisingDeadline', 'swapDeadline'];

export function academicYearBounds(year) {
  const match = /^(\d{4})-(\d{4})$/.exec(String(year || '').trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end !== start + 1) return null;
  return { min: `${start}-01-01`, max: `${end}-12-31` };
}

// Shared with the existing form; the date rules are unchanged.
export function validateTermDates(values) {
  if (!values || !termDateFields.some(key => values[key])) return null;
  const academicYear = values.academicYear || values.currentYear;
  const bounds = academicYearBounds(academicYear);
  if (!bounds) return 'Academic year must use consecutive years, like 2029-2030.';
  for (const key of termDateFields) {
    const value = values[key];
    if (value && (value < bounds.min || value > bounds.max)) return `${key} must be between ${bounds.min} and ${bounds.max}.`;
  }
  if (values.termStart && values.termEnd && values.termStart >= values.termEnd) return 'Term starts must be before term ends.';
  if (values.teachingStart && values.teachingEnd && values.teachingStart >= values.teachingEnd) return 'Teaching starts must be before teaching ends.';
  if (values.termStart && values.termEnd && values.teachingStart && (values.teachingStart < values.termStart || values.teachingStart > values.termEnd)) return 'Teaching starts must fall within the term.';
  if (values.termStart && values.termEnd && values.teachingEnd && (values.teachingEnd < values.termStart || values.teachingEnd > values.termEnd)) return 'Teaching ends must fall within the term.';
  for (const key of ['advisingDeadline', 'swapDeadline']) {
    if (values.termStart && values.termEnd && values[key] && (values[key] < values.termStart || values[key] > values.termEnd)) return `${key} must fall within the term.`;
  }
  return null;
}

const normalize = value => String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');

export function scheduleStatusTone(status) {
  const value = normalize(status);
  if (!value) return 'neutral';
  if (/^(draft)$/.test(value)) return 'violet';
  if (/schedule assigned/.test(value)) return 'teal';
  if (/deferred to next installment/.test(value)) return 'orange';
  if (/swap expired|^(expired)$/.test(value)) return 'expired';
  if (/swap completed|^(processed|final processed|approved|accepted|complete|completed|paid)$/.test(value)) return 'green';
  if (/ready for student review|ready to process|reopened|submitted/.test(value)) return 'blue';
  if (/withdrawn|rejected|cancelled|canceled|failed|blocked/.test(value)) return 'red';
  if (/pending|not started|open|advisor review|awaiting|deferred|request/.test(value)) return 'amber';
  return 'neutral';
}

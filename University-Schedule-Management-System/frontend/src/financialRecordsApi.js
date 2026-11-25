// Formatting and API helpers shared by the Financial Records page and its cancel / refund flow.

export const SETTLEMENT_OPTIONS = [['pay-now', 'Pay now'], ['next-installment', 'Next installment']];
export const PENDING_STATUSES = ['Awaiting Payment Choice', 'Deferred to Next Installment'];
export const REVERSIBLE_STATUSES = ['Paid', 'Deferred to Next Installment'];

const STATUS_TONES = {
  Paid: 'green', Refunded: 'blue', Cancelled: 'neutral', Failed: 'red',
  'Awaiting Payment Choice': 'amber', 'Deferred to Next Installment': 'orange'
};

export const statusTone = status => STATUS_TONES[status] || 'neutral';
export const optionLabel = value => SETTLEMENT_OPTIONS.find(([key]) => key === value)?.[1] || '—';
export const capitalise = value => value ? String(value).replace(/^\w/, c => c.toUpperCase()) : null;
export const studentLabel = record => record?.studentName || record?.studentId || 'Student';
export const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
export const money = value => `EGP ${Number(value || 0).toLocaleString('en-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (value, short = false) => value && Number.isFinite(new Date(value).getTime())
  ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium', ...(short ? {} : { timeStyle: 'short' }), timeZone: 'Africa/Cairo' }).format(new Date(value))
  : '—';

export async function financeApi(base, path, token, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-finance${path}`, {
    method: options.method || 'GET',
    signal: options.signal,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || 'Request failed');
  return data;
}

export const toQuery = filters => new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();

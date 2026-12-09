// Small fetch helpers shared by the clubs pages. Errors carry the server's JSON in err.data.
export function createClubsRequest(base, token) {
  const api = String(base || '').replace(/\/$/, '');
  const auth = token ? { Authorization: `Bearer ${token}` } : {};

  async function parse(response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.message || 'Something went wrong');
      err.data = data;
      throw err;
    }
    return data;
  }

  // JSON request
  const request = async (path, options = {}) =>
    parse(await fetch(`${api}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...auth } }));

  // multipart/form-data (the browser sets the content type and boundary)
  request.upload = async (path, formData, method = 'POST') =>
    parse(await fetch(`${api}${path}`, { method, body: formData, headers: auth }));

  // Downloads a file the API protects with the token (CV, events PDF).
  request.download = async (path, fallbackName = 'download') => {
    const response = await fetch(`${api}${path}`, { headers: auth });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || 'Could not download the file');
    }
    const match = /filename="?([^";]+)"?/i.exec(response.headers.get('Content-Disposition') || '');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = match ? match[1] : fallbackName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  request.preview = async (path) => {
    const previewWindow = window.open('about:blank', '_blank');
    if (!previewWindow) throw new Error('Allow pop-ups to view the CV.');

    try {
      const response = await fetch(`${api}${path}`, { headers: auth });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Could not open the CV');
      }

      const file = await response.blob();
      if (!file.type.toLowerCase().startsWith('application/pdf')) {
        throw new Error('This CV format cannot be previewed in the browser. Download it instead.');
      }

      const url = URL.createObjectURL(file);
      previewWindow.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch (error) {
      previewWindow.close();
      throw error;
    }
  };
  return request;
}

export function eventsPdfPath(clubId, termId) {
  const params = new URLSearchParams({ term: String(termId ?? '') });
  const themeColor = getComputedStyle(document.documentElement).getPropertyValue('--md-primary').trim();
  const hexColor = normalizeThemeColor(themeColor);
  if (hexColor) params.set('primaryColor', hexColor);
  return `/api/clubs/${encodeURIComponent(clubId)}/events/pdf?${params}`;
}

function normalizeThemeColor(value) {
  const hexMatch = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value);
  if (hexMatch) {
    const hex = hexMatch[1].length === 3
      ? hexMatch[1].split('').map((character) => character + character).join('')
      : hexMatch[1];
    return `#${hex.toLowerCase()}`;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(value);
  if (!rgbMatch || rgbMatch.slice(1, 4).some((channel) => Number(channel) > 255)) return null;
  return `#${rgbMatch.slice(1, 4).map((channel) => Number(channel).toString(16).padStart(2, '0')).join('')}`;
}

export const termLabel = (t) => `${t.season} ${t.academicYear}`;

export function availableClubTerms(terms) {
  return terms.filter((term) => String(term?.season || '').toLowerCase() !== 'summer');
}

export function defaultClubTerm(terms, now = new Date()) {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateOf = (value) => String(value || '').slice(0, 10);
  const active = terms.find((term) => dateOf(term.termStart) <= today && dateOf(term.termEnd) >= today);
  if (active) return active;

  const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const academicYear = `${startYear}-${startYear + 1}`;
  const currentYearTerms = terms.filter((term) => String(term.academicYear).replace('/', '-') === academicYear);
  const upcoming = currentYearTerms
    .filter((term) => dateOf(term.termStart) >= today)
    .sort((a, b) => dateOf(a.termStart).localeCompare(dateOf(b.termStart)))[0];
  if (upcoming) return upcoming;
  if (currentYearTerms.length) return currentYearTerms[0];
  return [...terms].sort((a, b) => dateOf(a.termStart).localeCompare(dateOf(b.termStart)))[0];
}

export function isPastTerm(term, now = new Date()) {
  if (!term?.termEnd) return false;
  const endValue = term.termEnd instanceof Date ? term.termEnd.toISOString() : String(term.termEnd);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(endValue);
  if (!match || Number.isNaN(now.getTime())) return false;
  const endDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return endDay < today;
}

// Friday is a day off, so clubs can only meet from Saturday to Thursday.
export const CLUB_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

export const STATUS_TEXT = {
  none: 'No sessions yet',
  draft: 'Draft',
  submitted: 'Waiting for review',
  published: 'Published'
};

export const formatDate = (iso) =>
  new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  });

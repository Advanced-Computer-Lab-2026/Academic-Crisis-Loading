
import { useEffect, useRef, useState } from 'react';
import './schedule-activity-history.css';

// Requirements 123-126 (Coordinator / Administrator).
// Used twice: the global history page and inside one student's advising details.

const EMPTY = {
  q: '',
  action: '',
  dateFrom: '',
  dateTo: ''
};

const when = (v) =>
  v
    ? new Intl.DateTimeFormat('en-EG', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Africa/Cairo'
      }).format(new Date(v))
    : '—';

const toQuery = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, v]) => v)
  ).toString();

const csvCell = (value) => {
  let s = String(value ?? '');

  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }

  return /[",\r\n]/.test(s)
    ? `"${s.replace(/"/g, '""')}"`
    : s;
};

function displayedCsv(entries) {
  const rows = [
    [
      'Student ID',
      'Student Name',
      'Action',
      'Schedule Version',
      'Staff Name',
      'Staff GUC Email',
      'Staff Role',
      'Date and Time',
      'Reopening Reason'
    ],
    ...entries.map((e) => [
      e.studentId,
      e.studentName || 'Name unavailable',
      e.action,
      `v${e.scheduleVersion}`,
      e.staffName || '—',
      e.staffEmail || '—',
      e.staffRole || '—',
      when(e.performedAt),
      e.action === 'Reopened'
        ? e.reopeningReason || 'Not recorded'
        : '—'
    ])
  ];

  return `\uFEFF${rows
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')}\r\n`;
}

async function request(base, path, token) {
  const r = await fetch(
    `${base.replace(/\/$/, '')}${path}`,
    {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  );

  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw Error(d.message || 'Request failed');
  }

  return r;
}

export default function ScheduleActivityHistory({
  base,
  token,
  studentId = '',
  compact = false
}) {
  const [filters, setFilters] = useState(EMPTY);
  const [entries, setEntries] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const version = useRef(0);

  const set = (key, value) =>
    setFilters((f) => ({
      ...f,
      [key]: value
    }));

  const query = toQuery({
    ...filters,
    studentId
  });

  useEffect(() => {
    const id = ++version.current;

    setLoading(true);
    setError('');

    const timer = setTimeout(async () => {
      try {
        const response = await request(
          base,
          `/api/schedule-activity${query ? `?${query}` : ''}`,
          token
        );

        const d = await response.json();

        if (id !== version.current) return;

        setEntries(d.entries || []);
        setTruncated(Boolean(d.truncated));
      } catch (e) {
        if (id === version.current) {
          setEntries([]);
          setTruncated(false);
          setError(e.message);
        }
      } finally {
        if (id === version.current) {
          setLoading(false);
        }
      }
    }, filters.q ? 300 : 0);

    return () => {
      clearTimeout(timer);
      version.current++;
    };
  }, [query, base, token, filters.q, reloadKey]);

  async function exportCsv() {
    setExporting(true);
    setExportMsg(null);

    try {
      const blob = new Blob(
        [displayedCsv(entries)],
        { type: 'text/csv;charset=utf-8' }
      );

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');

      a.href = url;
      a.download = `schedule-activity-history${
        studentId ? `-${studentId}` : ''
      }-${new Date().toISOString().slice(0, 10)}.csv`;

      document.body.append(a);
      a.click();
      a.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);

      setExportMsg({
        ok: true,
        text: `Exported ${entries.length} entr${
          entries.length === 1 ? 'y' : 'ies'
        } exactly as displayed.`
      });
    } catch (e) {
      setExportMsg({
        ok: false,
        text: e.message
      });
    } finally {
      setExporting(false);
    }
  }

  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <section
      className="student-picker schedule-activity-history"
      style={compact ? { marginTop: 16 } : undefined}
    >
      {compact && (
        <h3 style={{ margin: '0 0 8px' }}>
          Schedule activity history
        </h3>
      )}

      {/* Search input - current design */}
      <label className="student-search">
        <span aria-hidden="true">⌕</span>

        <input
          aria-label="Search schedule activity"
          placeholder={
            studentId
              ? 'Search by staff name or GUC email'
              : 'Search by student ID, staff name or GUC email'
          }
          value={filters.q}
          onChange={(e) => set('q', e.target.value)}
        />
      </label>

      {/* Filters */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit,minmax(150px,1fr))',
          gap: 12
        }}
      >
        <label className="form-field">
          <span>Action</span>

          <select
            value={filters.action}
            onChange={(e) => set('action', e.target.value)}
          >
            <option value="">All actions</option>
            <option value="Processed">Processed</option>
            <option value="Reopened">Reopened</option>
          </select>
        </label>

        <label className="form-field">
          <span>From date</span>

          <input
            type="date"
            value={filters.dateFrom}
            max={filters.dateTo || undefined}
            onChange={(e) => set('dateFrom', e.target.value)}
          />
        </label>

        <label className="form-field">
          <span>To date</span>

          <input
            type="date"
            value={filters.dateTo}
            min={filters.dateFrom || undefined}
            onChange={(e) => set('dateTo', e.target.value)}
          />
        </label>
      </div>

      {/* Header and actions */}
      <div
        className="picker-head"
        style={{ marginTop: 14 }}
      >
        <p>
          {loading
            ? 'Loading…'
            : `${entries.length} entr${
                entries.length === 1 ? 'y' : 'ies'
              }${
                truncated
                  ? ' (showing the newest 1,000 — narrow the filters to see others)'
                  : ''
              }`}
        </p>

        <span
          style={{
            display: 'flex',
            gap: 8
          }}
        >
          <button
            type="button"
            className="quiet-button"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Refresh
          </button>

          <button
            type="button"
            className="quiet-button"
            disabled={!hasFilters}
            onClick={() => setFilters(EMPTY)}
          >
            Clear
          </button>

          <button
            type="button"
            className="secondary-button"
            disabled={
              exporting || loading || !entries.length
            }
            onClick={exportCsv}
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </span>
      </div>

      {/* CSV export message */}
      {exportMsg && (
        <div
          className={`notice ${
            exportMsg.ok
              ? 'success-notice'
              : 'error-notice'
          }`}
          role="status"
          style={{ marginTop: 10 }}
        >
          <span className="notice-icon">
            {exportMsg.ok ? '✓' : '!'}
          </span>

          <div>{exportMsg.text}</div>
        </div>
      )}

      {/* Error message or activity history */}
      {error ? (
        <div
          className="notice error-notice"
          role="alert"
          style={{ marginTop: 10 }}
        >
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      ) : entries.length ? (
        <div
          className="schedule-activity-list"
          aria-label="Schedule activity entries"
        >
          <p className="schedule-activity-hint">
            Select an entry to see who made the change
            and its details.
          </p>

          {entries.map((e) => (
            <details
              className="schedule-activity-entry"
              key={e.id}
            >
              <summary className="schedule-activity-summary">
                <span className="schedule-activity-student">
                  <strong>
                    {e.studentName || 'Name unavailable'}
                  </strong>

                  <small>{e.studentId}</small>
                </span>

                <span className="schedule-activity-action">
                  <span
                    className={`schedule-activity-badge ${
                      e.action === 'Reopened'
                        ? 'is-reopened'
                        : 'is-processed'
                    }`}
                  >
                    {e.action}
                  </span>

                  <small>
                    Version {e.scheduleVersion}
                  </small>
                </span>

                <span className="schedule-activity-date">
                  <small>Date and time</small>
                  <span>{when(e.performedAt)}</span>
                </span>

                <span className="schedule-activity-toggle">
                  <span className="schedule-activity-view">
                    View details
                  </span>

                  <span className="schedule-activity-hide">
                    Hide details
                  </span>

                  <span
                    className="schedule-activity-chevron"
                    aria-hidden="true"
                  >
                    ⌄
                  </span>
                </span>
              </summary>

              <div className="schedule-activity-details">
                <dl>
                  <div>
                    <dt>Staff member</dt>
                    <dd>
                      {e.staffName || 'Not recorded'}
                    </dd>
                  </div>

                  <div>
                    <dt>GUC email</dt>
                    <dd>
                      {e.staffEmail || 'Not recorded'}
                    </dd>
                  </div>

                  <div>
                    <dt>Role</dt>
                    <dd>
                      {e.staffRole || 'Not recorded'}
                    </dd>
                  </div>

                  {e.action === 'Reopened' && (
                    <div className="schedule-activity-reason">
                      <dt>Reopening reason</dt>
                      <dd>
                        {e.reopeningReason || 'Not recorded'}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </details>
          ))}
        </div>
      ) : (
        <div
          className="workflow-state"
          style={{ marginTop: 10 }}
        >
          {loading
            ? 'Loading history…'
            : hasFilters
            ? 'No schedule activity matches your search or filters.'
            : studentId
            ? "This student's schedule has not been processed or reopened yet."
            : 'No schedules have been processed or reopened yet.'}
        </div>
      )}
    </section>
  );
}

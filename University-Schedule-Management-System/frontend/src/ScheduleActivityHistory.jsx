
import { useCallback, useEffect, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ListSkeleton from './ListSkeleton.jsx';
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
  compact = false,
  directoryMode = false
}) {
  const [filters, setFilters] = useState(EMPTY);
  const [entries, setEntries] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState(null);
  const [selectedStudentId, setSelectedStudentId] = useState(String(studentId || ''));
  const dismissExportToast = useCallback(() => setExportMsg(null), []);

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
  }, [query, base, token]);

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
  const studentsWithHistory = [...entries.reduce((groups, entry) => {
    const key = String(entry.studentId || entry.studentName || 'unknown');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
    return groups;
  }, new Map())]
    .map(([id, history]) => {
      const orderedHistory = [...history].sort((a, b) => new Date(b.performedAt || 0) - new Date(a.performedAt || 0));
      return {id, history: orderedHistory, latest: orderedHistory[0]};
    })
    .sort((a, b) => String(a.latest.studentName || '').localeCompare(String(b.latest.studentName || '')));
  const selectedStudentHistory = studentsWithHistory.find(group => group.id === selectedStudentId);

  useEffect(() => {
    setSelectedStudentId(String(studentId || ''));
  }, [studentId]);

  useEffect(() => {
    if (studentId) {
      setFilters(current => ({ ...current, q: String(studentId) }));
    } else {
      setFilters(current => ({ ...current, q: '' }));
    }
  }, [studentId]);

  useEffect(() => {
    if (!studentId && selectedStudentId && !studentsWithHistory.some(group => group.id === selectedStudentId)) {
      setSelectedStudentId('');
    }
  }, [studentId, selectedStudentId, entries]);

  return (
    <section
      className="student-picker sb-host schedule-activity-history"
      style={compact ? { marginTop: 16 } : undefined}
    >
      {compact && (
        <h3 style={{ margin: '0 0 8px' }}>
          Schedule activity history
        </h3>
      )}

      <SearchBar
        className="schedule-history-search"
        ariaLabel="Search schedule activity"
        placeholder="Search by student ID, staff name or GUC email"
        value={filters.q}
        onChange={value => set('q', value)}
        activeCount={['action', 'dateFrom', 'dateTo'].filter(key => filters[key]).length}
        onClearFilters={() => setFilters({ ...EMPTY, q: studentId || '' })}
      >

      {/* Filters */}
      <div
        className="schedule-history-filter-grid"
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
      </SearchBar>

      {/* Header and actions */}
      {!directoryMode && <div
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
            className="secondary-button"
            disabled={
              exporting || loading || !entries.length
            }
            onClick={exportCsv}
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </span>
      </div>}

      {/* CSV export message */}
      {exportMsg && !exportMsg.ok && (
        <div
          className="notice error-notice"
          role="alert"
          style={{ marginTop: 10 }}
        >
          <span className="notice-icon">!</span>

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
      ) : directoryMode && studentsWithHistory.length ? (
        <div className={`schedule-history-directory-layout${selectedStudentHistory ? ' has-detail' : ''}`}>
          <section className="schedule-history-directory-list" aria-label="Students with schedule activity">
            <div className="schedule-history-directory-list-head">
              <h2>{studentsWithHistory.length} {studentsWithHistory.length === 1 ? 'student' : 'students'}</h2>
              <button
                type="button"
                className="schedule-history-export-button"
                disabled={exporting || loading || !entries.length}
                onClick={exportCsv}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/></svg>
                {exporting ? 'Exporting…' : 'Export CSV'}
              </button>
            </div>
            <div className="schedule-history-directory-rows">
              {studentsWithHistory.map(({id, history, latest}) => (
                <button
                  type="button"
                  key={id}
                  className={`schedule-history-directory-row${selectedStudentId === id ? ' is-selected' : ''}`}
                  onClick={() => setSelectedStudentId(current => current === id ? '' : id)}
                  aria-pressed={selectedStudentId === id}
                  aria-label={`View all activity history for ${latest.studentName || 'student'}`}
                >
                  <span className="schedule-history-directory-person">
                    <span className="schedule-history-directory-avatar" aria-hidden="true">
                      {(latest.studentName || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}
                    </span>
                    <span className="schedule-history-directory-copy">
                      <strong>{latest.studentName || 'Name unavailable'}</strong>
                      <small>{latest.studentId || 'Student ID unavailable'} · {history.length} {history.length === 1 ? 'activity' : 'activities'}</small>
                    </span>
                  </span>
                  <span className={`schedule-activity-badge ${latest.action === 'Reopened' ? 'is-reopened' : 'is-processed'}`}>{latest.action}</span>
                  <span className="schedule-history-directory-date">Latest activity · {when(latest.performedAt)}</span>
                  <span className="schedule-history-directory-cta">View all activity history <span aria-hidden="true">›</span></span>
                </button>
              ))}
            </div>
          </section>

          <section className="schedule-history-directory-detail" aria-label="Student activity history" aria-hidden={!selectedStudentHistory}>
            {selectedStudentHistory && <>
              <header className="schedule-history-detail-head">
                <span className="schedule-history-directory-avatar large" aria-hidden="true">
                  {(selectedStudentHistory.latest.studentName || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}
                </span>
                <div>
                  <span className="schedule-history-detail-kicker">STUDENT ACTIVITY HISTORY</span>
                  <h2>{selectedStudentHistory.latest.studentName || 'Name unavailable'}</h2>
                  <p>{selectedStudentHistory.latest.studentId || 'Student ID unavailable'} · {selectedStudentHistory.history.length} {selectedStudentHistory.history.length === 1 ? 'activity' : 'activities'}</p>
                </div>
                <button type="button" className="schedule-history-detail-close" aria-label="Close student activity history" onClick={() => setSelectedStudentId('')}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
                </button>
              </header>
              <p className="schedule-history-timeline-intro">A complete, newest-first timeline of schedule changes for this student.</p>
              <ol className="schedule-history-timeline">
                {selectedStudentHistory.history.map((entry, index) => (
                  <li className="schedule-history-timeline-item" key={entry.id || `${entry.performedAt}-${index}`}>
                    <span className={`schedule-history-timeline-marker ${entry.action === 'Reopened' ? 'is-reopened' : 'is-processed'}`} aria-hidden="true" />
                    <article className="schedule-history-timeline-card">
                      <div className="schedule-history-timeline-topline">
                        <span className={`schedule-activity-badge ${entry.action === 'Reopened' ? 'is-reopened' : 'is-processed'}`}>{entry.action}</span>
                        <time dateTime={entry.performedAt || undefined}>{when(entry.performedAt)}</time>
                      </div>
                      <h3>Schedule version {entry.scheduleVersion}</h3>
                      <dl>
                        <div><dt>Changed by</dt><dd>{entry.staffName || 'Not recorded'}</dd></div>
                        <div><dt>Staff email</dt><dd>{entry.staffEmail || 'Not recorded'}</dd></div>
                        <div><dt>Role</dt><dd>{entry.staffRole || 'Not recorded'}</dd></div>
                        {entry.action === 'Reopened' && <div className="schedule-history-timeline-reason"><dt>Reopening reason</dt><dd>{entry.reopeningReason || 'Not recorded'}</dd></div>}
                      </dl>
                    </article>
                  </li>
                ))}
              </ol>
            </>}
          </section>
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
      ) : loading ? (
        <ListSkeleton label="Loading history…" />
      ) : (
        <div
          className="workflow-state"
          style={{ marginTop: 10 }}
        >
          {hasFilters
            ? 'No schedule activity matches your search or filters.'
            : studentId
            ? "This student's schedule has not been processed or reopened yet."
            : 'No schedules have been processed or reopened yet.'}
        </div>
      )}
      {exportMsg?.ok && <LoginSuccessToast message={exportMsg.text} onDismiss={dismissExportToast} dismissLabel="Dismiss export confirmation" />}
    </section>
  );
}

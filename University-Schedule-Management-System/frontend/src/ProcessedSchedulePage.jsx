import { useEffect, useMemo, useState } from 'react';

// Req 49 - Normal student / Advising student:
// "download or print my processed schedule"
//
// Loads the student's own weekly schedule from the existing
// GET /api/schedules/:studentId?viewerId=... endpoint, shows it as a
// timetable, and lets the student print it (or save as PDF) or download it as CSV.

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function ProcessedSchedulePage({ base, token, user }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The API accepts a student ID (61-10007), an email, or a Mongo id.
  const ref = user?.studentId || user?.email || user?.id || '';
  const studentName = user?.name || user?.fullName || 'Student';

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      setData(null);

      if (!ref) {
        setError('Your account ID is not available. Sign out and sign in again.');
        setLoading(false);
        return;
      }

      try {
        const url =
          `${base.replace(/\/$/, '')}/api/schedules/${encodeURIComponent(ref)}` +
          `?viewerId=${encodeURIComponent(ref)}`;
        const response = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const body = await response.json();
        if (!response.ok) {
          throw Error(body.message || 'We couldn’t load your schedule. Please try again.');
        }
        if (!cancelled) setData(body);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [ref, base, token]);

  // Flat list of sessions, in week order (used for the table and the CSV file).
  const rows = useMemo(
    () => (data?.week || []).flatMap((d) => d.sessions.map((s) => ({ ...s, day: d.day }))),
    [data]
  );
  const hasSessions = rows.length > 0;
  const available = data && data.available !== false;

  function handlePrint() {
    // Print the timetable in landscape, then remove the rule again so the
    // transcript page etc. keep printing in portrait.
    const style = document.createElement('style');
    style.id = 'schedule-print-page';
    style.textContent = '@page{size:landscape;margin:12mm}';
    document.head.appendChild(style);
    const cleanup = () => {
      style.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  }

  function handleDownload() {
    const header = ['Day', 'Start', 'End', 'Course code', 'Course name', 'Type', 'Group', 'Room'];
    const lines = [header, ...rows.map((r) => [
      r.day,
      r.startTime,
      r.endTime,
      r.courseCode,
      r.courseName,
      r.type,
      r.groupNumber,
      r.room
    ])];
    // \uFEFF makes Excel open the file with the correct encoding
    const csv = '\uFEFF' + lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schedule-${String(data?.studentCode || ref).replace(/[^\w-]+/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Print or save processed schedule</div>
          <h1>Print or save processed schedule</h1>
          <p>Print your weekly schedule, save it as a PDF, or download it as a spreadsheet file.</p>
        </div>
        <span className="status-chip">Schedule</span>
      </div>

      {loading && (
        <div className="wallet-loading">
          <span className="transcript-spinner" />
          Loading your schedule…
        </div>
      )}

      {!loading && error && (
        <div className="notice error-notice schedule-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {!loading && data && data.available === false && (
        <div className="notice error-notice schedule-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>Your schedule is not available yet</b>
            <p>It will appear here once your advisor has sent it for your review.</p>
          </div>
        </div>
      )}

      {!loading && available && (
        <article className="schedule-document">
          <div className="schedule-toolbar">
            <div>
              <b>{hasSessions ? 'Your schedule is ready' : 'No sessions yet'}</b>
              <small>
                {hasSessions
                  ? `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'}`
                  : 'There is nothing to print or download yet.'}
              </small>
            </div>
            <div className="schedule-actions">
              <button
                type="button"
                className="quiet-button"
                onClick={handleDownload}
                disabled={!hasSessions}
              >
                Download (CSV)
              </button>
              <button
                type="button"
                className="action-submit schedule-print"
                onClick={handlePrint}
                disabled={!hasSessions}
              >
                Print or save as PDF
              </button>
            </div>
          </div>

          <header className="schedule-banner">
            <div>
              <div className="transcript-kicker">UNIVERSITY SCHEDULE</div>
              <h2>Weekly Schedule</h2>
              <p>Lectures, tutorials and labs</p>
            </div>
            <div className="transcript-year-badge">
              <span>STATUS</span>
              <b>{data.status || '—'}</b>
            </div>
          </header>

          <section className="schedule-student">
            <div>
              <span>STUDENT</span>
              <b>{studentName}</b>
            </div>
            <div>
              <span>STUDENT ID</span>
              <b>{data.studentCode || user?.studentId || '—'}</b>
            </div>
            <div>
              <span>EMAIL</span>
              <b>{user?.email || '—'}</b>
            </div>
            <div>
              <span>DAYS OFF</span>
              <b>{data.daysOff?.length ? data.daysOff.join(', ') : 'None'}</b>
            </div>
          </section>

          {hasSessions ? (
            <div className="data-table-wrap schedule-table-wrap">
              <table className="data-table schedule-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Time</th>
                    <th>Course</th>
                    <th>Type</th>
                    <th>Group</th>
                    <th>Room</th>
                  </tr>
                </thead>
                <tbody>
                  {data.week.map((d) =>
                    d.sessions.length === 0 ? (
                      <tr key={d.day} className="day-off-row">
                        <td><b>{d.day}</b></td>
                        <td colSpan={5}>Day off</td>
                      </tr>
                    ) : (
                      d.sessions.map((s, i) => (
                        <tr key={`${d.day}-${i}`}>
                          <td>{i === 0 ? <b>{d.day}</b> : ''}</td>
                          <td>{s.startTime} – {s.endTime}</td>
                          <td>
                            <span className="course-code">{s.courseCode}</span>{' '}
                            {s.courseName}
                          </td>
                          <td style={{ textTransform: 'capitalize' }}>{s.type}</td>
                          <td>{s.groupNumber}</td>
                          <td>{s.room || '—'}</td>
                        </tr>
                      ))
                    )
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted schedule-empty">
              {data.message || 'No lectures, tutorials or labs are scheduled yet.'}
            </p>
          )}

          <footer className="transcript-footer schedule-footer">
            <span>University Schedule Management</span>
            <span>Printed {new Date().toLocaleDateString()}</span>
          </footer>
        </article>
      )}
    </section>
  );
}
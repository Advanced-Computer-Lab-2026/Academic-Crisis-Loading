import { useEffect, useMemo, useState } from 'react';

// Req 49 - Normal student / Advising student:
// "download or print my processed schedule"
//
// Loads the student's own weekly schedule from the existing
// GET /api/schedules/:studentId?viewerId=... endpoint, shows it as a
// timetable, and lets the student print it or download it as a PDF.

export default function ProcessedSchedulePage({
  base,
  token,
  user,
  mode = 'processed',
  allowStudentSelection = false
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [studentRef, setStudentRef] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  // Staff pick the student from a list read from the database.
  useEffect(() => {
    if (!allowStudentSelection) return undefined;
    let cancelled = false;
    async function loadStudents() {
      setStudentsLoading(true);
      setStudentsError('');
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/students`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load the students.');
        if (!cancelled) setStudents((body.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));
      } catch (err) {
        if (!cancelled) setStudentsError(err.message);
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    }
    loadStudents();
    return () => { cancelled = true; };
  }, [allowStudentSelection, base, token]);
  const [reload, setReload] = useState(0);
  const [calBusy, setCalBusy] = useState(false);
  const [calNotice, setCalNotice] = useState(null);

  const CAL_MESSAGES = {
    removed: ['ok', 'Your schedule events were removed from your Google Calendar.'],
    denied: ['error', 'Permission was not given, so nothing was added to your calendar.'],
    'not-ready': ['error', 'Your schedule has not been processed yet, so it cannot be synchronized.'],
    'no-term': ['error', 'No teaching period is defined yet, so the schedule cannot be synchronized.'],
    error: ['error', 'We couldn’t sync your schedule. Please try again.']
  };

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const result = p.get('calendar');
    if (!result) return;
    const cal = p.get('provider') === 'outlook' ? 'Outlook' : 'Google';
    setCalNotice(result === 'synced'
      ? ['ok', `Done! ${p.get('count')} weekly events were added to your ${cal} Calendar.`]
      : result === 'removed'
        ? ['ok', `Your schedule events were removed from your ${cal} Calendar.`]
        : CAL_MESSAGES[result] || CAL_MESSAGES.error);
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  async function connectCalendar(action = 'sync', provider = 'google') {
    setCalBusy(true);
    setCalNotice(null);
    try {
      const r = await fetch(`${base.replace(/\/$/, '')}/api/calendar/${provider === 'outlook' ? 'outlook/' : ''}connect${action === 'remove' ? '?action=remove' : ''}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.message || 'Something went wrong.');
      window.location.assign(d.url);
    } catch (err) {
      setCalNotice(['error', err.message]);
      setCalBusy(false);
    }
  }

  // The API accepts a student ID (61-10007), an email, or a Mongo id.
  const ref = allowStudentSelection
    ? studentRef
    : user?.studentId || user?.email || user?.id || '';
  const studentName = data?.studentName || user?.name || user?.fullName || 'Student';
  const studentEmail = data?.studentEmail || user?.email || '';
  const studentCode = data?.studentCode || user?.studentId || '-';

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      setData(null);

      if (!ref) {
        setLoading(false);
        return;
      }

      try {
        const url =
          `${base.replace(/\/$/, '')}/api/schedules/${encodeURIComponent(ref)}` +
          `?viewerId=${encodeURIComponent(user?.id || user?._id || ref)}`;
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
  }, [ref, base, token, user?.id, user?._id, reload]);

  // Flat list of sessions, in week order (used for the table and the empty check).
  const rows = useMemo(
    () => (data?.week || []).flatMap((d) => d.sessions.map((s) => ({ ...s, day: d.day }))),
    [data]
  );
  const hasSessions = rows.length > 0;
  const available = data && data.available !== false;
  const canExport = hasSessions && available;
  const pageTitle = mode === 'weekly'
    ? allowStudentSelection ? 'Student weekly schedule' : 'My weekly schedule'
    : 'Print or save processed schedule';
  const pageCopy = mode === 'weekly'
    ? 'View your weekly lectures, tutorials, labs and days off.'
    : 'Print your weekly schedule or download it as a PDF file.';
  const readyText = data?.scheduleKind === 'review-ready-draft'
    ? 'Your draft is ready for review'
    : 'Your schedule is ready';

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

  async function handleDownload() {
    setDownloading(true);
    try {
      // Loaded only when needed so the PDF library does not slow down the rest of the app
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable')
      ]);

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();

      // Header band
      doc.setFillColor(32, 59, 131);
      doc.rect(0, 0, pageWidth, 26, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.text('Weekly Schedule', 14, 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text('University Schedule Management - Lectures, tutorials and labs', 14, 20);

      // Student details
      doc.setTextColor(40, 50, 70);
      doc.setFontSize(10);
      const details = [
        `Student: ${studentName}`,
        `Student ID: ${studentCode}`,
        `Email: ${studentEmail || '-'}`,
        `Status: ${data?.status || '-'}`,
        `Days off: ${data?.daysOff?.length ? data.daysOff.join(', ') : 'None'}`
      ];
      doc.text(details.slice(0, 3).join('     '), 14, 35);
      doc.text(details.slice(3).join('     '), 14, 41);

      // Timetable (one row per session, day-off rows included)
      const body = [];
      (data?.week || []).forEach((d) => {
        if (d.sessions.length === 0) {
          body.push([d.day, { content: 'Day off', colSpan: 5, styles: { fontStyle: 'italic', textColor: [130, 140, 160] } }]);
        } else {
          d.sessions.forEach((x, i) => {
            body.push([
              i === 0 ? d.day : '',
              `${x.startTime} - ${x.endTime}`,
              `${x.courseCode || ''} ${x.courseName || ''}`.trim(),
              String(x.type || '').replace(/^./, (c) => c.toUpperCase()),
              x.groupNumber ?? '',
              x.room || '-'
            ]);
          });
        }
      });

      autoTable(doc, {
        startY: 47,
        head: [['Day', 'Time', 'Course', 'Type', 'Group', 'Room']],
        body,
        theme: 'grid',
        headStyles: { fillColor: [53, 89, 173], textColor: 255 },
        styles: { fontSize: 9, cellPadding: 2.5 },
        didDrawPage: () => {
          doc.setFontSize(8);
          doc.setTextColor(150);
          doc.text(
            `Generated ${new Date().toLocaleDateString()}`,
            14,
            doc.internal.pageSize.getHeight() - 8
          );
        }
      });

      const fileId = String(data?.studentCode || ref).replace(/[^\w-]+/g, '_');
      doc.save(`schedule-${fileId}.pdf`);
    } catch (err) {
      setError('We couldn’t create the PDF. Please try again.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {pageTitle}</div>
          <h1>{pageTitle}</h1>
          <p>{pageCopy}</p>
        </div>
        <span className="status-chip">Schedule</span>
      </div>

      {mode === 'weekly' && !allowStudentSelection && (
        <>
          {calNotice && (
            <div className={`notice ${calNotice[0] === 'error' ? 'error-notice' : ''}`} role={calNotice[0] === 'error' ? 'alert' : 'status'}>
              <span className="notice-icon">{calNotice[0] === 'error' ? '!' : '✓'}</span>
              <div>{calNotice[1]}</div>
            </div>
          )}
          <section className="data-card">
            <h3>Calendar sync</h3>
            <p className="muted">
              Add this schedule to Google or Outlook Calendar as weekly events. If your schedule changes, click again and the old events are replaced.
            </p>
            <button type="button" className="action-submit" onClick={() => connectCalendar()} disabled={calBusy}>
              {calBusy ? 'Opening Google…' : 'Connect Google Calendar'}
            </button>{' '}
            <button type="button" className="action-submit" onClick={() => connectCalendar('remove')} disabled={calBusy}>
              Remove from Google
            </button>
            <div style={{ marginTop: 10 }}>
              <button type="button" className="action-submit" onClick={() => connectCalendar('sync', 'outlook')} disabled={calBusy}>
                Connect Outlook Calendar
              </button>{' '}
              <button type="button" className="action-submit" onClick={() => connectCalendar('remove', 'outlook')} disabled={calBusy}>
                Remove from Outlook
              </button>
            </div>
          </section>
        </>
      )}

      {allowStudentSelection && (
        <form
          className="schedule-student-picker"
          onSubmit={(event) => {
            event.preventDefault();
            const value = studentQuery.trim();
            if (!value) return;
            setData(null);
            setError('');
            setStudentRef(value);
            setReload((current) => current + 1);
          }}
        >
          <label htmlFor="schedule-student-ref">Student ID</label>
          <select
            id="schedule-student-ref"
            value={studentQuery}
            onChange={(event) => setStudentQuery(event.target.value)}
            disabled={studentsLoading}
            required
          >
            <option value="">{studentsLoading ? 'Loading students…' : 'Select a student'}</option>
            {students.map((student) => (
              <option key={student.id || student.studentId} value={student.studentId}>
                {student.studentId} — {student.email}
              </option>
            ))}
          </select>
          <button type="submit" className="action-submit">View schedule</button>
        </form>
      )}

      {allowStudentSelection && !ref && !loading && !error && (
        <p className="muted">{studentsError || (!studentsLoading && !students.length ? 'No students were found in the database.' : 'Select a student to view their weekly schedule.')}</p>
      )}

      {loading && (
        <div className="wallet-loading">
          <span className="transcript-spinner" />
          Loading {allowStudentSelection ? 'student' : 'your'} schedule…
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
            <p>It will appear here once a schedule is available.</p>
          </div>
        </div>
      )}

      {!loading && available && (
        <article className="schedule-document">
          <div className="schedule-toolbar">
            <div>
              <b>{hasSessions ? readyText : 'No sessions yet'}</b>
              <small>
                {hasSessions
                  ? data?.scheduleKind === 'review-ready-draft'
                    ? `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'} / draft schedule`
                    : `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'}`
                  : 'There is nothing to print or download yet.'}
              </small>
            </div>
            <div className="schedule-actions">
              <button
                type="button"
                className="quiet-button"
                onClick={handleDownload}
                disabled={!canExport || downloading}
              >
                {downloading ? 'Creating PDF…' : 'Download PDF'}
              </button>
              <button
                type="button"
                className="action-submit schedule-print"
                onClick={handlePrint}
                disabled={!canExport}
              >
                Print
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
              <b>{studentCode}</b>
            </div>
            <div>
              <span>EMAIL</span>
              <b>{studentEmail || '—'}</b>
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
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import { downloadTimetablePdf, enableTimetablePrinting } from './scheduleExport.js';
import CalendarSyncPanel from './CalendarSyncPanel.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';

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
  allowStudentSelection = false,
  fixedStudent = '',
  embedded = false,
  compactStudentView = false
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const timetableRef = useRef(null);
  const [studentRef, setStudentRef] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [studentSelection, setStudentSelection] = useState('');
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [activeStudentIndex, setActiveStudentIndex] = useState(-1);
  const [studentPickerError, setStudentPickerError] = useState('');
  const studentPickerId = useId();
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  // Staff pick the student from a list read from the database.
  useEffect(() => {
    if (!allowStudentSelection || fixedStudent) return undefined;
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
  }, [allowStudentSelection, fixedStudent, base, token]);

  const filteredStudents = useMemo(() => {
    const query = studentQuery.trim().toLowerCase();
    const matches = showAllStudents || !query
      ? students
      : students.filter((student) =>
        `${student.studentId || ''} ${student.fullName || student.name || ''} ${student.email || ''}`.toLowerCase().includes(query)
      );
    return [...matches].sort((a, b) =>
      String(a.fullName || a.name || a.studentId || '').localeCompare(String(b.fullName || b.name || b.studentId || ''))
    );
  }, [showAllStudents, studentQuery, students]);

  function chooseStudent(student) {
    setStudentSelection(student.studentId);
    setStudentQuery(`${student.studentId} — ${student.fullName || student.name || student.email}`);
    setStudentPickerError('');
    setStudentPickerOpen(false);
    setShowAllStudents(false);
    setActiveStudentIndex(-1);
    setData(null);
    setError('');
    setLoading(true);
    setStudentRef(student.studentId);
    setReload((current) => current + 1);
  }

  function handleStudentPickerKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setStudentPickerOpen(true);
      setActiveStudentIndex((index) => Math.min(index + 1, filteredStudents.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setStudentPickerOpen(true);
      setActiveStudentIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Escape') {
      setStudentPickerOpen(false);
      setShowAllStudents(false);
      setActiveStudentIndex(-1);
    } else if (event.key === 'Enter' && studentPickerOpen && filteredStudents.length) {
      event.preventDefault();
      chooseStudent(filteredStudents[Math.max(activeStudentIndex, 0)]);
    }
  }

  function submitStudentPicker(event) {
    event.preventDefault();
    if (!studentSelection) {
      setStudentPickerError('Choose a student from the search results.');
      setStudentPickerOpen(true);
      return;
    }
    setStudentPickerError('');
    setStudentPickerOpen(false);
    setShowAllStudents(false);
    setData(null);
    setError('');
    setStudentRef(studentSelection);
    setReload((current) => current + 1);
  }

  const [reload, setReload] = useState(0);

  // The API accepts a student ID (61-10007), an email, or a Mongo id.
  const ref = fixedStudent ? fixedStudent : allowStudentSelection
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

  // Flat list of sessions in week order, used for the summary and empty check.
  const rows = useMemo(
    () => (data?.week || []).flatMap((d) => d.sessions.map((s) => ({ ...s, day: d.day }))),
    [data]
  );
  const hasSessions = rows.length > 0;
  const available = data && data.available !== false;
  const canExport = hasSessions && available;
  const studentTimetableExport = !allowStudentSelection && ['normal-student', 'advising-student'].includes(String(user?.role || '').toLowerCase().replace(/_/g, '-'));
  useEffect(() => {
    if (!studentTimetableExport || !canExport) return;
    return enableTimetablePrinting(() => timetableRef.current);
  }, [studentTimetableExport, canExport]);
  const scheduleSummary = !hasSessions
    ? 'There is nothing to print or download yet.'
    : data?.scheduleKind === 'review-ready-draft'
      ? `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'} / draft schedule`
      : `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'}`;
  const pageTitle = mode === 'weekly'
    ? allowStudentSelection
      ? 'Student weekly schedule'
      : String(user?.role || '').toLowerCase().replace(/_/g, '-') === 'normal-student'
        ? 'My Schedule'
        : 'My weekly schedule'
    : 'Print or save processed schedule';
  const pageCopy = mode === 'weekly'
    ? 'View your weekly lectures, tutorials, labs and days off.'
    : 'Print your weekly schedule or download it as a PDF file.';
  const readyText = data?.scheduleKind === 'review-ready-draft'
    ? 'Your draft is ready for review'
    : 'Your schedule is ready';
  const hideReadySummary = compactStudentView || (mode === 'weekly' && !allowStudentSelection);

  function handlePrint() {
    if (studentTimetableExport) {
      window.print();
      return;
    }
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
      if (studentTimetableExport) {
        const fileId = String(data?.studentCode || ref).replace(/[^\w-]+/g, '_');
        await downloadTimetablePdf(timetableRef.current, `schedule-${fileId}.pdf`);
        return;
      }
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
      {!embedded && (
        <div className="feature-view-head">
          <div>
            <div className="breadcrumb">University services › {pageTitle}</div>
            <h1>{pageTitle}</h1>
          </div>
          <span className="status-chip">Schedule</span>
        </div>
      )}

      {allowStudentSelection && !fixedStudent && (
        <form
          className="schedule-student-picker"
          onSubmit={submitStudentPicker}
        >
          <div
            className="schedule-student-picker-field"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setStudentPickerOpen(false);
            }}
          >
            <label htmlFor={`${studentPickerId}-search`}>Find a student</label>
            <SearchBar
              value={studentQuery}
              onChange={(val) => {
                setStudentQuery(val);
                setStudentSelection('');
                setStudentRef('');
                setStudentPickerError('');
                setShowAllStudents(false);
                setActiveStudentIndex(0);
                setStudentPickerOpen(true);
                setData(null);
                setError('');
                setLoading(false);
              }}
              placeholder="Search…"
              inputProps={{
                id: `${studentPickerId}-search`,
                role: 'combobox',
                'aria-autocomplete': 'list',
                'aria-haspopup': 'listbox',
                'aria-expanded': studentPickerOpen,
                'aria-controls': `${studentPickerId}-options`,
                'aria-activedescendant':
                  studentPickerOpen && activeStudentIndex >= 0 && activeStudentIndex < filteredStudents.length
                    ? `${studentPickerId}-option-${activeStudentIndex}`
                    : undefined,
                'aria-invalid': Boolean(studentPickerError) || undefined,
                'aria-describedby': studentPickerError ? `${studentPickerId}-error` : undefined,
                autoComplete: 'off',
                onFocus: () => {
                  setStudentPickerOpen(true);
                  if (studentSelection) setShowAllStudents(true);
                },
                onClick: () => setStudentPickerOpen(true),
                onKeyDown: handleStudentPickerKeyDown,
                disabled: studentsLoading || !students.length
              }}
            />
              <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="quiet-button"
                  disabled={studentsLoading || !students.length}
                  onClick={() => {
                    const opening = !studentPickerOpen;
                    setStudentPickerOpen(opening);
                    setShowAllStudents(opening);
                    setActiveStudentIndex(-1);
                  }}
                >
                  {studentPickerOpen ? 'Close student list' : 'Browse all students'}
                </button>
                <ClearButton
                  className="quiet-button"
                  onClear={() => {
                    setStudentQuery('');
                    setStudentSelection('');
                    setStudentRef('');
                    setStudentPickerError('');
                    setShowAllStudents(false);
                    setActiveStudentIndex(-1);
                    setData(null);
                    setError('');
                  }}
                >
                  Clear
                </ClearButton>
              </div>
            {studentPickerError && <small id={`${studentPickerId}-error`} className="schedule-picker-field-error" role="alert">{studentPickerError}</small>}
            {!studentsLoading && studentsError && <small className="schedule-picker-field-error" role="alert">{studentsError}</small>}
            {!studentsLoading && !studentsError && !students.length && <small className="schedule-picker-hint">No students were found.</small>}
            {studentPickerOpen && (
              <div className="schedule-student-results" id={`${studentPickerId}-options`} role="listbox" aria-label="Students">
                {studentsLoading ? (
                  <div className="schedule-student-results-state">Loading students…</div>
                ) : studentsError ? (
                  <div className="schedule-student-results-state error">{studentsError}</div>
                ) : !filteredStudents.length ? (
                  <div className="schedule-student-results-state">No students match that search.</div>
                ) : (
                  filteredStudents.map((student, index) => (
                    <div
                      role="option"
                      id={`${studentPickerId}-option-${index}`}
                      aria-selected={studentSelection === student.studentId}
                      className={`schedule-student-option${activeStudentIndex === index ? ' active' : ''}`}
                      key={student.id || student.studentId}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveStudentIndex(index)}
                      onClick={() => chooseStudent(student)}
                    >
                      <span className="schedule-student-option-avatar" aria-hidden="true">
                        {(student.fullName || student.name || student.studentId).split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                      </span>
                      <span className="schedule-student-option-copy">
                        <b>{student.fullName || student.name || 'Student'}</b>
                        <small>{student.studentId} · {student.email}</small>
                      </span>
                      {studentSelection === student.studentId && <span className="schedule-student-option-selected">Selected</span>}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          <button type="submit" className="action-submit schedule-view-button" disabled={studentsLoading || !students.length}>
            View schedule
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
          </button>
        </form>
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
          <div className={`schedule-toolbar${hideReadySummary ? ' schedule-toolbar-compact' : ''}`}>
            {!hideReadySummary && <div>
              <b>{hasSessions ? readyText : 'No sessions yet'}</b>
              <small>{scheduleSummary}</small>
            </div>}
            <div className="schedule-actions">
              <button
                type="button"
                className="quiet-button"
                onClick={handleDownload}
                disabled={!canExport || downloading}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 19h16" /></svg>
                {downloading ? 'Creating PDF…' : 'Download PDF'}
              </button>
              <button
                type="button"
                className="action-submit schedule-print"
                onClick={handlePrint}
                disabled={!canExport}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z" /><path d="M17 11h.01" /></svg>
                Print
              </button>
            </div>
          </div>

          <header className="schedule-banner">
            <div>
              <div className="transcript-kicker">UNIVERSITY SCHEDULE</div>
              <h2>Weekly Schedule</h2>
            </div>
            <div className="transcript-year-badge">
              <span>STATUS</span>
              <b>{data.status || '—'}</b>
            </div>
          </header>

          {!hideReadySummary && <section className="schedule-student">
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
          </section>}

          {hasSessions ? (
            <div ref={timetableRef} className={`schedule-timetable${compactStudentView ? ' schedule-timetable--fit' : ''}`}>
              <WeeklyTimetable
                week={data.week}
                fitEntries={compactStudentView}
              />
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
      {mode === 'weekly' && !allowStudentSelection && (
        <CalendarSyncPanel base={base} token={token} />
      )}
    </section>
  );
}

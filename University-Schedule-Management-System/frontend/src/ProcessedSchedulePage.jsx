import ListSkeleton from './ListSkeleton.jsx';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import { downloadTimetablePdf, enableTimetablePrinting } from './scheduleExport.js';
import CalendarSyncPanel, { CalendarSyncButton } from './CalendarSyncPanel.jsx';
import { ViewExamsButton } from './MyExamsWindow.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';

// Req 49 - Normal student / Advising student:
// "download or print my processed schedule"
//
// Loads the student's own weekly schedule from the existing
// GET /api/schedules/:studentId?viewerId=... endpoint, shows it as a
// timetable, and lets the student print it or download it as a PDF.

// Keeps the title, the status and the actions on one line: everything gets smaller together until it fits;
// when that would be too small to read, the buttons show their icon only.
function useOneLine(ref, ready) {
  useLayoutEffect(() => {
    const banner = ref.current;
    if (!banner) return undefined;
    const [title, side] = [banner.querySelector('.schedule-banner-title'), banner.querySelector('.schedule-banner-side')];
    const fit = () => {
      const style = getComputedStyle(banner);
      const room = banner.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.columnGap || 0);
      const fits = () => title.getBoundingClientRect().width + side.getBoundingClientRect().width <= room;
      const shrink = smallest => {
        for (let size = 1; size >= smallest; size -= 0.02) {
          banner.style.setProperty('--fit', size.toFixed(2));
          if (fits()) return true;
        }
        return false;
      };
      banner.classList.remove('is-compact');
      banner.classList.add('is-one-line');
      if (shrink(0.74)) return;
      banner.classList.add('is-compact');
      if (shrink(0.58)) return;
      banner.classList.remove('is-one-line', 'is-compact'); // a phone: there is no room for one line
      banner.style.setProperty('--fit', '1');
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(banner);
    let active = true;
    document.fonts?.ready.then(() => { if (active) fit(); });
    return () => { active = false; observer.disconnect(); };
  }, [ref, ready]);
}

export default function ProcessedSchedulePage({
  base,
  token,
  user,
  mode = 'processed',
  allowStudentSelection = false,
  fixedStudent = '',
  embedded = false,
  compactStudentView = false,
  hideScheduleSummary = false,
  // Off where the page sits in a tab hub that shows "View exams" next to its tabs.
  showExamsButton = true,
  onSessionClick
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [clubSchedule, setClubSchedule] = useState({sessions: [], loading: false, error: ''});
  const [showClubSessions, setShowClubSessions] = useState(true);
  const timetableRef = useRef(null);
  const scheduleDocumentRef = useRef(null);
  const bannerRef = useRef(null);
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
  const role = String(user?.role || '').toLowerCase().replace(/_/g, '-');
  const isStudentSelfSchedule = mode === 'weekly' && !allowStudentSelection
    && ['normal-student', 'advising-student'].includes(role);

  useEffect(() => {
    if (!isStudentSelfSchedule) {
      setClubSchedule({sessions: [], loading: false, error: ''});
      return undefined;
    }

    let cancelled = false;
    async function loadClubSessions() {
      setClubSchedule({sessions: [], loading: true, error: ''});
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/clubs/my-sessions`, {
          headers: token ? {Authorization: `Bearer ${token}`} : {}
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load your club sessions.');
        if (!cancelled) setClubSchedule({sessions: body.sessions || [], loading: false, error: ''});
      } catch (err) {
        if (!cancelled) setClubSchedule({sessions: [], loading: false, error: err.message});
      }
    }
    loadClubSessions();
    return () => { cancelled = true; };
  }, [isStudentSelfSchedule, base, token]);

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
    if (studentSelection === student.studentId) {
      setStudentSelection('');
      setStudentRef('');
      setStudentQuery('');
      setStudentPickerOpen(false);
      setShowAllStudents(false);
      setData(null);
      setError('');
      return;
    }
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

  const scheduleWeek = useMemo(() => {
    const week = data?.week || [];
    if (!isStudentSelfSchedule || !showClubSessions || !clubSchedule.sessions.length) return week;
    return week.map((day) => {
      const clubsForDay = clubSchedule.sessions
        .filter((session) => session.day === day.day)
        .map((session) => ({
          courseCode: session.clubName,
          courseName: session.trackName ? `${session.trackName} · Club session` : 'Club session',
          type: 'club',
          groupNumber: '',
          day: session.day,
          startTime: session.startTime,
          endTime: session.endTime,
          room: session.location,
          clubId: session.clubId
        }));
      return {
        ...day,
        sessions: [...day.sessions, ...clubsForDay]
          .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
      };
    });
  }, [data, isStudentSelfSchedule, showClubSessions, clubSchedule.sessions]);
  // Flat list of sessions in week order, used for the summary and empty check.
  const rows = useMemo(
    () => scheduleWeek.flatMap((d) => d.sessions.map((s) => ({ ...s, day: d.day }))),
    [scheduleWeek]
  );
  const hasSessions = rows.length > 0;
  const available = data && data.available !== false;
  // Requirement 49: an Advising Student downloads or prints only the PROCESSED schedule, not the draft
  // shared for review (Ready for Student Review).
  const advisingSelf = !allowStudentSelection && String(user?.role || '').toLowerCase().replace(/_/g, '-') === 'advising-student';
  const notProcessedYet = advisingSelf && available && data?.scheduleKind !== 'processed';
  const canExport = hasSessions && available && !notProcessedYet;
  const exportBlockedReason = notProcessedYet ? 'Available once your schedule is processed' : '';
  useOneLine(bannerRef, !loading && available ? `${data.status}${canExport}` : '');
  const studentTimetableExport = !allowStudentSelection && ['normal-student', 'advising-student'].includes(String(user?.role || '').toLowerCase().replace(/_/g, '-'));
  useEffect(() => {
    if (!canExport) return;
    return enableTimetablePrinting(() => scheduleDocumentRef.current);
  }, [canExport]);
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
  const hideReadySummary = hideScheduleSummary || compactStudentView || (mode === 'weekly' && !allowStudentSelection);

  function handlePrint() {
    window.print();
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      const fileId = String(data?.studentCode || ref).replace(/[^\w-]+/g, '_');
      await downloadTimetablePdf(scheduleDocumentRef.current, `schedule-${fileId}.pdf`);
    } catch (err) {
      console.error('Schedule PDF download failed:', err);
      setError(`We couldn’t create the PDF. ${err?.message || 'Please try again.'}`);
    } finally {
      setDownloading(false);
    }
  }

  // The student's own page syncs calendars from a button of the schedule instead of a card under it.
  const calendarInBanner = compactStudentView && mode === 'weekly' && !allowStudentSelection;
  const scheduleActions = (
            <div className="schedule-actions">
              {isStudentSelfSchedule && showExamsButton && <ViewExamsButton base={base} token={token} />}
              {calendarInBanner && <CalendarSyncButton base={base} token={token} />}
              <button
                type="button"
                className="quiet-button"
                onClick={handleDownload}
                title={exportBlockedReason || 'Download PDF'}
                disabled={!canExport || downloading}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 19h16" /></svg>
                <span className="schedule-action-label">{downloading ? 'Creating PDF…' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                className="action-submit schedule-print"
                onClick={handlePrint}
                title={exportBlockedReason || 'Print'}
                disabled={!canExport}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z" /><path d="M17 11h.01" /></svg>
                <span className="schedule-action-label">Print</span>
              </button>
            </div>
  );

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
                  <ListSkeleton inset rows={3} label="Loading students…" />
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
        <ListSkeleton rows={5} label={`Loading ${allowStudentSelection ? 'student' : 'your'} schedule…`} />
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

      {isStudentSelfSchedule && clubSchedule.loading && (
        <p className="schedule-club-status" role="status">Loading your approved club sessions…</p>
      )}
      {isStudentSelfSchedule && clubSchedule.error && (
        <p className="schedule-club-status" role="alert">{clubSchedule.error}</p>
      )}
      {!loading && available && (
        <article ref={scheduleDocumentRef} className="schedule-document">
          {!hideReadySummary && <div className="schedule-toolbar">
            <div>
              <b>{hasSessions ? readyText : 'No sessions yet'}</b>
              <small>{scheduleSummary}</small>
            </div>
            {scheduleActions}
          </div>}

          <header ref={bannerRef} className="schedule-banner">
            <span className="schedule-banner-ring" aria-hidden="true" /><span className="schedule-banner-ring is-small" aria-hidden="true" />
            <div className="schedule-banner-title">
              <span className="schedule-banner-icon" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M8 3v4M16 3v4M3.5 10.5h17M8 14.5h3M13 14.5h3M8 17.5h3" /></svg></span>
              <div>
                <div className="transcript-kicker">UNIVERSITY SCHEDULE</div>
                <h2>Weekly Schedule</h2>
              </div>
            </div>
            <div className="schedule-banner-side">
              <div className="transcript-year-badge">
                <span>STATUS</span>
                <b><i className="schedule-status-dot" aria-hidden="true" />{data.status || '—'}</b>
              </div>
              {hideReadySummary && <div data-export-ignore>{scheduleActions}</div>}
            </div>
          </header>

          {isStudentSelfSchedule && clubSchedule.sessions.length > 0 && (
            <label className="schedule-club-toggle" data-export-ignore>
              <input
                type="checkbox"
                checked={showClubSessions}
                onChange={(event) => setShowClubSessions(event.target.checked)}
              />
              <span>Show club sessions</span>
              <small>{clubSchedule.sessions.length}</small>
            </label>
          )}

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
              <b>{scheduleWeek.filter((day) => !day.sessions.length).map((day) => day.day).join(', ') || 'None'}</b>
            </div>
          </section>}

          {hideScheduleSummary && <section className="schedule-student schedule-print-student-details" aria-label="Student details for print">
            <div><span>STUDENT</span><b>{studentName}</b></div>
            <div><span>STUDENT ID</span><b>{studentCode}</b></div>
            <div><span>EMAIL</span><b>{studentEmail || '—'}</b></div>
            <div><span>DAYS OFF</span><b>{scheduleWeek.filter((day) => !day.sessions.length).map((day) => day.day).join(', ') || 'None'}</b></div>
          </section>}

          {hasSessions ? (
            <div ref={timetableRef} className={`schedule-timetable${compactStudentView ? ' schedule-timetable--fit' : ''}`}>
              <WeeklyTimetable
                week={scheduleWeek}
                showHeading={!hideScheduleSummary}
                onSessionClick={onSessionClick}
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
      {calendarInBanner && !loading && !available && <div className="cs-alone">{showExamsButton && <ViewExamsButton base={base} token={token} className="secondary-button" />}<CalendarSyncButton base={base} token={token} className="secondary-button" /></div>}
      {isStudentSelfSchedule && showExamsButton && !calendarInBanner && !loading && !available && <div className="cs-alone"><ViewExamsButton base={base} token={token} className="secondary-button" /></div>}
      {mode === 'weekly' && !allowStudentSelection && !calendarInBanner && (
        <CalendarSyncPanel base={base} token={token} />
      )}
    </section>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import {downloadTimetablePdf, enableTimetablePrinting} from './scheduleExport.js';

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
  const [changeRequestInfo, setChangeRequestInfo] = useState(null);
  const [selectedSession, setSelectedSession] = useState(null);
  const [preferenceNote, setPreferenceNote] = useState('');
  const [submittingChange, setSubmittingChange] = useState(false);
  const [changeError, setChangeError] = useState('');
  const [showRequests, setShowRequests] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState(null);
  const [withdrawingRequest, setWithdrawingRequest] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');
  const [withdrawSuccess, setWithdrawSuccess] = useState('');
  const isAdvisingStudent = String(user?.role || '').replace(/_/g, '-') === 'advising-student';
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

  useEffect(() => {
    let cancelled = false;
    if (!isAdvisingStudent || !ref) {
      setChangeRequestInfo(null);
      return () => { cancelled = true; };
    }

    async function loadChangeRequestInfo() {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/schedule-changes/me`, {
          headers: token ? {Authorization: `Bearer ${token}`} : {}
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load schedule change request eligibility.');
        if (!cancelled) setChangeRequestInfo(body);
      } catch (err) {
        if (!cancelled) setChangeRequestInfo({eligible: false, message: err.message, unavailable: true});
      }
    }

    loadChangeRequestInfo();
    return () => { cancelled = true; };
  }, [base, token, ref, isAdvisingStudent, reload]);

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
  const pendingChangeRequests = changeRequestInfo?.requests?.filter(request => request.status === 'Pending').length || 0;
  const changeRequestCount = changeRequestInfo?.requests?.length || 0;
  const requestNotice = pendingChangeRequests > 0
    ? 'Your slot-change request is pending review. Your current schedule has not been changed.'
    : `You have ${changeRequestCount} slot-change ${changeRequestCount === 1 ? 'request' : 'requests'} on record.`;
  const scheduleSummary = !hasSessions
    ? 'There is nothing to print or download yet.'
    : data?.scheduleKind === 'review-ready-draft'
      ? `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'} / draft schedule`
      : `${rows.length} weekly ${rows.length === 1 ? 'session' : 'sessions'}`;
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

  async function submitChangeRequest(event) {
    event.preventDefault();
    if (!selectedSession || !changeRequestInfo?.eligible) return;
    setSubmittingChange(true);
    setChangeError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/schedule-changes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? {Authorization: `Bearer ${token}`} : {})
        },
        body: JSON.stringify({
          courseCode: selectedSession.courseCode,
          componentType: selectedSession.type,
          groupNumber: Number(selectedSession.groupNumber),
          day: selectedSession.day,
          startTime: selectedSession.startTime,
          endTime: selectedSession.endTime,
          room: selectedSession.room || '',
          preferenceNote
        })
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not submit your schedule change request.');
      setChangeRequestInfo(info => ({
        ...info,
        eligible: Boolean(info?.deadline && Date.now() < new Date(info.deadline).getTime()),
        status: 'Ready for Student Review',
        message: null,
        requests: [body.request, ...(info?.requests || [])]
      }));
      setSelectedSession(null);
      setPreferenceNote('');
    } catch (err) {
      setChangeError(err.message);
    } finally {
      setSubmittingChange(false);
    }
  }

  async function confirmWithdrawRequest() {
    if (!withdrawTarget || withdrawingRequest) return;
    setWithdrawingRequest(true);
    setWithdrawError('');
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/schedule-changes/${encodeURIComponent(withdrawTarget.id)}/withdraw`,
        {
          method: 'POST',
          headers: token ? { Authorization: 'Bearer ' + token } : {}
        }
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not withdraw this request.');

      const updatedRequest = body.request;
      setChangeRequestInfo(info => {
        const requests = (info?.requests || []).map(request =>
          request.id === updatedRequest.id ? updatedRequest : request
        );
        return {
          ...info,
          requests,
          status: 'Ready for Student Review',
          eligible: Boolean(
            info?.deadline &&
            Date.now() < new Date(info.deadline).getTime()
          ),
          message: info?.deadline && Date.now() >= new Date(info.deadline).getTime()
            ? 'The advising deadline has passed'
            : null
        };
      });
      setWithdrawTarget(null);
      setWithdrawSuccess(body.message || 'Request has been successfully withdrawn');
    } catch (err) {
      setWithdrawError(err.message);
    } finally {
      setWithdrawingRequest(false);
    }
  }

  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › {pageTitle}</div>
          <h1>{pageTitle}</h1>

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
          onSubmit={submitStudentPicker}
        >
          <div className="schedule-student-picker-field"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setStudentPickerOpen(false);
            }}>
            <label htmlFor={`${studentPickerId}-search`}>Find a student</label>
            <div className={`schedule-student-search${studentPickerError ? ' has-error' : ''}`}>
              <svg className="schedule-student-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>
              </svg>
              <input
                id={`${studentPickerId}-search`}
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={studentPickerOpen}
                aria-controls={`${studentPickerId}-options`}
                aria-activedescendant={studentPickerOpen && activeStudentIndex >= 0 && activeStudentIndex < filteredStudents.length ? `${studentPickerId}-option-${activeStudentIndex}` : undefined}
                aria-invalid={Boolean(studentPickerError) || undefined}
                aria-describedby={studentPickerError ? `${studentPickerId}-error` : undefined}
                placeholder="Search by student ID, name or email"
                autoComplete="off"
                value={studentQuery}
                onFocus={() => {
                  setStudentPickerOpen(true);
                  if (studentSelection) setShowAllStudents(true);
                }}
                onClick={() => setStudentPickerOpen(true)}
                onKeyDown={handleStudentPickerKeyDown}
                onChange={(event) => {
                  setStudentQuery(event.target.value);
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
                disabled={studentsLoading || !students.length}
              />
              <button type="button" className="schedule-student-picker-toggle"
                aria-label={studentPickerOpen ? 'Close student results' : 'Open student results'}
                aria-expanded={studentPickerOpen}
                disabled={studentsLoading || !students.length}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const opening = !studentPickerOpen;
                  setStudentPickerOpen(opening);
                  setShowAllStudents(opening);
                  setActiveStudentIndex(-1);
                }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
              </button>
            </div>
            {studentPickerError && <small id={`${studentPickerId}-error`} className="schedule-picker-field-error" role="alert">{studentPickerError}</small>}
            {!studentsLoading && studentsError && <small className="schedule-picker-field-error" role="alert">{studentsError}</small>}
            {!studentsLoading && !studentsError && !students.length && <small className="schedule-picker-hint">No students were found.</small>}
            {studentPickerOpen && <div className="schedule-student-results" id={`${studentPickerId}-options`} role="listbox" aria-label="Students">
              {studentsLoading ? <div className="schedule-student-results-state">Loading students…</div>
                : studentsError ? <div className="schedule-student-results-state error">{studentsError}</div>
                : !filteredStudents.length ? <div className="schedule-student-results-state">No students match that search.</div>
                : filteredStudents.map((student, index) => (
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
                ))}
            </div>}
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

      {!loading && available && isAdvisingStudent && changeRequestInfo?.eligible && (
        <div className="schedule-change-intro">
          <b>Need a different assigned class time?</b>
          <span>Select “Request change” beside one lecture, tutorial or lab. You can add a preferred group or day. Your schedule will not change until the request is reviewed.</span>
          {changeRequestInfo.deadline && <small>Requests close {new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium'}).format(new Date(changeRequestInfo.deadline))}.</small>}
        </div>
      )}
      {!loading && available && isAdvisingStudent && changeRequestInfo?.requests?.length > 0 && (
        <div className="schedule-change-pending-note" role="status">
          <div>
            <b>NOTE:</b>{' '}
            {requestNotice}
          </div>
        </div>
      )}
      {!loading && available && isAdvisingStudent && !changeRequestInfo?.eligible
        && !changeRequestInfo?.unavailable && changeRequestInfo?.message
        && !changeRequestInfo?.requests?.some(request => request.status === 'Pending') && (
        <div className="schedule-change-info">{changeRequestInfo.message}</div>
      )}

      {!loading && available && (
        <article className="schedule-document">
          <div className="schedule-toolbar">
            <div>
              <b>{hasSessions ? readyText : 'No sessions yet'}</b>
              <small>{scheduleSummary}</small>
            </div>
            <div className="schedule-actions">
              {isAdvisingStudent && changeRequestInfo && !changeRequestInfo.unavailable && (
                <button
                  type="button"
                  className="action-submit schedule-view-request-button"
                  onClick={() => setShowRequests(true)}
                >
                  View request/s
                </button>
              )}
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
            <div ref={timetableRef} className="schedule-timetable">
              <WeeklyTimetable
                week={data.week}
                showChangeRequests={isAdvisingStudent && changeRequestInfo?.eligible}
                onRequestChange={(session) => {
                  setSelectedSession(session);
                  setPreferenceNote('');
                  setChangeError('');
                }}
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
      {selectedSession && <div className="schedule-change-backdrop" onClick={() => !submittingChange && setSelectedSession(null)}>
        <section className="schedule-change-modal" role="dialog" aria-modal="true" aria-labelledby="schedule-change-title" onClick={event => event.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close request form" disabled={submittingChange} onClick={() => setSelectedSession(null)}>×</button>
          <div className="schedule-change-kicker">SCHEDULE REVIEW</div>
          <h2 id="schedule-change-title">Request a slot change</h2>

          <div className="schedule-change-current">
            <b>{selectedSession.courseCode} · {String(selectedSession.type).replace(/^./, char => char.toUpperCase())} group {selectedSession.groupNumber}</b>
            <span>{selectedSession.day}, {selectedSession.startTime}–{selectedSession.endTime}{selectedSession.room ? ' · ' + selectedSession.room : ''}</span>
          </div>
          <form onSubmit={submitChangeRequest}>
            <label className="form-field schedule-change-note">
              <span>Preference note <small>Optional</small></span>
              <textarea rows={4} maxLength={500} value={preferenceNote} onChange={event => setPreferenceNote(event.target.value)} placeholder="For example: I prefer group 2 or a Monday class." />
              <small>{preferenceNote.length}/500 characters</small>
            </label>
            {changeError && <div className="notice error-notice schedule-change-notice" role="alert">{changeError}</div>}
            <div className="schedule-change-actions">
              <button type="button" className="quiet-button" disabled={submittingChange} onClick={() => setSelectedSession(null)}>Cancel</button>
              <button type="submit" className="action-submit" disabled={submittingChange}>{submittingChange ? 'Submitting…' : 'Submit request'}</button>
            </div>
          </form>
        </section>
      </div>}
      {showRequests && <div className="schedule-change-backdrop" onClick={() => setShowRequests(false)}>
        <section className="schedule-change-modal schedule-request-history-modal" role="dialog" aria-modal="true" aria-labelledby="schedule-request-history-title" onClick={event => event.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close slot-change requests" onClick={() => setShowRequests(false)}>×</button>
          <div className="schedule-change-kicker">REQUEST HISTORY</div>
          <h2 id="schedule-request-history-title">Your slot-change requests</h2>

          {withdrawSuccess && <div className="notice success-notice schedule-withdraw-success" role="status">{withdrawSuccess}</div>}
          <div className="schedule-request-list">
            {(changeRequestInfo.requests || []).length === 0 ? (
              <div className="schedule-request-empty">
                <b>No slot-change requests yet</b>
                <span>Requests you submit will appear here with their status and any Advisor or Coordinator response.</span>
              </div>
            ) : changeRequestInfo.requests.map(request => (
              <article className="schedule-request-detail" key={request.id}>
                <header>
                  <div>
                    <b>{request.courseCode} · {request.courseName}</b>
                    <small>Term: {request.season} {request.academicYear}</small>
                  </div>
                </header>
                <div className="schedule-request-detail-grid">
                  <div><small>Status:</small><b><span className={'schedule-request-status status-' + String(request.status).toLowerCase()}>{request.status}</span></b></div>
                  <div><small>Course:</small><b>{request.courseCode} · {request.courseName}</b></div>
                  <div><small>Component:</small><b>{request.componentType} · Group {request.currentSlot.groupNumber}</b></div>
                  <div><small>Current slot:</small><b>{request.currentSlot.day}, {request.currentSlot.startTime}–{request.currentSlot.endTime}{request.currentSlot.room ? ' · ' + request.currentSlot.room : ''}</b></div>
                  <div><small>Submitted:</small><b>{request.createdAt ? new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium'}).format(new Date(request.createdAt)) : '—'}</b></div>
                  {request.preferenceNote && <div className="schedule-request-full-width"><small>Your preference:</small><b>{request.preferenceNote}</b></div>}
                </div>
                <div className="schedule-request-response">
                  <small>Advisor or Coordinator response:</small>
                  {request.response?.responderName && <b>{request.response.responderName}{request.response?.responderRole ? ' · ' + request.response.responderRole : ''}</b>}
                  <p>{request.response?.message || 'No response has been added yet.'}</p>
                  {request.status === 'Approved' && request.replacementSlot && (
                    <div className="schedule-request-replacement">
                      <b>Approved replacement slot:</b>
                      <span>Group {request.replacementSlot.groupNumber} · {request.replacementSlot.day}, {request.replacementSlot.startTime}–{request.replacementSlot.endTime}{request.replacementSlot.room ? ' · ' + request.replacementSlot.room : ''}</span>
                    </div>
                  )}
                </div>
                {request.status === 'Pending' && (
                  <button
                    type="button"
                    className="schedule-withdraw-button"
                    onClick={() => {
                      setWithdrawTarget(request);
                      setWithdrawError('');
                      setWithdrawSuccess('');
                    }}
                  >
                    Withdraw request
                  </button>
                )}
              </article>
            ))}
          </div>
          <div className="schedule-change-actions">
            <button type="button" className="action-submit" onClick={() => setShowRequests(false)}>Close</button>
          </div>
        </section>
      </div>}
      {withdrawTarget && <div className="schedule-change-backdrop schedule-withdraw-backdrop" onClick={() => !withdrawingRequest && setWithdrawTarget(null)}>
        <section className="schedule-change-modal schedule-withdraw-modal" role="alertdialog" aria-modal="true" aria-labelledby="schedule-withdraw-title" onClick={event => event.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close withdrawal confirmation" disabled={withdrawingRequest} onClick={() => setWithdrawTarget(null)}>×</button>
          <div className="schedule-change-kicker">CONFIRM WITHDRAWAL</div>
          <h2 id="schedule-withdraw-title">Withdraw this request?</h2>
          <p className="schedule-change-description">Are you sure you want to withdraw your pending slot-change request for {withdrawTarget.courseCode}? This action cannot be undone.</p>
          {withdrawError && <div className="notice error-notice schedule-change-notice" role="alert">{withdrawError}</div>}
          <div className="schedule-change-actions">
            <button type="button" className="quiet-button" disabled={withdrawingRequest} onClick={() => setWithdrawTarget(null)}>No</button>
            <button type="button" className="action-submit" disabled={withdrawingRequest} onClick={confirmWithdrawRequest}>
              {withdrawingRequest ? 'Withdrawing…' : 'Yes, withdraw'}
            </button>
          </div>
        </section>
      </div>}
    </section>
  );
}

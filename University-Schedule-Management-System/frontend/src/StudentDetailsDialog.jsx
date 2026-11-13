import {useEffect, useId, useRef} from 'react';
import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';
import './workspace-feedback.css';

const present = value => value === null || value === undefined || value === '' ? '—' : String(value);
const titleCase = value => value ? String(value).replace(/[_-]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : '—';
const dateText = value => value ? new Date(value).toLocaleString() : '—';

export default function StudentDetailsDialog({student, loading, error, base, token, advisorHistory = [], onRetry, onClose}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const name = student.fullName || student.name || 'Student details';
  const advising = student.studentType === 'advising';
  const advisor = student.assignedAdvisor;
  const groups = [
    {title: 'Student information', fields: [
      ['Full name', name], ['GUC email', student.email], ['Student ID', student.studentId],
      ['Student type', titleCase(student.studentType)], ['Account status', titleCase(student.accountStatus)]
    ]},
    {title: 'University information', fields: [
      ['Faculty', student.faculty], ['Major', student.major], ['GPA', student.gpa],
      ['Current semester', student.currentSemester], ['Study group', student.studyGroup],
      ['Academic standing', student.academicStanding], ['Enrollment status', student.enrollmentStatus]
    ]},
    {title: advising ? 'Advising & scheduling' : 'Scheduling', fields: [
      ...(advising ? [['Assigned advisor', advisor ? advisor.fullName || advisor.name || 'Name unavailable' : 'No advisor assigned'], ['Advisor email', advisor?.email]] : []),
      ['Workflow status', student.workflowStatus], ['Blocking step', student.blockingStep || 'None'], ['Last update', dateText(student.lastUpdate)]
    ]}
  ];

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  function keepFocusInDialog(event) {
    if (event.defaultPrevented || event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')]
      .filter(control => control.tabIndex >= 0 && control.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog ref={dialogRef} className="student-details-dialog" aria-labelledby={titleId} onKeyDown={keepFocusInDialog}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header className="student-details-heading">
        <span className="student-details-avatar" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
        <div><span className="student-details-kicker">STUDENT PROFILE</span><h2 id={titleId}>{name}</h2><p>{student.studentId || 'Student details'}</p></div>
        <button type="button" ref={closeRef} className="student-details-close" aria-label="Close student details" onClick={onClose}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </header>
      <div className="student-details-body" aria-busy={loading}>
        {loading && <p className="student-details-loading" role="status">Loading student details…</p>}
        {error && <div className="notice error-notice" role="alert"><div><p>{error}</p>{onRetry && <button type="button" className="quiet-button" onClick={onRetry}>Try again</button>}</div></div>}
        {groups.map(group => (
          <section className="student-details-section" key={group.title}>
            <h3>{group.title}</h3>
            <dl className="student-details-fields">{group.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{present(value)}</dd></div>)}</dl>
          </section>
        ))}
        {!!advisorHistory.length && <section className="student-details-section">
          <h3>Advisor assignment history</h3>
          <ol className="student-details-advisor-history">{[...advisorHistory].reverse().map((entry, index) => <li key={`${entry.assignedAt || ''}-${index}`}>
            <b>{entry.previousAdvisorName ? `Reassigned from ${entry.previousAdvisorName} to ${entry.advisorName || 'Advisor'}` : `Assigned to ${entry.advisorName || 'Advisor'}`}</b>
            {entry.advisorEmail && <a href={`mailto:${entry.advisorEmail}`}>{entry.advisorEmail}</a>}
            {entry.previousAdvisorEmail && <span>Previous advisor: {entry.previousAdvisorEmail}</span>}
            <time>{dateText(entry.assignedAt)}</time>
          </li>)}</ol>
        </section>}
        {advising && student.studentId && !loading && !error && <ScheduleActivityHistory key={student.studentId} base={base} token={token} studentId={student.studentId} compact/>}
      </div>
    </dialog>
  );
}

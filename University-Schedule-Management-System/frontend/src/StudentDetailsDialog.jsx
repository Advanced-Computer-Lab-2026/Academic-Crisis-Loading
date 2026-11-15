import {useEffect, useId, useRef} from 'react';
import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';
import { DetailHeader, DetailSection, InfoGrid, StepTracker, initialsOf } from './DetailCard.jsx';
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
  const STEPS = ['Draft', 'Ready for Student Review', 'Pending Approval', 'Processed'];
  const wf = titleCase(student.workflowStatus);
  const stepIndex = STEPS.findIndex(x => x.toLowerCase() === wf.toLowerCase());
  const groups = [
    {title: 'Student information', icon: 'user', fields: [
      {label: 'Full name', value: name}, {label: 'GUC email', value: student.email, href: student.email ? `mailto:${student.email}` : undefined},
      {label: 'Student ID', value: student.studentId}, {label: 'Student type', value: titleCase(student.studentType)},
      {label: 'Account status', value: titleCase(student.accountStatus), chip: !!student.accountStatus}
    ]},
    {title: 'University information', icon: 'school', fields: [
      {label: 'Faculty', value: student.faculty}, {label: 'Major', value: student.major}, {label: 'GPA', value: student.gpa},
      {label: 'Current semester', value: student.currentSemester}, {label: 'Study group', value: student.studyGroup},
      {label: 'Academic standing', value: student.academicStanding, chip: !!student.academicStanding},
      {label: 'Enrollment status', value: student.enrollmentStatus}
    ]},
    {title: advising ? 'Advising & scheduling' : 'Scheduling', icon: 'calendar', fields: [
      ...(advising ? [{label: 'Assigned advisor', value: advisor ? advisor.fullName || advisor.name || 'Name unavailable' : 'No advisor assigned'},
        {label: 'Advisor email', value: advisor?.email, href: advisor?.email ? `mailto:${advisor.email}` : undefined}] : []),
      {label: 'Workflow status', value: student.workflowStatus ? wf : '', chip: !!student.workflowStatus},
      {label: 'Blocking step', value: student.blockingStep || 'None'}, {label: 'Last update', value: dateText(student.lastUpdate) === '—' ? '' : dateText(student.lastUpdate)}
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
    <dialog ref={dialogRef} className="student-details-dialog dc-dialog" aria-labelledby={titleId} onKeyDown={keepFocusInDialog}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <DetailHeader kicker="STUDENT PROFILE" title={name} subtitle={[student.studentId, student.email].filter(Boolean).join(' · ') || 'Student details'}
        avatar={initialsOf(name)} titleId={titleId} onClose={onClose} closeRef={closeRef} closeLabel="Close student details"
        chips={[student.workflowStatus && {status: wf, label: wf}, student.studentType && {status: titleCase(student.studentType), category: advising ? 'a' : 'p', label: titleCase(student.studentType)}]} />
      <div className="dc-body student-details-body" aria-busy={loading}>
        {loading && <p className="student-details-loading" role="status">Loading student details…</p>}
        {error && <div className="notice error-notice" role="alert"><div><p>{error}</p>{onRetry && <button type="button" className="quiet-button" onClick={onRetry}>Try again</button>}</div></div>}
        {advising && stepIndex >= 0 && <StepTracker steps={STEPS} current={stepIndex} />}
        {groups.map(group => (
          <DetailSection key={group.title} title={group.title} icon={group.icon}>
            <InfoGrid items={group.fields} />
          </DetailSection>
        ))}
        {!!advisorHistory.length && <DetailSection title="Advisor assignment history" icon="history" count={advisorHistory.length}>
          <ol className="dc-timeline">{[...advisorHistory].reverse().map((entry, index) => <li key={`${entry.assignedAt || ''}-${index}`} className={index === 0 ? 'now' : ''}>
            <b>{entry.previousAdvisorName ? `Reassigned from ${entry.previousAdvisorName} to ${entry.advisorName || 'Advisor'}` : `Assigned to ${entry.advisorName || 'Advisor'}`}</b>
            {entry.advisorEmail && <a href={`mailto:${entry.advisorEmail}`}>{entry.advisorEmail}</a>}
            {entry.previousAdvisorEmail && <span>Previous advisor: {entry.previousAdvisorEmail}</span>}
            <time>{dateText(entry.assignedAt)}</time>
          </li>)}</ol>
        </DetailSection>}
        {advising && student.studentId && !loading && !error && <ScheduleActivityHistory key={student.studentId} base={base} token={token} studentId={student.studentId} compact/>}
      </div>
    </dialog>
  );
}
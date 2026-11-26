import {scheduleStatusTone} from './scheduleStatus.js';
import './advising-summary-view.css';

const initialsOf = name => String(name || '?').trim().split(/\s+/).filter(word => !/^(dr|eng|prof)\.?$/i.test(word)).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
const Svg = ({children, size = 18}) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ICONS = {
  reason: <Svg><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></Svg>,
  gpa: <Svg><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></Svg>,
  standing: <Svg><circle cx="12" cy="8" r="5"/><path d="m8.5 12.5-1.5 8.5 5-3 5 3-1.5-8.5"/></Svg>,
  hours: <Svg><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></Svg>,
  schedule: <Svg><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/></Svg>,
  cap: <Svg><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/></Svg>,
  close: <Svg size={18}><path d="m6 6 12 12M18 6 6 18"/></Svg>,
  back: <Svg size={16}><path d="M19 12H5m0 0 7 7m-7-7 7-7"/></Svg>
};

/**
 * Advising summary of one advising student (Req. 59): advising reason, credit-hour allowance,
 * schedule status and bachelor-project eligibility.
 * inline  -> shown inside a directory's detail panel instead of a modal.
 * onClose -> the × closes the whole panel; onBack (optional) adds "Back to student details".
 */
export default function AdvisingSummaryDetailsDialog({selected, student, loading = false, error = '', onClose, onBack, inline = false}) {
  const project = selected?.bachelorProject || {};
  const allowance = selected?.allowance || {};
  const name = student?.fullName || selected?.fullName || 'Advising summary';
  const studentId = student?.studentId || selected?.studentId;
  const advisor = selected?.assignedAdvisor?.fullName;
  const tone = scheduleStatusTone(selected?.scheduleStatus);
  const courseGroups = [
    {key: 'failedCourses', title: 'Failed courses', detail: 'Semesters 1–6', empty: 'None failed'},
    {key: 'unattendedCourses', title: 'Not yet taken', detail: 'Semesters 1–6', empty: 'All taken'},
    {key: 'missingEnglish', title: 'English missing', detail: 'Including RPW', empty: 'All complete'}
  ];

  const body = loading ? <div className="asv-state" role="status"><span className="asv-spinner" aria-hidden="true"/>Loading advising summary…</div>
    : error ? <div className="asv-state is-error" role="alert">{error}</div>
    : !selected ? <div className="asv-state">No advising summary is available for this student.</div>
    : <>
      <dl className="asv-tiles">
        <div className="is-violet"><dt><span>{ICONS.reason}</span>Advising reason</dt><dd>{selected.advisingReason || '—'}</dd></div>
        <div className="is-blue"><dt><span>{ICONS.gpa}</span>GPA</dt><dd>{selected.gpa ?? '—'}</dd></div>
        <div className={allowance.isProbation ? 'is-red' : 'is-green'}><dt><span>{ICONS.standing}</span>Academic standing</dt><dd>{selected.academicStanding || '—'}</dd></div>
      </dl>

      <section className="asv-card" aria-labelledby="asv-allowance">
        <header><span className="asv-card-icon">{ICONS.hours}</span><h3 id="asv-allowance">Credit-hour allowance</h3></header>
        <div className="asv-allowance">
          <div className="asv-big"><strong>{allowance.creditHourAllowance ?? '—'}</strong><span>{allowance.creditHourAllowance != null ? 'hours allowed' : 'Not available'}</span></div>
          <div className="asv-allowance-facts">
            {allowance.standardAllowance != null && <span className="asv-chip">Standard {allowance.standardAllowance} h</span>}
            <span className={`asv-chip ${allowance.canReceiveExtraHours ? 'is-green' : 'is-red'}`}>{allowance.canReceiveExtraHours ? 'Extra hours allowed' : 'No extra hours'}</span>
          </div>
        </div>
        {allowance.note && <p className="asv-note">{allowance.note}</p>}
      </section>

      <section className="asv-card" aria-labelledby="asv-schedule">
        <header><span className="asv-card-icon">{ICONS.schedule}</span><h3 id="asv-schedule">Schedule status</h3><span className={`admin-directory-badge ${tone}`}>{selected.scheduleStatus || '—'}</span></header>
        <dl className="asv-facts">
          <div><dt>Blocking step</dt><dd>{selected.blockingStep || 'None'}</dd></div>
          <div><dt>Last update</dt><dd>{selected.lastUpdate ? new Date(selected.lastUpdate).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}) : '—'}</dd></div>
        </dl>
      </section>

      <section className={`asv-card asv-bachelor ${project.eligible ? 'is-eligible' : 'is-ineligible'}`} aria-labelledby="asv-bachelor">
        <header>
          <span className="asv-card-icon">{ICONS.cap}</span>
          <div><h3 id="asv-bachelor">Bachelor-project eligibility</h3><small>Semester 1–6 courses and English requirements</small></div>
          <span className={`asv-verdict ${project.eligible ? 'is-yes' : 'is-no'}`}><i aria-hidden="true">{project.eligible ? '✓' : '!'}</i>{project.eligible ? 'Eligible' : 'Not eligible'}</span>
        </header>
        {project.eligible
          ? <p className="asv-verdict-text is-yes">English requirements are complete and no more than two semester 1–6 courses are failed or outstanding.</p>
          : (project.reasons || []).length > 0 && <ul className="asv-reasons">{project.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        <div className="asv-groups">{courseGroups.map(({key, title, detail, empty}) => {
          const courses = project[key] || [];
          return <div className={`asv-group${courses.length ? ' has-items' : ''}`} key={key}>
            <div className="asv-group-head"><div><b>{title}</b><small>{detail}</small></div><span>{courses.length}</span></div>
            {courses.length ? <ul>{courses.map((course, index) => <li key={`${course.code}-${index}`} title={course.name || undefined}><b>{course.code}</b>{course.name && <span>{course.name}</span>}</li>)}</ul> : <p>{empty}</p>}
          </div>;
        })}</div>
      </section>
    </>;

  const panel = <section className={`asv${inline ? ' is-inline' : ' is-modal'}`} role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : 'true'} aria-labelledby="asv-title" aria-busy={loading}>
    {onBack && <button type="button" className="asv-back" onClick={onBack}>{ICONS.back}Back to student details</button>}
    <header className="asv-head">
      <span className="asv-avatar" aria-hidden="true">{initialsOf(name)}</span>
      <div className="asv-head-copy">
        <span className="asv-kicker">ADVISING SUMMARY</span>
        <h2 id="asv-title">{name}</h2>
        <p>{[studentId, advisor ? `Advisor: ${advisor}` : selected && !loading ? 'No assigned advisor' : null].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" className="asv-close" aria-label={inline ? 'Close student details' : 'Close advising summary'} title="Close" onClick={onClose}>{ICONS.close}</button>
    </header>
    <div className="asv-body">{body}</div>
    {!inline && <footer className="asv-foot"><button type="button" className="secondary-button" onClick={onClose}>Close</button></footer>}
  </section>;

  return inline ? panel : <div className="advising-summary-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>{panel}</div>;
}

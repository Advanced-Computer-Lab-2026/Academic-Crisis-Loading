import './student-detail-panel.css';

const show = v => v === undefined || v === null || v === '' ? '—' : String(v);

const ICONS = {
  gpa: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  semester: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  group: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6 6 0 0 1 3 5.5',
  standing: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 14 7 21l5-3 5 3-1.5-7',
  schedule: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  advisor: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  student: 'm2 9 10-5 10 5-10 5zM6 11.5V16c3 2.5 9 2.5 12 0v-4.5M22 9v6',
  check: 'm5 12 5 5 9-10',
  alert: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  advising: 'M9 4h6l1 2h3v15H5V6h3zM9 11h6M9 15h4'
};

function Icon({name}) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]}/></svg>;
}

function Card({tone, icon, heading, children}) {
  return <section className={`sdp-card sdp-${tone}`}>
    <h3><span className="sdp-icon"><Icon name={icon}/></span>{heading}</h3>
    {children}
  </section>;
}

function Fields({items}) {
  return <dl className="sdp-fields">{items.map(([label, val]) => <div key={label}><dt>{label}</dt><dd>{val}</dd></div>)}</dl>;
}

// advisingFacts (optional): [label, value] pairs shown in an "Advising information" card.
export default function StudentDetailPanel({student, loading, statusTone, formatDate, formatTitle, initials, advisingFacts}) {
  const advising = student.studentType === 'advising';
  const advisor = student.assignedAdvisor;
  const account = String(student.accountStatus || '').toLowerCase();
  const accountTone = account === 'active' ? 'green' : account === 'inactive' ? 'red' : 'neutral';
  const stats = [
    ['violet', 'gpa', 'GPA', student.gpa],
    ['blue', 'semester', 'Current semester', student.currentSemester],
    ['teal', 'group', 'Study group', student.studyGroup],
    ['amber', 'standing', 'Academic standing', student.academicStanding]
  ];

  return <div className="sdp" aria-busy={loading}>
    {loading && <p className="sdp-loading" role="status">Loading student details…</p>}

    <dl className="sdp-stats">{stats.map(([tone, icon, label, val]) => <div className={`sdp-stat sdp-${tone}`} key={label}>
      <dt><Icon name={icon}/>{label}</dt><dd>{show(val)}</dd>
    </div>)}</dl>

    {/* Order: who the student is, who advises them, their advising facts, then where their schedule stands. */}
    <Card tone="blue" icon="student" heading="Student & university">
      <Fields items={[
        ['Student ID', show(student.studentId)],
        ['Faculty', show(student.faculty)],
        ['Major', show(student.major)],
        ['Student type', <span className="sdp-pill sdp-violet">{formatTitle(student.studentType)}</span>],
        ['Account status', <span className={`sdp-pill sdp-${accountTone}`}>{formatTitle(student.accountStatus)}</span>]
      ]}/>
    </Card>

    {advising && <Card tone="violet" icon="advisor" heading="Academic advisor">
      <div className="sdp-advisor">
        <span className="sdp-advisor-avatar" aria-hidden="true">{advisor?.fullName ? initials(advisor.fullName) : '?'}</span>
        <dl>
          <div><dt>Assigned advisor</dt><dd>{advisor?.fullName || 'No advisor assigned'}</dd></div>
          <div><dt>Advisor email</dt><dd>{advisor?.email ? <a href={`mailto:${advisor.email}`}>{advisor.email}</a> : '—'}</dd></div>
        </dl>
      </div>
    </Card>}

    {advisingFacts && <Card tone="amber" icon="advising" heading="Advising information">
      <Fields items={advisingFacts}/>
    </Card>}

    <Card tone="teal" icon="schedule" heading="Scheduling">
      <Fields items={[
        ['Workflow status', <span className={`sdp-pill sdp-${statusTone || 'neutral'}`}>{show(student.workflowStatus)}</span>],
        ['Last update', formatDate(student.lastUpdate)]
      ]}/>
      <div className={`sdp-blocking sdp-${student.blockingStep ? 'orange' : 'green'}`}>
        <Icon name={student.blockingStep ? 'alert' : 'check'}/>
        <div><span>Blocking step</span><b>{student.blockingStep ? formatTitle(student.blockingStep) : 'None'}</b></div>
      </div>
    </Card>
  </div>;
}

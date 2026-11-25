import { Segments, useEnhanced } from './Enhanced.jsx';
import { useId, useRef, useState } from 'react';
import AdvisorAssignments from './AdvisorAssignments.jsx';
import AdvisorMembershipPage from './AdvisorMembershipPage.jsx';
import './advisor-management.css';

const tabs = [
  { id: 'assignments', label: 'Student assignments' },
  { id: 'membership', label: 'Advisor membership' }
];

export default function AdvisorManagementPage({ base, token, user }) {
  const enhanced = useEnhanced();
  const [tab, setTab] = useState('assignments');
  const [studentCount, setStudentCount] = useState('Loading students…');
  const [membershipRevision, setMembershipRevision] = useState(0);
  const tabRefs = useRef([]);
  const id = useId();

  function navigateTabs(event, index) {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  }

  if (enhanced) return <section className="eh-page" aria-label="Advisor management">
    <Segments label="Advisor management" value={tab} onChange={setTab} options={tabs.map(item => [item.id, item.label])}/>
    <div hidden={tab !== 'assignments'}><AdvisorAssignments base={base} token={token} embedded onCountChange={setStudentCount} membershipRevision={membershipRevision}/></div>
    <div hidden={tab !== 'membership'}><AdvisorMembershipPage base={base} token={token} user={user} embedded onMembershipChange={() => setMembershipRevision(value => value + 1)}/></div>
  </section>;

  return <section className="advisor-management-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head student-directory-header"><div className="student-directory-title-row">
      <h1 id={`${id}-title`}>Advisor management</h1>
      {tab === 'assignments' && <p className="student-directory-count" role="status" aria-live="polite">{studentCount}</p>}
    </div></div>
    <div className="advisor-management-tabs" role="tablist" aria-label="Advisor management">
      {tabs.map((item, index) => <button key={item.id} ref={element => { tabRefs.current[index] = element; }}
        type="button" role="tab" id={`${id}-${item.id}-tab`} aria-selected={tab === item.id}
        aria-controls={`${id}-${item.id}-panel`} tabIndex={tab === item.id ? 0 : -1}
        onClick={() => setTab(item.id)} onKeyDown={event => navigateTabs(event, index)}>{item.label}</button>)}
    </div>
    <div role="tabpanel" id={`${id}-assignments-panel`} aria-labelledby={`${id}-assignments-tab`} hidden={tab !== 'assignments'}>
      <AdvisorAssignments base={base} token={token} embedded onCountChange={setStudentCount} membershipRevision={membershipRevision}/>
    </div>
    <div role="tabpanel" id={`${id}-membership-panel`} aria-labelledby={`${id}-membership-tab`} hidden={tab !== 'membership'}>
      <AdvisorMembershipPage base={base} token={token} user={user} embedded onMembershipChange={() => setMembershipRevision(value => value + 1)}/>
    </div>
  </section>;
}

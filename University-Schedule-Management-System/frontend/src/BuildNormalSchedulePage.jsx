import { useState } from 'react';
import ScheduleTemplatesPage from './ScheduleTemplatesPage.jsx';
import AssignGroupForm from './AssignGroupForm.jsx';
import ProcessedSchedulePage from './ProcessedSchedulePage.jsx';
import './AdvisingScheduleBuilder.css';

// Coordinator: schedule templates and group assignment in one page.
const TABS = [['template', 'Schedule template'], ['assign', 'Assign / reassign group'], ['weekly', 'Weekly schedule']];

export default function BuildNormalSchedulePage({ base, token, user, ResultPanel }) {
  const [tab, setTab] = useState('template');
  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Build normal student schedule</div>
          <h1>Build normal student schedule</h1>
        </div>
      </div>
      <div className="asb-tabs" role="tablist">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'template' && <ScheduleTemplatesPage base={base} token={token} />}
        {tab === 'assign' && <div className="action-stack"><AssignGroupForm base={base} token={token} ResultPanel={ResultPanel} /></div>}
        {tab === 'weekly' && <ProcessedSchedulePage base={base} token={token} user={user} mode="weekly" allowStudentSelection embedded />}
      </div>
    </section>
  );
}
import { useState } from 'react';
import BachelorProjectPage from './BachelorProjectPage.jsx';
import AcademicHistoryPage from './AcademicHistoryPage.jsx';
import TranscriptPage from './TranscriptPage.jsx';
import ExtraHoursRequestHistoryPage from './ExtraHoursRequestHistoryPage.jsx';
import './advisingschedulebuilder.css';

// Advisor / Coordinator: bachelor project, academic history, transcript and extra-hours history in one page.
export const RECORD_TABS = [
  ['bachelor', 'Add bachelor project'],
  ['history', 'Academic history'],
  ['transcript', 'Academic transcript'],
  ['extra', 'Extra-hours request history']
];

export default function StudentRecordsPage({ base, token, user, role, transcriptItem, initialTab = 'bachelor' }) {
  const [tab, setTab] = useState(initialTab);
  return (
    <section className="schedule-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Student records</div>
          <h1>Student records</h1>
        </div>
      </div>
      <div className="asb-tabs" role="tablist">
        {RECORD_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'bachelor' && <BachelorProjectPage base={base} token={token} role={role} />}
        {tab === 'history' && <AcademicHistoryPage base={base} token={token} user={user} />}
        {tab === 'transcript' && <TranscriptPage item={transcriptItem} base={base} token={token} user={user} />}
        {tab === 'extra' && <ExtraHoursRequestHistoryPage key={token} base={base} token={token} role={role} />}
      </div>
    </section>
  );
}

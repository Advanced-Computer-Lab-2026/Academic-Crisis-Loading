import ExtraHoursPage from './ExtraHoursPage.jsx';
import ExtraHoursRequestHistoryPage from './ExtraHoursRequestHistoryPage.jsx';
import ExtraHoursFinancialRecordsPage from './Extrahoursfinancialrecordspage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: extra credit-hours requests, their decision history and the financial records.
// `studentCode` (the student chosen in the hub) is handed to every sub-tab so each one searches that student.
export default function ExtraCreditPage({ base, token, role, studentCode = '', initialTab = 'requests' }) {
  return (
    <TabHub title="Extra credit" initialTab={initialTab} tabs={[
      ['requests', 'Extra credit-hours requests', () => <ExtraHoursPage base={base} token={token} studentCode={studentCode} />],
      ['history', 'Extra-hours request history', () => <ExtraHoursRequestHistoryPage key={token} base={base} token={token} role={role} studentCode={studentCode} />],
      ['finance', 'Extra-hours financial records', () => <ExtraHoursFinancialRecordsPage base={base} token={token} studentCode={studentCode} />]
    ]} />
  );
}

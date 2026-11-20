import ExtraHoursPage from './ExtraHoursPage.jsx';
import ExtraHoursRequestHistoryPage from './ExtraHoursRequestHistoryPage.jsx';
import ExtraHoursFinancialRecordsPage from './Extrahoursfinancialrecordspage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: extra credit-hours requests, their decision history and the financial records.
export default function ExtraCreditPage({ base, token, role, initialTab = 'requests' }) {
  return (
    <TabHub title="Extra credit" initialTab={initialTab} tabs={[
      ['requests', 'Extra credit-hours requests', () => <ExtraHoursPage base={base} token={token} />],
      ['history', 'Extra-hours request history', () => <ExtraHoursRequestHistoryPage key={token} base={base} token={token} role={role} />],
      ['finance', 'Extra-hours financial records', () => <ExtraHoursFinancialRecordsPage base={base} token={token} />]
    ]} />
  );
}

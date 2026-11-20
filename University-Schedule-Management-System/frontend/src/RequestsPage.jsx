import AdvisingSlotChangeRequests from './AdvisingSlotChangeRequests.jsx';
import RemovalRequestsPage from './RemovalRequestsPage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: slot-change and mandatory-course removal requests.
export default function RequestsPage({ base, token, user, initialTab = 'slot', removalSelection = null }) {
  return (
    <TabHub title="Slot change and mandatory courses requests" initialTab={initialTab} tabs={[
      ['slot', 'Slot change requests', () => <AdvisingSlotChangeRequests base={base} token={token} user={user} />],
      ['removal', 'Mandatory-course removal requests', () => <RemovalRequestsPage key={removalSelection?.requestId || 'all'} base={base} token={token} initialSelection={removalSelection} />]
    ]} />
  );
}
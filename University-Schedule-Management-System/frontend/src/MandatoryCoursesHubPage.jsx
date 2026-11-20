import MandatoryCoursesPage from './MandatoryCoursesPage.jsx';
import RemovalRequestsPage from './RemovalRequestsPage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: mandatory-course candidates and the removal requests for them, one tab each.
export default function MandatoryCoursesHubPage({ base, token, initialTab = 'candidates', removalSelection = null }) {
  return (
    <TabHub title="Mandatory courses and removal requests" initialTab={initialTab} tabs={[
      ['candidates', 'Mandatory course candidates', () => <MandatoryCoursesPage base={base} token={token} />],
      ['removal', 'Mandatory-course removal requests', () => <RemovalRequestsPage key={removalSelection?.requestId || 'all'} base={base} token={token} initialSelection={removalSelection} />]
    ]} />
  );
}

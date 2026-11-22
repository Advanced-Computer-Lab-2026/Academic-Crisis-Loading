import GraduationPlansPage from './GraduationPlansPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: graduation plans and exit-exam requests.
export default function ExitGraduationPage({ base, token, initialTab = 'plans' }) {
  return (
    <TabHub title="Exit and graduation plan" initialTab={initialTab} tabs={[
      ['plans', 'Search / filter submitted graduation plans', () => <GraduationPlansPage base={base} token={token} />],
      ['exit', 'Exit-exam requests', () => <ExitExamRequestsPage base={base} token={token} />]
    ]} />
  );
}

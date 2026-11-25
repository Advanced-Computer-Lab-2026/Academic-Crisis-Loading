import GraduationPlansPage from './GraduationPlansPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import TabHub from './TabHub.jsx';

// Coordinator: graduation plans and exit-exam requests.
// `studentCode` (the student chosen in the hub) is handed to every sub-tab so each one searches that student.
export default function ExitGraduationPage({ base, token, studentCode = '', initialTab = 'plans' }) {
  return (
    <TabHub title="Exit and graduation plan" initialTab={initialTab} tabs={[
      ['plans', 'Search / filter submitted graduation plans', () => <GraduationPlansPage base={base} token={token} studentCode={studentCode} />],
      ['exit', 'Exit-exam requests', () => <ExitExamRequestsPage base={base} token={token} studentCode={studentCode} />]
    ]} />
  );
}

import { useCallback, useMemo, useState } from 'react';
import TabHub from './TabHub.jsx';
import { EnhancedContext, Segments } from './Enhanced.jsx';
import { hubAddress } from './hubs.js';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ExtraHoursJourneyPage from './ExtraHoursJourneyPage.jsx';
import ExtraHoursPaymentHistoryPage from './ExtraHoursPaymentHistoryPage.jsx';
import SemesterPaymentFlow from './SemesterPaymentFlow.jsx';
import WalletPage from './WalletPage.jsx';
import MyWeeklySchedule from './MyWeeklySchedule.jsx';
import StudentSlotChangePage from './StudentSlotChangePage.jsx';
import StudentScheduleListPage from './StudentScheduleListPage.jsx';
import ScheduleActivityHistoryPage from './ScheduleActivityHistoryPage.jsx';
import MandatoryCoursesPage from './MandatoryCoursesPage.jsx';
import RemovalRequestsPage from './RemovalRequestsPage.jsx';

function MandatoryAndRemoval({ base, token, removalSelection }) {
  const [view, setView] = useState(removalSelection ? 'removal' : 'candidates');
  return <>
    <Segments label="Mandatory courses and removal requests" value={view} onChange={setView} options={[['candidates', 'Mandatory course candidates'], ['removal', 'Mandatory-course removal requests']]}/>
    {view === 'candidates' ? <MandatoryCoursesPage base={base} token={token}/> : <RemovalRequestsPage base={base} token={token} initialSelection={removalSelection}/>}
  </>;
}

// Page of a sidebar group: every service of the group, one tab each, in its enhanced layout.
export default function EnhancedHub({ hub, role, base, token, user, removalSelection, onNavigate, renderPage }) {
  const context = useMemo(() => ({ embedded: true }), []);
  const [success, setSuccess] = useState(''); // kept here so it outlives the move to another tab
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const [payment, setPayment] = useState(null); // the semester being paid
  // A successful payment leads to the payment history.
  const showPaid = message => { setPayment(null); setSuccess(message); onNavigate(hubAddress('finance', 'extra-hours-payment-history')); };
  const [visit, setVisit] = useState(0); // pressing the open tab again opens it again
  const open = id => { if (id === hub.id) setVisit(count => count + 1); onNavigate(hubAddress(hub.key, id)); };
  const own = {
    31: () => role === 'advising-student'
      ? <MyWeeklySchedule base={base} token={token} user={user} onSubmitted={message => { setSuccess(message); open('119'); }}/>
      : <StudentScheduleListPage base={base} token={token} user={user} embedded/>,
    89: () => <WalletPage key={visit} base={base} token={token} user={user}/>,
    90: () => <ExtraHoursJourneyPage base={base} token={token} onPay={semester => { setSuccess(''); setPayment(semester); }} onPaid={showPaid}/>,
    'extra-hours-payment-history': () => <ExtraHoursPaymentHistoryPage base={base} token={token}/>,
    119: () => <StudentSlotChangePage key={token} base={base} token={token} user={user} onOpenSchedule={() => open('31')}/>,
    123: () => <ScheduleActivityHistoryPage base={base} token={token} embedded/>,
    61: role === 'coordinator' ? () => <MandatoryAndRemoval key={removalSelection?.requestId || 'all'} base={base} token={token} removalSelection={removalSelection}/> : null
  };
  return <EnhancedContext.Provider value={context}>
    <TabHub key={hub.key} className="eh" title={hub.title} hideBreadcrumb help={hub.help && <ol>{hub.help.map(([name, text]) => <li key={name}><b>{name}:</b> {text}</li>)}</ol>} onBackToDashboard={() => onNavigate('home')} activeTab={hub.id} onTabChange={open}
      tabs={hub.tabs.map(([id, label]) => [id, label, () => <div className="eh-tab" key={id}>{own[id] ? own[id]() : renderPage(id)}</div>])}/>
    {payment && <SemesterPaymentFlow base={base} token={token} user={user} payment={payment} onClose={() => setPayment(null)} onNotice={setSuccess} onSettled={showPaid}/>}
    {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss notification"/>}
  </EnhancedContext.Provider>;
}

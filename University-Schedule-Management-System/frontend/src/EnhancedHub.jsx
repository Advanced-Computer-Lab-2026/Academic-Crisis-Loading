import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TabHub from './TabHub.jsx';
import { DetailHead, DetailSection, Directory, EnhancedContext, Segments } from './Enhanced.jsx';
import SearchBar from './SearchBar.jsx';
import { hubAddress, selectStudent } from './hubs.js';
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
import AdvisingSummaryDetailsDialog from './AdvisingSummaryDetailsDialog.jsx';

function MandatoryAndRemoval({ base, token, removalSelection, studentId, studentCode }) {
  // A request opened from elsewhere wins; otherwise the chosen student scopes the removal requests.
  const selection = removalSelection || (studentCode ? { studentId, studentCode } : null);
  const [view, setView] = useState(removalSelection ? 'removal' : 'candidates');
  return <>
    <Segments label="Mandatory courses and removal requests" value={view} onChange={setView} options={[['candidates', 'Mandatory course candidates'], ['removal', 'Mandatory-course removal requests']]}/>
    {view === 'candidates' ? <MandatoryCoursesPage base={base} token={token} studentCode={studentCode}/> : <RemovalRequestsPage base={base} token={token} initialSelection={selection}/>}
  </>;
}

const nameOf = s => s.fullName || s.name || 'Student';
const idOf = s => String(s.id || s._id);

// First tab of the 'Advising students' hub: only the students that are being advised. Picking one scopes every other tab to that student.
function StudentsTab({ base, token, students, loading, error, onRetry, selectedId, onSelect, onClear }) {
  const [query, setQuery] = useState('');
  const [summaryView, setSummaryView] = useState(null);
  const summaryRequest = useRef(0);
  const q = query.trim().toLowerCase();
  const shown = students.filter(s => `${nameOf(s)} ${s.studentId || ''} ${s.studentEmail || s.email || ''} ${s.major || ''}`.toLowerCase().includes(q));
  const chosen = students.find(s => idOf(s) === selectedId);

  useEffect(() => () => { summaryRequest.current += 1; }, []);

  async function openSummary(student) {
    const requestId = ++summaryRequest.current;
    setSummaryView({ student, selected: null, loading: true, error: '' });
    try {
      const response = await fetch(`${String(base || '').replace(/\/$/, '')}/api/advising-summary?search=${encodeURIComponent(student.studentId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) throw Error('The server returned a non-JSON response. Check the API route and backend connection.');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || 'Unable to load the advising summary.');
      const summaries = Array.isArray(data.students) ? data.students : [];
      const selected = summaries.find(item => idOf(item) === idOf(student));
      if (!selected) throw Error('No advising summary was found for this student.');
      if (requestId === summaryRequest.current) setSummaryView({ student, selected, loading: false, error: '' });
    } catch (requestError) {
      if (requestId === summaryRequest.current) setSummaryView({ student, selected: null, loading: false, error: requestError.message });
    }
  }

  function closeSummary() {
    summaryRequest.current += 1;
    setSummaryView(null);
  }

  return <div className="eh-students">
    <SearchBar value={query} onChange={value => { setQuery(value); closeSummary(); }} ariaLabel="Search advising students" placeholder="Search by student name, ID, email or major"/>
    <Directory className="eh-advising-students" label="Advising students" head="Advising students" note={`${students.length} advising · ${shown.length} matching`}
      columns={['Student', 'Student ID', 'Email', 'Major', '']} template="minmax(230px, 1.4fr) minmax(120px, .75fr) minmax(180px, 1.1fr) minmax(100px, .7fr) minmax(150px, .8fr)" loading={loading} loadingLabel="Loading advising students…" error={error} onRetry={onRetry}
      empty={query ? `No advising students match “${query}”.` : 'No advising students.'}
      rows={shown.map(s => ({ id: idOf(s), name: nameOf(s), sub: s.studentId, label: `Select ${nameOf(s)}`, cells: [s.studentId, s.studentEmail || s.email || '—', s.major || '—'], action: <button type="button" className="secondary-button" disabled={!s.studentId} onClick={() => openSummary(s)}>Advising summary</button> }))}
      selectedId={summaryView ? idOf(summaryView.student) : selectedId} onSelect={row => onSelect(row.id)} detailLabel="Advising summary"
      detail={summaryView
        ? <AdvisingSummaryDetailsDialog inline student={summaryView.student} selected={summaryView.selected} loading={summaryView.loading} error={summaryView.error} onClose={closeSummary}/>
        : chosen && <>
        <DetailHead name={nameOf(chosen)} kicker="SELECTED STUDENT" sub={[chosen.studentId, chosen.studentEmail || chosen.email, chosen.major].filter(Boolean).join(' · ')} onClose={onClear}/>
        <DetailSection title="Student data" fields={[['Student ID', chosen.studentId], ['Email', chosen.studentEmail || chosen.email], ['Major', chosen.major]]}/>
      </>}/>
  </div>;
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
  // Hubs with scope 'student': the list of advising students, loaded once and shared by the tabs.
  const scoped = hub.scope === 'student';
  const [list, setList] = useState({ students: [], loading: scoped, error: '' });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!scoped) return undefined;
    const controller = new AbortController();
    setList(current => ({ ...current, loading: true, error: '' }));
    fetch(`${base}/api/advisors/students`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async response => { const data = await response.json().catch(() => ({})); if (!response.ok) throw Error(data.message || 'Unable to load advising students'); return data; })
      .then(data => { if (!controller.signal.aborted) setList({ students: data.students || [], loading: false, error: '' }); })
      .catch(e => { if (!controller.signal.aborted) setList({ students: [], loading: false, error: e.message }); });
    return () => controller.abort();
  }, [scoped, base, token, reload]);
  const chosen = scoped && hub.student ? list.students.find(s => idOf(s) === hub.student) : null;
  const pickStudent = id => { selectStudent(hub.key, id); onNavigate(hubAddress(hub.key, '64')); }; // a chosen student opens on 'Build advising schedule'
  const clearStudent = () => { selectStudent(hub.key, ''); onNavigate(hubAddress(hub.key, '6')); };
  const own = {
    6: scoped ? () => <StudentsTab base={base} token={token} students={list.students} loading={list.loading} error={list.error} onRetry={() => setReload(n => n + 1)} selectedId={hub.student} onSelect={pickStudent} onClear={clearStudent}/> : null,
    31: () => role === 'advising-student'
      ? <MyWeeklySchedule base={base} token={token} user={user} onSubmitted={message => { setSuccess(message); open('119'); }}/>
      : <StudentScheduleListPage base={base} token={token} user={user} embedded/>,
    89: () => <WalletPage key={visit} base={base} token={token} user={user}/>,
    90: () => <ExtraHoursJourneyPage base={base} token={token} onPay={semester => { setSuccess(''); setPayment(semester); }} onPaid={showPaid}/>,
    'extra-hours-payment-history': () => <ExtraHoursPaymentHistoryPage base={base} token={token}/>,
    119: () => <StudentSlotChangePage key={token} base={base} token={token} user={user} onOpenSchedule={() => open('31')}/>,
    123: () => <ScheduleActivityHistoryPage base={base} token={token} embedded studentId={chosen?.studentId || undefined}/>,
    61: role === 'coordinator' ? () => <MandatoryAndRemoval key={removalSelection?.requestId || 'all'} base={base} token={token} removalSelection={removalSelection} studentId={hub.student || undefined} studentCode={chosen?.studentId || undefined}/> : null
  };
  return <EnhancedContext.Provider value={context}>
    <TabHub key={hub.key} className="eh" title={hub.title} hideBreadcrumb help={hub.help && <ol>{hub.help.map(([name, text]) => <li key={name}><b>{name}:</b> {text}</li>)}</ol>} onBackToDashboard={() => onNavigate('home')} activeTab={hub.id} onTabChange={open}
      tabs={hub.tabs.map(([id, label]) => [id, label, () => {
        const pageId = id === hub.id && hub.sub ? hub.sub : id; // a tab with a second row of tabs shows the chosen one
        const student = scoped && id !== '6' && hub.student ? hub.student : '';
        // Wait for the student list so a tab never flashes everyone's data before it is scoped to the chosen student.
        if (student && !chosen && list.loading) return <div className="eh-tab" key={id}><div className="workflow-state">Loading student…</div></div>;
        return <div className="eh-tab" key={id}>
          {student && <div className="eh-student-bar" role="status"><span>Showing data of <b>{chosen ? nameOf(chosen) : 'the selected student'}</b>{chosen?.studentId ? ` · ${chosen.studentId}` : ''}</span><button type="button" className="secondary-button" onClick={() => open('6')}>Change student</button></div>}
          {id === hub.id && hub.subtabs && <Segments label={label} value={hub.sub} onChange={sub => onNavigate(hubAddress(hub.key, hub.id, sub))} options={hub.subtabs}/>}
          <Fragment key={`${pageId}-${student}`}>{own[pageId] ? own[pageId]() : renderPage(pageId, student, chosen)}</Fragment>
        </div>;
      }])}/>
    {payment && <SemesterPaymentFlow base={base} token={token} user={user} payment={payment} onClose={() => setPayment(null)} onNotice={setSuccess} onSettled={showPaid}/>}
    {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss notification"/>}
  </EnhancedContext.Provider>;
}

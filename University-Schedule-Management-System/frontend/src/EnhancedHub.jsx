import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TabHub from './TabHub.jsx';
import { DetailSection, Directory, EnhancedContext, initialsOf, Segments } from './Enhanced.jsx';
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
import AdvisorAssignments from './AdvisorAssignments.jsx';
import AdvisorMembershipPage from './AdvisorMembershipPage.jsx';
import './hub-sections.css';

const SECTION_ICONS = {
  send: 'M4 12 20 4l-6 16-3-7zM11 13l9-9',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  plan: 'M9 4h6l1 2h3v15H5V6h3zM9 11h6M9 15h4',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.5 2.5L16 9.5',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  cap: 'm2 9 10-5 10 5-10 5ZM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2'
};

// Second row of a tab as described cards (used when the page defines subtabNotes): icon, name, one-line purpose.
function SectionCards({ label, options, notes, value, onChange }) {
  return <nav className="hs-cards" aria-label={label} style={{ '--hs-count': options.length }}>
    {options.map(([id, name]) => {
      const [icon, text] = notes[id] || [];
      const current = id === value;
      return <button type="button" key={id} className={`hs-card${current ? ' is-current' : ''}`} aria-current={current ? 'page' : undefined} onClick={() => !current && onChange(id)}>
        <span className="hs-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={SECTION_ICONS[icon] || SECTION_ICONS.plan}/></svg></span>
        <span className="hs-copy"><b>{name}</b>{text && <small>{text}</small>}</span>
      </button>;
    })}
  </nav>;
}

const nameOf = s => s.fullName || s.name || 'Student';
const idOf = s => String(s.id || s._id);
const SummaryIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h16M7 20v-8M12 20V4M17 20v-11"/></svg>;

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

  if (selectedId) {
    if (loading) return <div className="workflow-state">Loading student data…</div>;
    if (error) return <div className="eh-state" role="alert"><p>{error}</p><button type="button" className="secondary-button" onClick={onRetry}>Try again</button></div>;
    if (!chosen) return <div className="eh-state" role="alert"><p>The selected student could not be found.</p><button type="button" className="secondary-button" onClick={onClear}>Back to students</button></div>;
    return <section className="eh-selected-student-data" aria-label="Selected student data">
      <DetailSection title="Student data" fields={[
        ['Major', chosen.major],
        ['Advisor', chosen.assignedAdvisor && typeof chosen.assignedAdvisor === 'object'
          ? chosen.assignedAdvisor.fullName || chosen.assignedAdvisor.name || chosen.assignedAdvisor.email
          : chosen.assignedAdvisor],
        ['Schedule status', chosen.scheduleStatus || chosen.workflowStatus]
      ]}/>
    </section>;
  }

  return <div className="eh-students">
    <SearchBar value={query} onChange={value => { setQuery(value); closeSummary(); }} ariaLabel="Search advising students" placeholder="Search by student name, ID, email or major"/>
    <Directory className="eh-advising-students" label="Advising students" head="Advising students" note={`${students.length} advising · ${shown.length} matching`}
      columns={['Student', 'Student ID', 'Email', 'Major', '']} template="minmax(260px, 1.7fr) minmax(150px, 1fr) minmax(300px, 1.45fr) minmax(100px, .65fr) minmax(150px, .7fr)" loading={loading} loadingLabel="Loading advising students…" error={error} onRetry={onRetry}
      empty={query ? `No advising students match “${query}”.` : 'No advising students.'}
      rows={shown.map(s => ({ id: idOf(s), name: nameOf(s), sub: s.studentId, label: `Select ${nameOf(s)}`, cells: [s.studentId, s.studentEmail || s.email || '—', s.major || '—'], action: <button type="button" className="secondary-button" disabled={!s.studentId} onClick={() => openSummary(s)}><SummaryIcon/>Advising summary</button> }))}
      selectedId={summaryView ? idOf(summaryView.student) : selectedId} onSelect={row => onSelect(row.id)} detailLabel="Advising summary"
      detail={summaryView && <AdvisingSummaryDetailsDialog inline student={summaryView.student} selected={summaryView.selected} loading={summaryView.loading} error={summaryView.error} onClose={closeSummary}/>}/>
  </div>;
}

// Page of a sidebar group: every service of the group, one tab each, in its enhanced layout.
// scheduleStudent: a student to open straight away in Student schedules (from a "view the most updated schedule" link).
export default function EnhancedHub({ hub, role, base, token, user, removalSelection, scheduleStudent, onNavigate, onBack, renderPage }) {
  const scoped = hub.scope === 'student';
  const showSearchBarHost = scoped || role === 'coordinator';
  const studentSelected = scoped && Boolean(hub.student);
  const [searchBarTarget, setSearchBarTarget] = useState(null);
  const [tabActionsTarget, setTabActionsTarget] = useState(null);
  const context = useMemo(() => ({ embedded: true, studentSelected, searchBarTarget, tabActionsTarget, onBack }), [studentSelected, searchBarTarget, tabActionsTarget, onBack]);
  const [success, setSuccess] = useState(''); // kept here so it outlives the move to another tab
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const [payment, setPayment] = useState(null); // the semester being paid
  // A successful payment leads to the payment history.
  const showPaid = message => { setPayment(null); setSuccess(message); onNavigate(hubAddress('finance', '90')); };
  const [visit, setVisit] = useState(0); // pressing the open tab again opens it again
  const clearStudent = () => { selectStudent(hub.key, ''); onNavigate(hubAddress(hub.key, '6')); };
  const open = id => {
    if (scoped && id === '6' && hub.student) { clearStudent(); return; }
    if (id === hub.id) setVisit(count => count + 1);
    onNavigate(hubAddress(hub.key, id));
  };
  // Hubs with scope 'student': the list of advising students, loaded once and shared by the tabs.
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
  const pickStudent = id => { selectStudent(hub.key, id); onNavigate(hubAddress(hub.key, '64')); }; // a chosen student opens on 'Schedule Builder'
  const selectedStudentCard = studentSelected && chosen && <div className="asb-student eh-selected-student-card">
    <span className="student-avatar">{initialsOf(nameOf(chosen))}</span>
    <div className="asb-student-info">
      <b>{nameOf(chosen)}</b>
      <span className="asb-student-meta">
        <span>{chosen.studentId || '-'}</span>
        <span>{chosen.major || 'Undeclared'}</span>
        {(chosen.studentEmail || chosen.email) && <span>{chosen.studentEmail || chosen.email}</span>}
      </span>
    </div>
    <button type="button" className="secondary-button" onClick={clearStudent}>Show all students</button>
  </div>;
  const own = {
    6: scoped ? () => <StudentsTab base={base} token={token} students={list.students} loading={list.loading} error={list.error} onRetry={() => setReload(n => n + 1)} selectedId={hub.student} onSelect={pickStudent} onClear={clearStudent}/> : null,
    31: () => role === 'advising-student'
      ? <MyWeeklySchedule base={base} token={token} user={user} onSubmitted={message => { setSuccess(message); open('119'); }}/>
      : <StudentScheduleListPage key={scheduleStudent || chosen?.studentId || 'all'} base={base} token={token} user={user} embedded initialStudentId={scheduleStudent || chosen?.studentId || null}/>,
    89: () => <WalletPage key={visit} base={base} token={token} user={user}/>,
    90: () => <ExtraHoursJourneyPage base={base} token={token} onPay={semester => { setSuccess(''); setPayment(semester); }} onPaid={showPaid}/>,
    'extra-hours-payment-history': () => <ExtraHoursPaymentHistoryPage base={base} token={token}/>,
    119: () => <StudentSlotChangePage key={token} base={base} token={token} user={user} onOpenSchedule={() => open('31')}/>,
    123: () => <ScheduleActivityHistoryPage base={base} token={token} embedded studentId={chosen?.studentId || undefined}/>,
    11: role === 'coordinator' ? () => <AdvisorAssignments base={base} token={token} embedded/> : null,
    'advisor-memberships': role === 'coordinator' ? () => <AdvisorMembershipPage base={base} token={token} user={user} embedded/> : null,
    61: role === 'coordinator' ? () => <MandatoryCoursesPage base={base} token={token} studentCode={chosen?.studentId || undefined}/> : null,
    65: role === 'coordinator' ? () => <RemovalRequestsPage base={base} token={token} initialSelection={removalSelection || (chosen?.studentId ? { studentId: hub.student, studentCode: chosen.studentId } : null)}/> : null
  };
  // helpTabs: the ⓘ shows only on these tabs, in the tab row (otherwise on every tab, beside the title).
  const helpShown = Boolean(hub.help) && (!hub.helpTabs || hub.helpTabs.includes(hub.id));
  return <EnhancedContext.Provider value={context}>
    <TabHub key={hub.key} className={`eh${studentSelected ? ' eh-student-selected' : ''}`} title={hub.title} hideBreadcrumb help={helpShown && <ol>{hub.help.map(([name, text]) => <li key={name}><b>{name}{text ? ':' : ''}</b>{text ? ` ${text}` : ''}</li>)}</ol>} onBackToDashboard={onBack || (() => onNavigate('home'))} activeTab={hub.id} onTabChange={open}
      // No tab-row actions for advisors and advising students, so their ⓘ sits beside the main page title, not in the tab row.
      // Coordinators keep the tab-row slot for page actions, but their ⓘ also sits at the right of the page header.
      helpInHead={role === 'coordinator'}
      tabsActions={role === 'coordinator' ? <div className="tab-hub-tabs-actions" ref={setTabActionsTarget}/> : ['advisor', 'advising-student'].includes(role) ? undefined : <></>}
      beforeTabs={selectedStudentCard}
      tabs={hub.tabs.map(([id, label]) => [id, label, () => {
        const pageId = id === hub.id && hub.sub ? hub.sub : id; // a tab with a second row of tabs shows the chosen one
        const student = scoped && id !== '6' && hub.student ? hub.student : '';
        // Wait for the student list so a tab never flashes everyone's data before it is scoped to the chosen student.
        if (student && !chosen && list.loading) return <div className="eh-tab" key={id}><div className="workflow-state">Loading student…</div></div>;
        const coordinatorRequestPage = role === 'coordinator' && ['61', '63', '65', '83', '84', '109', '111', 'extra-hours-request-history'].includes(String(pageId));
        return <div className={`eh-tab${coordinatorRequestPage ? ' eh-coordinator-requests' : ''}`} key={id}>
          {id === hub.id && hub.subtabs && (hub.subtabNotes
            ? <SectionCards label={label} value={hub.sub} notes={hub.subtabNotes} onChange={sub => onNavigate(hubAddress(hub.key, hub.id, sub))} options={hub.subtabs}/>
            : <Segments className="eh-request-subtabs" label={label} value={hub.sub} onChange={sub => onNavigate(hubAddress(hub.key, hub.id, sub))} options={hub.subtabs}/>)}
          {showSearchBarHost && <div className="eh-student-search-host" ref={setSearchBarTarget}/>}
          <Fragment key={`${pageId}-${student}`}>{own[pageId] ? own[pageId]() : renderPage(pageId, student, chosen)}</Fragment>
        </div>;
      }])}/>
    {payment && <SemesterPaymentFlow base={base} token={token} user={user} payment={payment} onClose={() => setPayment(null)} onNotice={setSuccess} onSettled={showPaid}/>}
    {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss notification"/>}
  </EnhancedContext.Provider>;
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Directory, EnhancedContext, PageHead, Segments } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import SearchBar from './SearchBar.jsx';
import TabHub from './TabHub.jsx';
import AdvisingScheduleBuilderPage from './AdvisingScheduleBuilderPage.jsx';
import AdvisingSlotChangeRequests from './AdvisingSlotChangeRequests.jsx';
import RemovalRequestsPage from './RemovalRequestsPage.jsx';
import BachelorProjectPage from './BachelorProjectPage.jsx';
import ScheduleActivityHistory from './ScheduleActivityHistory.jsx';
import MandatoryCoursesPage from './MandatoryCoursesPage.jsx';
import ExtraHoursPage from './ExtraHoursPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import GraduationPlansPage from './GraduationPlansPage.jsx';
import AcademicHistoryPage from './AcademicHistoryPage.jsx';
import TranscriptPage from './TranscriptPage.jsx';

// Coordinator: pick one advising student, then every tab shows only that student's data.
// Tabs: Build advising schedule, Add bachelor project, Requests (second row: mandatory courses and removal, slot change,
// extra credit-hours, exit-exam, graduation plan), Schedule activity history, Academic history, Transcript.
const REQUEST_VIEWS = [['removal', 'Mandatory courses and removal requests'], ['slot', 'Slot change requests'], ['extra', 'Extra credit-hours requests'], ['exit', 'Exit-exam requests'], ['plans', 'Graduation plan requests']];
const TRANSCRIPT_ITEM = { id: 55, title: 'Academic transcript' };
const dash = v => (v === null || v === undefined || v === '' ? '-' : v);
const statusOf = s => String(s?.scheduleStatus || s?.workflowStatus || '').trim();
const advisorOf = a => (a && typeof a === 'object' ? a.fullName || a.name || a.email : a) || 'Unassigned';

export default function AdvisingStudentsWorkspacePage({ base, token, user }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [student, setStudent] = useState(null);
  const [tab, setTab] = useState('build');
  const [view, setView] = useState('removal'); // open view of the Requests tab
  const embedded = useMemo(() => ({ embedded: true, studentSelected: true }), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${String(base || '').replace(/\/$/, '')}/api/advisors/students`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not load the advising students.');
      setStudents(data.students || []);
    } catch (err) {
      setStudents([]);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => { load(); }, [load]);

  const q = search.trim().toLowerCase();
  const shown = students.filter(s => !q || [s.fullName, s.studentId, s.studentEmail, s.major, statusOf(s)].some(v => String(v || '').toLowerCase().includes(q)));

  if (!student) return <section className="eh-page">
    <PageHead title="Advising students" intro="Choose a student to build their schedule and manage their requests."/>
    <SearchBar value={search} onChange={setSearch} onSubmit={setSearch} ariaLabel="Search advising students" placeholder="Search by student ID, name, GUC email, major or status"/>
    <Directory label="Advising students" head={`${shown.length} student${shown.length === 1 ? '' : 's'}`} loading={loading} loadingLabel="Loading students…" error={error} onRetry={load} empty="No students match your search."
      columns={['Student', 'Student ID', 'Major', 'Advisor', 'Schedule status']} template="minmax(230px, 1.5fr) minmax(120px, .8fr) minmax(90px, .5fr) minmax(150px, 1fr) minmax(150px, 1fr)"
      rows={shown.map((s, i) => ({ id: s.id || i, student: s, name: s.fullName, sub: s.studentId || s.studentEmail, cells: [s.studentId || s.studentEmail, dash(s.major), advisorOf(s.assignedAdvisor)], badge: [dash(s.scheduleStatus), scheduleStatusTone(s.scheduleStatus)] }))}
      onSelect={row => { setTab('build'); setView('removal'); setStudent(row.student); }}/>
  </section>;

  const close = () => { setStudent(null); load(); };
  const panel = node => () => <div className="eh-tab" key={`${student.id}-${tab}`}>{node}</div>;
  return <EnhancedContext.Provider value={embedded}>
    <TabHub key={student.id} className="eh eh-student-selected" hideBreadcrumb title={`${student.fullName} · ${student.studentId || ''}`} onBackToDashboard={close} activeTab={tab} onTabChange={setTab}
      tabs={[
        ['build', 'Build advising schedule', panel(<AdvisingScheduleBuilderPage base={base} token={token} user={user} initialStudent={student} onBack={close} onOpenRemovalRequest={() => { setView('removal'); setTab('requests'); }}/>)],
        ['bachelor', 'Add bachelor project', panel(<BachelorProjectPage base={base} token={token} role="coordinator" studentId={student.studentId}/>)],
        ['requests', 'Requests', panel(<div className="eh-advising-requests">
          <Segments label="Requests" value={view} onChange={setView} options={REQUEST_VIEWS}/>
          {view === 'removal' && <>
            <MandatoryCoursesPage base={base} token={token} studentCode={student.studentId}/>
            <RemovalRequestsPage base={base} token={token} initialSelection={{ studentId: student.id, studentCode: student.studentId }}/>
          </>}
          {view === 'slot' && <AdvisingSlotChangeRequests base={base} token={token} user={user} studentId={student.studentId}/>}
          {view === 'extra' && <ExtraHoursPage base={base} token={token} studentCode={student.studentId}/>}
          {view === 'exit' && <ExitExamRequestsPage base={base} token={token} studentCode={student.studentId}/>}
          {view === 'plans' && <GraduationPlansPage base={base} token={token} studentCode={student.studentId}/>}
        </div>)],
        ['history', 'Schedule activity history', panel(<ScheduleActivityHistory base={base} token={token} studentId={student.studentId} compact/>)],
        ['academic', 'Academic history', panel(<AcademicHistoryPage base={base} token={token} user={user} studentId={student.studentId}/>)],
        ['transcript', 'Transcript', panel(<TranscriptPage item={TRANSCRIPT_ITEM} base={base} token={token} user={user} studentId={student.studentId}/>)]
      ]}/>
  </EnhancedContext.Provider>;
}
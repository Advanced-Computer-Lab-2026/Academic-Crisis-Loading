import { useCallback, useEffect, useMemo, useState } from 'react';
import { DetailHead, Directory, PageHead, Segments } from './Enhanced.jsx';
import SearchBar from './SearchBar.jsx';
import './coordinator-advising-meetings.css';

const API_ROOT = '/api';
const STATUS_LABELS = {
  pending: 'Pending',
  rescheduled: 'Rescheduled',
  held: 'Held',
  accepted: 'Accepted',
  rejected: 'Declined',
  cancelled: 'Cancelled'
};
const TABS = [
  ['all', 'All'],
  ['pending', 'Pending'],
  ['rescheduled', 'Rescheduled'],
  ['held', 'Held'],
  ['accepted', 'Accepted']
];

const endpoint = base => `${String(base || '').replace(/\/$/, '')}${API_ROOT}`;

async function requestJson(url, token) {
  const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error('The server returned an unexpected response.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Could not load advising meeting data.');
  return data;
}

function formatDateTime(value, timezone) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const zone = timezone ? { timeZone: timezone } : {};
  const day = new Intl.DateTimeFormat('en-GB', {
    ...zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(date);
  const time = new Intl.DateTimeFormat('en-GB', {
    ...zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(date);
  return `${day} · ${time}`;
}

function MeetingCard({ meeting, timezone, advisor }) {
  const status = meeting.displayStatus || meeting.status;
  const closed = status === 'rejected' || status === 'cancelled';
  const settled = status === 'held' || closed;
  const activeStep = status === 'pending' ? 1 : 2;
  const steps = [
    { label: 'Request sent', state: 'done' },
    { label: status === 'pending' ? 'Awaiting advisor' : 'Advisor decision', state: status === 'pending' ? 'current' : 'done' },
    {
      label: status === 'held' ? 'Meeting held' : closed ? 'Request closed' : status === 'pending' ? 'Meeting pending' : 'Meeting scheduled',
      state: settled ? 'done' : activeStep === 2 ? 'current' : 'waiting'
    }
  ];
  const requested = meeting.requestedStart && new Date(meeting.requestedStart).getTime() !== new Date(meeting.startsAt).getTime()
    ? formatDateTime(meeting.requestedStart, timezone)
    : null;
  const advisorName = meeting.advisor?.fullName || meeting.advisor?.name || advisor?.fullName || advisor?.name || advisor?.email;

  return (
    <article className="cam-meeting">
      <header className="cam-meeting-head">
        <h3>{meeting.description || 'Advising meeting'}</h3>
        <span className={`cam-status cam-status-${status}`}>{STATUS_LABELS[status] || status}</span>
      </header>
      <ol className={`cam-progress cam-progress-${status}`} aria-label="Meeting progress">
        {steps.map((step, index) => (
          <li key={step.label} className={`is-${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className="cam-progress-dot" aria-hidden="true">{step.state === 'done' ? '✓' : index + 1}</span>
            <b>{step.label}</b>
          </li>
        ))}
      </ol>
      <dl className="cam-meeting-facts">
        <div><dt>Meeting time</dt><dd>{formatDateTime(meeting.startsAt, timezone)}{meeting.endsAt ? ` – ${new Intl.DateTimeFormat('en-GB', { ...(timezone ? { timeZone: timezone } : {}), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(meeting.endsAt))}` : ''}</dd></div>
        {requested && <div><dt>Originally requested</dt><dd>{requested}</dd></div>}
        <div><dt>Advisor</dt><dd>{advisorName || 'Unassigned'}</dd></div>
        <div><dt>Request submitted</dt><dd>{formatDateTime(meeting.createdAt, timezone)}</dd></div>
        {meeting.decidedAt && <div><dt>Last decision</dt><dd>{formatDateTime(meeting.decidedAt, timezone)}</dd></div>}
      </dl>
      {meeting.advisorNote && <p className="cam-meeting-note"><b>Advisor note:</b> {meeting.advisorNote}</p>}
      {meeting.reschedule?.startsAt && (
        <p className="cam-meeting-note">
          <b>Proposed new time:</b> {formatDateTime(meeting.reschedule.startsAt, timezone)}
          {meeting.reschedule.status ? ` · ${STATUS_LABELS[meeting.reschedule.status] || meeting.reschedule.status}` : ''}
          {meeting.reschedule.note ? ` · ${meeting.reschedule.note}` : ''}
        </p>
      )}
    </article>
  );
}

export default function CoordinatorAdvisingMeetingsPage({ base, token }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [majorFilter, setMajorFilter] = useState('');
  const [advisorFilter, setAdvisorFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [meetingData, setMeetingData] = useState(null);
  const [tab, setTab] = useState('all');
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingMeetings, setLoadingMeetings] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [meetingsError, setMeetingsError] = useState('');

  const loadStudents = useCallback(async () => {
    setLoadingStudents(true);
    setStudentsError('');
    try {
      const data = await requestJson(`${endpoint(base)}/advisors/students`, token);
      setStudents(data.students || []);
    } catch (error) {
      setStudentsError(error.message);
    } finally {
      setLoadingStudents(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    if (!selected) {
      setMeetingData(null);
      setMeetingsError('');
      setLoadingMeetings(false);
      return undefined;
    }
    let active = true;
    setMeetingData(null);
    setMeetingsError('');
    setLoadingMeetings(true);
    const ref = selected.id || selected.studentId;
    requestJson(`${endpoint(base)}/advising-meetings/coordinator/student/${encodeURIComponent(ref)}`, token)
      .then(data => { if (active) setMeetingData(data); })
      .catch(error => { if (active) setMeetingsError(error.message); })
      .finally(() => { if (active) setLoadingMeetings(false); });
    return () => { active = false; };
  }, [base, token, selected]);

  const majors = useMemo(() => [...new Set(students.map(student => student.major).filter(Boolean))]
    .sort((a, b) => String(a).localeCompare(String(b))), [students]);
  const advisors = useMemo(() => [...new Map(students
    .filter(student => student.assignedAdvisor?.id)
    .map(student => [String(student.assignedAdvisor.id), student.assignedAdvisor]))
    .values()].sort((a, b) => String(a.fullName || a.email).localeCompare(String(b.fullName || b.email))), [students]);
  const shownStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return students.filter(student => (!query || [
      student.fullName, student.studentId, student.studentEmail, student.major,
      student.assignedAdvisor?.fullName, student.assignedAdvisor?.email
    ].some(value => String(value || '').toLowerCase().includes(query)))
      && (!majorFilter || String(student.major || '') === majorFilter)
      && (!advisorFilter || String(student.assignedAdvisor?.id || '') === advisorFilter));
  }, [students, search, majorFilter, advisorFilter]);

  const meetings = meetingData?.meetings || [];
  const counts = useMemo(() => Object.fromEntries([
    ['all', meetings.length],
    ...TABS.filter(([key]) => key !== 'all').map(([key]) => [key, meetings.filter(m => (m.displayStatus || m.status) === key).length])
  ]), [meetings]);
  const visibleMeetings = tab === 'all'
    ? meetings
    : meetings.filter(meeting => (meeting.displayStatus || meeting.status) === tab);
  const rows = shownStudents.map(student => ({
    id: String(student.id || student._id || student.studentId),
    student,
    name: student.fullName || student.studentEmail || 'Unknown student',
    sub: student.studentEmail || '',
    cells: [student.studentId || '—', student.major || '—', student.assignedAdvisor?.fullName || 'Unassigned'],
    label: `View advising meeting requests for ${student.fullName || student.studentId}`
  }));
  const selectedId = selected ? String(selected.id || selected._id || selected.studentId) : null;

  function chooseStudent(student) {
    setSelected(student);
    setTab('all');
  }

  const detail = selected && (
    <div className="cam-detail">
      <DetailHead
        name={meetingData?.student?.fullName || selected.fullName || 'Student'}
        kicker="ADVISING MEETING REQUESTS"
        sub={[meetingData?.student?.studentId || selected.studentId, meetingData?.student?.email || selected.studentEmail].filter(Boolean).join(' · ')}
        onClose={() => setSelected(null)}
      />
      {meetingsError ? <div className="eh-state" role="alert"><p>{meetingsError}</p></div>
        : loadingMeetings ? <p className="cam-state" role="status">Loading meeting requests…</p>
        : meetingData && <>
          <Segments label="Meeting status" value={tab} onChange={setTab}
            options={TABS.map(([key, title]) => [key, `${title} (${counts[key] || 0})`])}/>
          {visibleMeetings.length
            ? <div className="cam-meetings">{visibleMeetings.map(meeting => (
              <MeetingCard key={meeting._id} meeting={meeting} timezone={meetingData.timezone} advisor={meetingData.advisor}/>
            ))}</div>
            : <p className="cam-state">No {tab === 'all' ? '' : `${tab} `}advising meetings for this student.</p>}
        </>}
    </div>
  );

  return (
    <section className="eh eh-page cam-page">
      <PageHead title="Advising meeting" intro="Choose an advising student to review their meeting requests and decisions."/>
      <SearchBar value={search} onChange={setSearch} onSubmit={setSearch}
        ariaLabel="Search advising students" placeholder="Search by student ID, name, email or major"
        activeCount={Number(Boolean(majorFilter)) + Number(Boolean(advisorFilter))}
        chips={[
          ...(majorFilter ? [{ key: 'major', label: `Major: ${majorFilter}`, onRemove: () => setMajorFilter('') }] : []),
          ...(advisorFilter ? [{ key: 'advisor', label: `Advisor: ${advisors.find(advisor => String(advisor.id) === advisorFilter)?.fullName || 'Selected'}`, onRemove: () => setAdvisorFilter('') }] : [])
        ]}
        onClearFilters={() => { setMajorFilter(''); setAdvisorFilter(''); }}
        filterTitle="Filter advising students">
        <label className="form-field"><span>Major</span><select value={majorFilter} onChange={event => setMajorFilter(event.target.value)}>
          <option value="">All majors</option>{majors.map(major => <option key={major} value={major}>{major}</option>)}
        </select></label>
        <label className="form-field"><span>Assigned advisor</span><select value={advisorFilter} onChange={event => setAdvisorFilter(event.target.value)}>
          <option value="">All advisors</option>{advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName || advisor.email}</option>)}
        </select></label>
      </SearchBar>
      <Directory
        className="cam-directory"
        label="Advising students"
        head={`${shownStudents.length} advising student${shownStudents.length === 1 ? '' : 's'}`}
        columns={['Student', 'Student ID / email', 'Major', 'Advisor']}
        template="minmax(190px, 1.4fr) minmax(150px, 1.2fr) minmax(80px, .6fr) minmax(130px, 1fr)"
        rows={rows}
        selectedId={selectedId}
        onSelect={row => chooseStudent(row.student)}
        onDeselect={() => setSelected(null)}
        loading={loadingStudents}
        loadingLabel="Loading advising students…"
        error={studentsError}
        onRetry={loadStudents}
        empty="No advising students match your search."
        detail={detail}
        detailLabel="Selected student's advising meeting requests"
      />
    </section>
  );
}

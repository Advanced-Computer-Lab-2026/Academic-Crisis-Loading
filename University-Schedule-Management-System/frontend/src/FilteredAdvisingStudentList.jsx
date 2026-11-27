import { Directory, DetailHead, PageHead, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import AdvisingSummaryDetailsDialog from './AdvisingSummaryDetailsDialog.jsx';
import StudentDetailPanel from './StudentDetailPanel.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import './filtered-advising-student-list.css';
import { StyledSelect } from './CourseSelect.jsx';

const EMPTY_FILTERS = {
  search: '',
  advisor: '',
  major: '',
  reason: '',
  scheduleStatus: '',
  requestType: ''
};

async function request(base, path, token) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.message || data.error || 'Request failed');
  return data;
}

const valueOrDash = (value) => value === null || value === undefined || value === '' ? '-' : value;
const asList = (value) => Array.isArray(value) ? value : [];
const uniqueValues = (...values) => [...new Set(values.flat().filter((value) => value !== null && value !== undefined && String(value).trim()).map(String))].sort((a, b) => a.localeCompare(b));
const dateText = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};
const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const titleText = (value) => value ? String(value).replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—';
const advisorName = (advisor) => typeof advisor === 'object' && advisor
  ? advisor.fullName || advisor.name || advisor.email
  : advisor;
const advisorEmail = (advisor) => typeof advisor === 'object' && advisor ? advisor.email : null;

function buildQuery(filters) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    const trimmed = String(value || '').trim();
    if (trimmed) query.set(key, trimmed);
  });
  return query.toString();
}

const SummaryIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h16M7 20v-8M12 20V4M17 20v-11"/></svg>;

// Last update in the advisor's list: the date, and how long ago on a second line.
function LastUpdate({ value }) {
  const time = value ? new Date(value) : null;
  if (!time || Number.isNaN(time.getTime())) return <span className="fa-muted">—</span>;
  const days = Math.floor((Date.now() - time.getTime()) / 86400000);
  return <span className="fa-when"><span>{time.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}</span><small>{days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`}</small></span>;
}

export default function FilteredAdvisingStudentList({ base, token, role }) {
  const statusLabel = role === 'advisor' ? 'Workflow status' : 'Schedule status';
  const enhanced = useEnhanced();
  const coordinatorView = role === 'coordinator';
  const [students, setStudents] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterOptions, setFilterOptions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);


  const [showMore, setShowMore] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const version = useRef(0);
  const cache = useRef(new Map());
  const selKey = useRef(null);

  function clearSelection() {
    selKey.current = null;
    setSelected(null);
    setDetails(null);
    setDetailError('');
    setSummaryOpen(false);
    setSummary(null);
    setSummaryError('');
    setSummaryLoading(false);
  }

  async function load(currentFilters = filters) {
    const id = ++version.current;
    setLoading(true);
    setError('');
    try {
      const query = buildQuery(currentFilters);
      const [data, directoryData] = await Promise.all([
        request(base, `/api/advisors/students${query ? `?${query}` : ''}`, token),
        request(base, '/api/students?studentType=advising', token)
      ]);
      if (id !== version.current) return;
      const directoryStudentsById = new Map();
      for (const student of directoryData.students || []) {
        for (const key of [student.id, student.studentId]) {
          if (key !== null && key !== undefined) directoryStudentsById.set(String(key), student);
        }
      }
      const nextStudents = (data.students || []).map((student) => {
        const directoryStudent = directoryStudentsById.get(String(student.id))
          || directoryStudentsById.get(String(student.studentId));
        return {
          ...student,
          gpa: directoryStudent?.gpa ?? null,
          studyGroup: directoryStudent?.studyGroup ?? null
        };
      });
      setStudents(nextStudents);
      setFilterOptions(data.filterOptions || {});
      if (selected && !nextStudents.some((student) => student.id === selected.id)) {
        setSelected(null);
        setDetails(null);

      }
    } catch (err) {
      if (id !== version.current) return;
      setStudents([]);
      setError(err.message);
    } finally {
      if (id === version.current) setLoading(false);
    }
  }

  // Search and filter results update as soon as values change (search is debounced).
  useEffect(() => {
    const t = setTimeout(() => load(filters), filters.search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, base, token]);

  const otherAdvisors = useMemo(() => {
    const advisors = new Map();
    [...asList(filterOptions.advisors), ...students.map((student) => student.assignedAdvisor).filter(Boolean)].forEach((advisor) => {
      const id = String(typeof advisor === 'object' ? advisor.id || advisor._id || '' : '');
      const name = typeof advisor === 'object' ? advisor.name || advisor.fullName || advisor.email : advisor;
      if (id && name) {
        advisors.set(id, {
          id,
          name,
          email: typeof advisor === 'object' ? advisor.email : ''
        });
      }
    });
    return [...advisors.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [filterOptions, students]);

  const majors = useMemo(() => uniqueValues(filterOptions.majors, students.map((student) => student.major)), [filterOptions, students]);
  const advisingReasons = useMemo(() => uniqueValues(filterOptions.advisingReasons, students.map((student) => student.advisingReason)), [filterOptions, students]);
  const scheduleStatuses = useMemo(() => uniqueValues(filterOptions.scheduleStatuses, students.map((student) => student.scheduleStatus || student.workflowStatus)), [filterOptions, students]);
  const pendingRequestTypes = useMemo(() => uniqueValues(filterOptions.pendingRequestTypes, students.map((student) => student.pendingRequestType)), [filterOptions, students]);

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
  }

  const moreFilters = ['reason', 'scheduleStatus', 'requestType'];
  const moreActive = moreFilters.filter((key) => filters[key]).length;
  const dropdowns = {
    advisor: ['Advisor', 'Any advisor', <>
      {filterOptions.currentAdvisorId && <option value="me">My assigned students</option>}
      {otherAdvisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}{advisor.email ? ` (${advisor.email})` : ''}</option>)}
    </>],
    major: ['Major', 'Any major', majors.map((value) => <option key={value}>{value}</option>)],
    scheduleStatus: [statusLabel, 'Any status', scheduleStatuses.map((value) => <option key={value}>{value}</option>)],
    reason: ['Advising reason', 'Any reason', advisingReasons.map((value) => <option key={value}>{value}</option>)],
    requestType: ['Pending request type', 'Any request', pendingRequestTypes.map((value) => <option key={value}>{value}</option>)]
  };
  // The same filters for the styled drop-downs: label, "any" text, icon and plain options.
  const plain = (values) => values.map((value) => ({ value, label: value }));
  const styledDropdowns = {
    advisor: ['Advisor', 'Any advisor', 'users', [
      ...(filterOptions.currentAdvisorId ? [{ value: 'me', label: 'My assigned students' }] : []),
      ...otherAdvisors.map((advisor) => ({ value: advisor.id, label: advisor.name, sub: advisor.email || '' }))
    ]],
    major: ['Major', 'Any major', 'cap', plain(majors)],
    reason: ['Advising reason', 'Any reason', 'note', plain(advisingReasons)],
    scheduleStatus: [statusLabel, 'Any status', 'clock', plain(scheduleStatuses)],
    requestType: ['Pending request type', 'Any request', 'swap', plain(pendingRequestTypes)]
  };
  const renderDropdown = (key) => {
    const [label, any, options] = dropdowns[key];
    return <label key={key} className="form-field"><span>{label}</span><select value={filters[key]} onChange={setFilter(key)}><option value="">{any}</option>{options}</select></label>;
  };

  // Shows the row's data instantly, then fills in the full details (cached after the first time).
  async function choose(student, showSummary = false) {
    const key = student.studentId || student.id;

    setSummaryOpen(showSummary);
    selKey.current = key;
    setSelected(student);
    setDetailError('');
    setDetails(cache.current.get(key) || null);
    try {
      const data = await request(base, `/api/advisors/students/${encodeURIComponent(key)}`, token);
      const full = data.student || data;
      cache.current.set(key, full);
      if (selKey.current === key) setDetails(full);
    } catch (err) {
      if (selKey.current === key) setDetailError(err.message);
    }
  }

  // Advising summary of the selected student, opened as in the administrator's Student directory.
  async function openSummary(student = selected) {
    if (!student) return;
    const key = student.studentId || student.id;
    const studentId = student.studentId;
    choose(student, true);
    setSummaryOpen(true);
    setSummary(null);
    setSummaryError('');
    if (!studentId) { setSummaryError('No student ID is available.'); setSummaryLoading(false); return; }
    setSummaryLoading(true);
    try {
      const data = await request(base, `/api/advising-summary?studentId=${encodeURIComponent(studentId)}`, token);
      if (selKey.current !== key) return;
      setSummary((data.students || []).find((s) => String(s.studentId) === String(studentId)) || null);
    } catch (err) {
      if (selKey.current === key) setSummaryError(err.message);
    } finally {
      if (selKey.current === key) setSummaryLoading(false);
    }
  }

  const d = details || selected;
  const personal = d?.personalInfo || d || {};
  const advising = d?.advisingInfo || d || {};
  const assigned = advising.assignedAdvisor || selected?.assignedAdvisor;
  const directoryStudent = d && {
    ...selected,
    ...personal,
    ...advising,
    studentId: personal.studentId || selected?.studentId,
    fullName: personal.fullName || personal.name || selected?.fullName,
    email: personal.email || selected?.studentEmail,
    studentType: personal.studentType || selected?.studentType || 'advising',
    faculty: personal.faculty || selected?.faculty,
    major: personal.major || selected?.major,
    currentSemester: personal.currentSemester ?? selected?.currentSemester,
    gpa: selected?.gpa,
    studyGroup: selected?.studyGroup,
    academicStanding: personal.academicStanding || selected?.academicStanding,
    accountStatus: personal.accountStatus || selected?.accountStatus,
    workflowStatus: advising.workflowStatus || selected?.workflowStatus,
    scheduleStatus: advising.scheduleStatus || selected?.scheduleStatus,
    blockingStep: advising.blockingStep || selected?.blockingStep,
    lastUpdate: advising.lastUpdate || selected?.lastUpdate,
    assignedAdvisor: typeof assigned === 'string' ? { fullName: assigned } : assigned
  };
  // "extra-hours" -> "Extra hours"
  const sentence = (value) => { const text = String(value || '').replace(/[-_]+/g, ' ').trim(); return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''; };
  const scheduleStatus = advising.scheduleStatus || selected?.scheduleStatus;
  const pendingRequest = advising.pendingRequestType || selected?.pendingRequestType;
  const advisingFacts = d ? [
    ['Advising reason', valueOrDash(advising.advisingReason || selected?.advisingReason)],
    [statusLabel, <span className={`sdp-pill sdp-${scheduleStatusTone(scheduleStatus) || 'neutral'}`}>{valueOrDash(scheduleStatus)}</span>],
    ['Pending request', pendingRequest ? <span className="sdp-pill sdp-amber">{sentence(pendingRequest)}</span> : <span className="sdp-pill sdp-green">None</span>]
  ] : null;

  const studentDetailContent = directoryStudent && <>
    {detailError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{detailError}</div></div>}
    <StudentDetailPanel student={directoryStudent} loading={!details && !detailError} statusTone={scheduleStatusTone(directoryStudent.workflowStatus)} formatDate={dateText} formatTitle={titleText} initials={initials}
      advisingFacts={advisingFacts}/>
  </>;

  if (enhanced) return <section className="eh-page">
    <PageHead title="Advising students"/>
    <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search students" placeholder="Search by student ID, full name or GUC email" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>
      {['advisor', 'major', 'reason', 'scheduleStatus', 'requestType'].map(key => { const [label, any, icon, options] = styledDropdowns[key]; return <StyledSelect key={key} label={label} placeholder={any} icon={icon} options={options} value={filters[key]} onChange={value => setFilters(current => ({ ...current, [key]: value }))}/>; })}
      <ClearButton className="secondary-button" onClear={clearFilters} disabled={loading || !Object.values(filters).some(Boolean)}>Clear</ClearButton>
    </SearchBar>
    <Directory className={`eh-advising-students eh-advising-list${coordinatorView ? ' eh-coordinator-advising-students' : ''}`} label="Advising students" head={`${students.length} student${students.length === 1 ? '' : 's'}`} loading={loading} loadingLabel="Loading students…" error={error} onRetry={() => load()} empty="No students match these filters."
      actions={filterOptions.currentAdvisorId && <label className="eh-check"><input type="checkbox" checked={filters.advisor === 'me'} disabled={loading} onChange={event => setFilters({ ...filters, advisor: event.target.checked ? 'me' : '' })}/>My assigned students</label>}
      {...(role === 'advisor'
        // Advisor (requirement 49): workflow status, blocking step and last update time; the student ID sits under the name.
        ? { columns: ['Student', 'Advisor', 'Blocking step', 'Last update', statusLabel], template: 'minmax(220px, 1.4fr) minmax(150px, 1fr) minmax(170px, 1.1fr) minmax(120px, .7fr) minmax(150px, .9fr)',
            rows: students.map((student, index) => ({ id: student.id || index, student, name: student.fullName, sub: student.studentId || student.studentEmail,
              cells: [advisorName(student.assignedAdvisor) || <span className="fa-muted">Unassigned</span>,
                student.blockingStep ? <span className="fa-blocker" title={student.blockingStep}>{student.blockingStep}</span> : <span className="fa-muted">None</span>,
                <LastUpdate value={student.lastUpdate}/>],
              badge: [valueOrDash(student.scheduleStatus), scheduleStatusTone(student.scheduleStatus)] })) }
        : { columns: ['Student', 'Student ID', 'Major', 'Advisor', statusLabel], template: 'minmax(230px, 1.5fr) minmax(120px, .8fr) minmax(90px, .5fr) minmax(150px, 1fr) minmax(150px, 1fr)',
            rows: students.map((student, index) => ({ id: student.id || index, student, name: student.fullName, sub: student.studentId || student.studentEmail, cells: [student.studentId || student.studentEmail, valueOrDash(student.major), advisorName(student.assignedAdvisor) || 'Unassigned'], badge: [valueOrDash(student.scheduleStatus), scheduleStatusTone(student.scheduleStatus)] })) })}
      selectedId={selected?.id} onSelect={row => choose(row.student)} onDeselect={clearSelection} detailLabel="Student details"
      detail={selected && (summaryOpen
        ? <AdvisingSummaryDetailsDialog inline student={selected} selected={summary} loading={summaryLoading} error={summaryError} onBack={() => setSummaryOpen(false)} onClose={clearSelection}/>
        : <><DetailHead name={directoryStudent?.fullName || selected.fullName} kicker="STUDENT DETAILS" sub={directoryStudent?.email || selected.studentEmail} onClose={clearSelection}
            actions={<button type="button" className="secondary-button" disabled={!selected.studentId} onClick={() => openSummary(selected)}><SummaryIcon/>Advising summary</button>}/>{studentDetailContent}</>)} />
  </section>;

  return <section className="advisor-workflow">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>&gt;</span> Advising students</div>
      <h1>Advising students</h1>

    </div></div>

    <section className="student-picker advising-student-filter-card sb-host" style={{ marginTop: 20 }}>
      <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search students" placeholder="Search by student ID, full name or GUC email" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>
      <div className="field-grid advising-request-filters">
          <div className="advising-advisor-filter"><div className="advising-advisor-heading"><label htmlFor="advising-advisor">Advisor</label>
        {filterOptions.currentAdvisorId && (
          <label className="advising-mine-toggle">
            <input
              type="checkbox"
              checked={filters.advisor === 'me'}
              disabled={loading}
              onChange={(event) => {
                const next = {...filters, advisor: event.target.checked ? 'me' : ''};
                setFilters(next);
              }}
            />
            My assigned students
          </label>
        )}
</div><label className="form-field"><select id="advising-advisor" value={filters.advisor === 'me' ? '' : filters.advisor} disabled={filters.advisor === 'me'} onChange={setFilter('advisor')}>
            <option value="">Any advisor</option>
            {otherAdvisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.name}{advisor.email ? ` (${advisor.email})` : ''}</option>)}
          </select></label></div>
          <label className="form-field"><span>Major</span><select value={filters.major} onChange={setFilter('major')}>
            <option value="">Any major</option>{majors.map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label className="form-field"><span>Advising reason</span><select value={filters.reason} onChange={setFilter('reason')}>
            <option value="">Any reason</option>{advisingReasons.map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label className="form-field"><span>{statusLabel}</span><select value={filters.scheduleStatus} onChange={setFilter('scheduleStatus')}>
            <option value="">Any status</option>{scheduleStatuses.map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label className="form-field"><span>Pending request type</span><select value={filters.requestType} onChange={setFilter('requestType')}>
            <option value="">Any request</option>{pendingRequestTypes.map((value) => <option key={value}>{value}</option>)}
          </select></label>
        <div className="advising-filter-actions">
          <ClearButton type="button" className="secondary-button" onClear={clearFilters} disabled={loading || !Object.values(filters).some(Boolean)}>Clear</ClearButton>
        </div>
      </div>
      </SearchBar>
      <div className="picker-head" style={{ marginTop: 14 }}><p>{loading ? 'Loading...' : `${students.length} student${students.length === 1 ? '' : 's'}`}</p></div>
    </section>

    <div className="advisor-workflow-grid student-directory-grid" style={{ gridTemplateRows: 'auto' }}>
      <section className="student-picker" style={{ height: 'clamp(460px, 72vh, 720px)', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {error ? <div className="notice error-notice"><span className="notice-icon">!</span><div>{error}</div></div> : <div className="student-list" style={{ flex: 1, maxHeight: 'none', minHeight: 0, alignContent: 'start' }}>
          {students.length ? students.map((student, index) => <div key={student.id || index} className="advising-student-row">
            <button type="button" className={`student-row ${selected?.id === student.id ? 'selected' : ''}`} onClick={() => selected?.id === student.id ? clearSelection() : choose(student)}>
              <span className="student-avatar">{initials(student.fullName)}</span>
              <span className="student-row-info"><b>{student.fullName}</b><small>{student.studentId || student.studentEmail}</small><small>{valueOrDash(student.major)} / {valueOrDash(student.scheduleStatus)}</small></span>
              <span className={`assignment-indicator ${student.assignedAdvisor ? 'assigned' : ''}`}>{advisorName(student.assignedAdvisor) || 'Unassigned'}</span>
            </button>
          </div>) :<div className="workflow-state">{loading ? 'Loading students...' : 'No students match these filters.'}</div>}
        </div>}
      </section>

      <section className="student-detail-panel" style={{ height: 'clamp(460px, 72vh, 720px)', minHeight: 0, overflowY: 'auto' }}>
        {!selected ? <div className="detail-placeholder"><span className="placeholder-icon">i</span><h2>Select a student</h2><p>Student details will appear here.</p></div>
          : summaryOpen
            ? <AdvisingSummaryDetailsDialog inline student={selected} selected={summary} loading={summaryLoading} error={summaryError} onBack={() => setSummaryOpen(false)} onClose={clearSelection}/>
            : <><div className="detail-title"><div><div className="eyebrow">STUDENT DETAILS</div><h2>{directoryStudent?.fullName || selected.fullName}</h2><p>{directoryStudent?.email || selected.studentEmail}</p></div>
              <button type="button" className="secondary-button" disabled={!selected.studentId} onClick={() => openSummary(selected)}><SummaryIcon/>Advising summary</button></div>{studentDetailContent}</>}
      </section>
    </div>
  </section>;
}
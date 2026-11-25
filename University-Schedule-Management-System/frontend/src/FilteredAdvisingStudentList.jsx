import { Directory, DetailHead, DetailSection, PageHead, useEnhanced } from './Enhanced.jsx';
import { scheduleStatusTone } from './scheduleStatus.js';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import './filtered-advising-student-list.css';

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

function CourseList({ title, courses }) {
  const items = asList(courses);
  return <section className="assigned-advisor-card" style={{ marginTop: 12 }}>
    <div className="advisor-card-title"><h3>{title}</h3><span className="assignment-indicator">{items.length}</span></div>
    {items.length ? <ul className="result-list">{items.map((course, index) =>
      <li key={`${title}-${course.code || course.courseCode || index}`}>
        <b>{course.code || course.courseCode || course.name || course.title || 'Course'}</b>
        {(course.name || course.title) && <span> {course.name || course.title}</span>}
      </li>)}</ul> : <p className="muted">Nothing to show.</p>}
  </section>;
}

function PreferencesSummary({ preferences }) {
  if (!preferences) return null;
  const groups = [
    ['Preferences', preferences.preferences],
    ['Priority order', preferences.priorityOrder],
    ['Ranked preferences', preferences.rankedPreferences],
    ['Preferred days', preferences.preferredDays],
    ['Avoided days', preferences.avoidedDays],
    ['Preferred time ranges', preferences.preferredTimeRanges],
    ['Avoided time ranges', preferences.avoidedTimeRanges],
    ['Preferred groups', preferences.preferredGroups],
    ['Desired days off', preferences.desiredDaysOff]
  ].filter(([, items]) => asList(items).length);
  const formatItems = (items) => asList(items).map((item) => typeof item === 'object' && item
    ? Object.entries(item).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join(' · ')
    : String(item)).join('; ');
  const count = groups.reduce((sum, [, items]) => sum + asList(items).length, 0);

  return <section className="assigned-advisor-card" style={{ marginTop: 12 }}>
    <div className="advisor-card-title"><h3>Scheduling preferences</h3><span className="assignment-indicator">{count}</span></div>
    <div className="student-facts" style={{ margin: 0 }}>
      <div><span>Last update</span><b>{dateText(preferences.lastUpdate || preferences.updatedAt || preferences.submittedAt)}</b></div>
      <div><span>Note</span><b>{valueOrDash(preferences.note || 'None')}</b></div>
      {groups.map(([label, items]) => <div key={label}><span>{label}</span><b>{formatItems(items)}</b></div>)}
    </div>
  </section>;
}

export default function FilteredAdvisingStudentList({ base, token }) {
  const enhanced = useEnhanced();
  const [students, setStudents] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterOptions, setFilterOptions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const detailsDialogRef = useRef(null);
  const [showMore, setShowMore] = useState(false);
  const version = useRef(0);
  const cache = useRef(new Map());
  const selKey = useRef(null);

  async function load(currentFilters = filters) {
    const id = ++version.current;
    setLoading(true);
    setError('');
    try {
      const query = buildQuery(currentFilters);
      const data = await request(base, `/api/advisors/students${query ? `?${query}` : ''}`, token);
      if (id !== version.current) return;
      const nextStudents = data.students || [];
      setStudents(nextStudents);
      setFilterOptions(data.filterOptions || {});
      if (selected && !nextStudents.some((student) => student.id === selected.id)) {
        setSelected(null);
        setDetails(null);
        setShowDetailsModal(false);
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
    scheduleStatus: ['Schedule status', 'Any status', scheduleStatuses.map((value) => <option key={value}>{value}</option>)],
    reason: ['Advising reason', 'Any reason', advisingReasons.map((value) => <option key={value}>{value}</option>)],
    requestType: ['Pending request type', 'Any request', pendingRequestTypes.map((value) => <option key={value}>{value}</option>)]
  };
  const renderDropdown = (key) => {
    const [label, any, options] = dropdowns[key];
    return <label key={key} className="form-field"><span>{label}</span><select value={filters[key]} onChange={setFilter(key)}><option value="">{any}</option>{options}</select></label>;
  };

  // Shows the row's data instantly, then fills in the full details (cached after the first time).
  async function choose(student) {
    const key = student.studentId || student.id;
    setShowDetailsModal(false);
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

  const d = details || selected;
  const personal = d?.personalInfo || d || {};
  const advising = d?.advisingInfo || d || {};
  const academic = d?.academicInfo || {};
  const assigned = advising.assignedAdvisor || selected?.assignedAdvisor;
  const facts = d ? [
    ['Student ID', personal.studentId || selected?.studentId],
    ['Full name', personal.name || personal.fullName || selected?.fullName],
    ['GUC email', personal.email || selected?.studentEmail],
    ['Faculty', personal.faculty],
    ['Major', personal.major || selected?.major],
    ['Current semester', personal.currentSemester],
    ['Academic standing', personal.academicStanding],
    ['Advising reason', advising.advisingReason || selected?.advisingReason],
    ['Schedule status', advising.scheduleStatus || selected?.scheduleStatus],
    ['Pending request type', advising.pendingRequestType || selected?.pendingRequestType],
    ['Workflow status', advising.workflowStatus || selected?.workflowStatus],
    ['Blocking step', advising.blockingStep || selected?.blockingStep || 'None'],
    ['Last update', dateText(advising.lastUpdate || selected?.lastUpdate)]
  ] : [];

  useEffect(() => {
    if (!showDetailsModal) return undefined;
    const dialog = detailsDialogRef.current;
    const previousFocus = document.activeElement;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, [showDetailsModal]);

  const fullDetails = d && <>
    {detailError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{detailError}</div></div>}
    <div className="student-facts">{facts.map(([label, value]) => <div key={label}><span>{label}</span><b>{valueOrDash(value)}</b></div>)}</div>
    <section className="assigned-advisor-card"><div className="advisor-card-title"><h3>Assigned advisor</h3>{assigned && <span className="assignment-indicator assigned">Current</span>}</div>
      {assigned ? <div className="advisor-identity"><span className="advisor-avatar">{initials(advisorName(assigned))}</span><div><b>{advisorName(assigned)}</b>{advisorEmail(assigned) && <a href={`mailto:${advisorEmail(assigned)}`}>{advisorEmail(assigned)}</a>}</div></div> : <p className="muted">No advisor is currently assigned to this student.</p>}
    </section>
    <CourseList title="Failed mandatory candidates" courses={academic.failedCourses} />
    <CourseList title="Unattended mandatory candidates" courses={academic.unattendedCourses} />
    <PreferencesSummary preferences={d?.schedulingPreferences} />
  </>;

  const fullDialog = showDetailsModal && d && (
      <dialog ref={detailsDialogRef} className="student-details-dialog advising-student-full-dialog" aria-labelledby="advising-student-dialog-title"
        onCancel={event => { event.preventDefault(); setShowDetailsModal(false); }}>
        <header className="student-details-heading">
          <span className="student-details-avatar" aria-hidden="true">{initials(personal.name || personal.fullName || selected?.fullName)}</span>
          <div><span className="student-details-kicker">STUDENT PROFILE</span><h2 id="advising-student-dialog-title">{personal.name || personal.fullName || selected?.fullName}</h2><p>{personal.studentId || selected?.studentId || 'Student details'}</p></div>
          <button type="button" className="student-details-close" aria-label="Close student details" onClick={() => setShowDetailsModal(false)}>×</button>
        </header>
        <div className="student-details-body">{fullDetails}</div>
        <footer className="advising-student-dialog-footer">
          <button type="button" className="quiet-button" onClick={() => setShowDetailsModal(false)}>Close</button>
        </footer>
      </dialog>
    );

  if (enhanced) return <section className="eh-page">
    <PageHead title="Advising students"/>
    <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search students" placeholder="Search by student ID, full name or GUC email" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>
      {['advisor', 'major', 'reason', 'scheduleStatus', 'requestType'].map(key => { const [label, any, options] = dropdowns[key]; return <label key={key} className="form-field"><span>{label}</span><select data-native-select value={filters[key]} onChange={setFilter(key)}><option value="">{any}</option>{options}</select></label>; })}
      <ClearButton className="secondary-button" onClear={clearFilters} disabled={loading || !Object.values(filters).some(Boolean)}>Clear</ClearButton>
    </SearchBar>
    <Directory label="Advising students" head={`${students.length} student${students.length === 1 ? '' : 's'}`} loading={loading} loadingLabel="Loading students…" error={error} onRetry={() => load()} empty="No students match these filters."
      actions={filterOptions.currentAdvisorId && <label className="eh-check"><input type="checkbox" checked={filters.advisor === 'me'} disabled={loading} onChange={event => setFilters({ ...filters, advisor: event.target.checked ? 'me' : '' })}/>My assigned students</label>}
      columns={['Student', 'Student ID', 'Major', 'Advisor', 'Schedule status']} template="minmax(230px, 1.5fr) minmax(120px, .8fr) minmax(90px, .5fr) minmax(150px, 1fr) minmax(150px, 1fr)"
      rows={students.map((student, index) => ({ id: student.id || index, student, name: student.fullName, sub: student.studentId || student.studentEmail, cells: [student.studentId || student.studentEmail, valueOrDash(student.major), advisorName(student.assignedAdvisor) || 'Unassigned'], badge: [valueOrDash(student.scheduleStatus), scheduleStatusTone(student.scheduleStatus)] }))}
      selectedId={selected?.id} onSelect={row => choose(row.student)} detailLabel="Student details"
      detail={selected && <>
        <DetailHead name={personal.name || personal.fullName || selected.fullName} kicker="STUDENT DETAILS" sub={personal.email || selected.studentEmail} onClose={() => { selKey.current = null; setSelected(null); setDetails(null); setDetailError(''); }}
          actions={<button type="button" className="secondary-button" aria-haspopup="dialog" disabled={!details} onClick={() => setShowDetailsModal(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button>}/>
        {detailError && <p role="alert">{detailError}</p>}
        <div className="admin-directory-content">
          <DetailSection title="Student information" fields={facts.slice(0, 7)}/>
          <DetailSection title="Advising & scheduling" fields={facts.slice(7)}/>
          <DetailSection title="Assigned advisor" aside={assigned ? 'Current' : ''}>{assigned ? <div className="advisor-identity"><span className="advisor-avatar">{initials(advisorName(assigned))}</span><div><b>{advisorName(assigned)}</b>{advisorEmail(assigned) && <a href={`mailto:${advisorEmail(assigned)}`}>{advisorEmail(assigned)}</a>}</div></div> : <p className="muted">No advisor is currently assigned to this student.</p>}</DetailSection>
          <div className="eh-cards">
            <CourseList title="Failed mandatory candidates" courses={academic.failedCourses}/>
            <CourseList title="Unattended mandatory candidates" courses={academic.unattendedCourses}/>
            <PreferencesSummary preferences={d?.schedulingPreferences}/>
          </div>
        </div>
      </>}/>
    {fullDialog}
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
          <label className="form-field"><span>Schedule status</span><select value={filters.scheduleStatus} onChange={setFilter('scheduleStatus')}>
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
          {students.length ? students.map((student, index) => <button key={student.id || index} className={`student-row ${selected?.id === student.id ? 'selected' : ''}`} onClick={() => choose(student)}>
            <span className="student-avatar">{initials(student.fullName)}</span>
            <span className="student-row-info"><b>{student.fullName}</b><small>{student.studentId || student.studentEmail}</small><small>{valueOrDash(student.major)} / {valueOrDash(student.scheduleStatus)}</small></span>
            <span className={`assignment-indicator ${student.assignedAdvisor ? 'assigned' : ''}`}>{advisorName(student.assignedAdvisor) || 'Unassigned'}</span>
          </button>) : <div className="workflow-state">{loading ? 'Loading students...' : 'No students match these filters.'}</div>}
        </div>}
      </section>

      <section className="student-detail-panel" style={{ height: 'clamp(460px, 72vh, 720px)', minHeight: 0, overflowY: 'auto' }}>
        {!selected ? <div className="detail-placeholder"><span className="placeholder-icon">i</span><h2>Select a student</h2><p>Student details will appear here.</p></div> : <>
          <div className="detail-title"><div><div className="eyebrow">STUDENT DETAILS</div><h2>{personal.name || personal.fullName || selected.fullName}</h2><p>{personal.email || selected.studentEmail}</p></div>
            <button type="button" className="student-expand-button" aria-haspopup="dialog" disabled={!details} onClick={() => setShowDetailsModal(true)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" /></svg>
              Expand
            </button>
          </div>
          {fullDetails}
        </>}
      </section>
    </div>
    {fullDialog}
  </section>;
}
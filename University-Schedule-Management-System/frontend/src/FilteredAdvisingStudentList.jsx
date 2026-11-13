import ClearButton from './ClearButton.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';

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
  const count = [
    'preferences', 'priorityOrder', 'rankedPreferences', 'preferredDays', 'avoidedDays',
    'preferredTimeRanges', 'avoidedTimeRanges', 'preferredGroups', 'desiredDaysOff'
  ].reduce((sum, key) => sum + asList(preferences[key]).length, 0);

  return <section className="assigned-advisor-card" style={{ marginTop: 12 }}>
    <div className="advisor-card-title"><h3>Scheduling preferences</h3><span className="assignment-indicator">{count}</span></div>
    <div className="student-facts" style={{ margin: 0 }}>
      <div><span>Last update</span><b>{dateText(preferences.lastUpdate || preferences.updatedAt || preferences.submittedAt)}</b></div>
      <div><span>Note</span><b>{valueOrDash(preferences.note || 'None')}</b></div>
    </div>
  </section>;
}

export default function FilteredAdvisingStudentList({ base, token }) {
  const [students, setStudents] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterOptions, setFilterOptions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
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
      }
    } catch (err) {
      if (id !== version.current) return;
      setStudents([]);
      setError(err.message);
    } finally {
      if (id === version.current) setLoading(false);
    }
  }

  // Filters apply as soon as they change (search is debounced), like the student directory.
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

  function applyFilters(event) {
    event.preventDefault();
    load(filters);
  }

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

  return <section className="advisor-workflow">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>&gt;</span> Advising students</div>
      <h1>Advising students</h1>
      <p>Search and filter advising students, then select one to view advising details.</p>
    </div></div>

    <section className="student-picker" style={{ marginTop: 20 }}>
      <form onSubmit={applyFilters}>
        <div className="advising-search-row">
        <label className="student-search">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            aria-label="Search students"
            placeholder="Search by student ID, full name or GUC email"
            value={filters.search}
            onChange={setFilter('search')}
          />
        </label>
        <button type="submit" className="action-submit" disabled={loading}>Search</button>
        </div>
        <div className="field-grid">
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
                load(next);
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
        </div>
        <button className="action-submit" disabled={loading}>{loading ? 'Please wait...' : 'Apply filters'}</button>{' '}
        <ClearButton type="button" className="secondary-button" onClear={clearFilters} disabled={loading}>Clear</ClearButton>
      </form>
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
          <div className="detail-title"><div><div className="eyebrow">STUDENT DETAILS</div><h2>{personal.name || personal.fullName || selected.fullName}</h2><p>{personal.email || selected.studentEmail}</p></div></div>
          {detailError && <div className="notice error-notice"><span className="notice-icon">!</span><div>{detailError}</div></div>}
          <>
            <div className="student-facts">{facts.map(([label, value]) => <div key={label}><span>{label}</span><b>{valueOrDash(value)}</b></div>)}</div>
            <section className="assigned-advisor-card"><div className="advisor-card-title"><h3>Assigned advisor</h3>{assigned && <span className="assignment-indicator assigned">Current</span>}</div>
              {assigned ? <div className="advisor-identity"><span className="advisor-avatar">{initials(advisorName(assigned))}</span><div><b>{advisorName(assigned)}</b>{advisorEmail(assigned) && <a href={`mailto:${advisorEmail(assigned)}`}>{advisorEmail(assigned)}</a>}</div></div> : <p className="muted">No advisor is currently assigned to this student.</p>}
            </section>
            <CourseList title="Failed mandatory candidates" courses={academic.failedCourses} />
            <CourseList title="Unattended mandatory candidates" courses={academic.unattendedCourses} />
            <PreferencesSummary preferences={d?.schedulingPreferences} />
          </>
        </>}
      </section>
    </div>
  </section>;
}

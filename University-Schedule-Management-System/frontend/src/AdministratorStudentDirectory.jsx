import {useEffect, useMemo, useRef, useState} from 'react';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import AdvisingSummaryDetailsDialog from './AdvisingSummaryDetailsDialog.jsx';
import {scheduleStatusTone} from './scheduleStatus.js';
import StudentDetailsDialog from './StudentDetailsDialog.jsx';
import './administrator-student-directory.css';

const EMPTY = {q: '', studentType: '', major: '', currentSemester: '', assignedAdvisor: '', academicStanding: '', workflowStatus: '', blockingStep: '', accountStatus: ''};
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
const value = v => v === undefined || v === null || v === '' ? '—' : String(v);
const title = v => v ? String(v).replace(/\b\w/g, c => c.toUpperCase()) : '—';
const date = v => v && Number.isFinite(new Date(v).getTime()) ? new Date(v).toLocaleString() : '—';

async function request(base, path, token, options = {}) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, { ...options, headers: {Authorization: `Bearer ${token}`, ...options.headers} });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.message || 'Request failed');
  return body;
}

// expandable: the Coordinator opens the full record in a window instead of the advising summary.
export default function AdministratorStudentDirectory({base, token, embedded = false, expandable = false, onOpenAdvisingStudent}) {
  const [expanded, setExpanded] = useState(false), [detailKey, setDetailKey] = useState(0);
  const [all, setAll] = useState([]), [filters, setFilters] = useState(EMPTY), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null), [detail, setDetail] = useState(null), [detailError, setDetailError] = useState(''), [detailLoading, setDetailLoading] = useState(false);
  const [sort, setSort] = useState('name'), [tab, setTab] = useState('overview');
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [extra, setExtra] = useState(null), [extraLoading, setExtraLoading] = useState(false), [extraError, setExtraError] = useState('');
  const selectedButton = useRef(null);

  useEffect(() => { const controller = new AbortController();
    async function load(first) { try { const data = await request(base, '/api/students', token, {signal: controller.signal}); setAll(data.students || []); setError(''); } catch (e) { if (!controller.signal.aborted && first) setError(e.message); } finally { if (!controller.signal.aborted) setLoading(false); } }
    load(true); const timer = setInterval(() => load(false), 30000); const focus = () => load(false); window.addEventListener('focus', focus);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', focus); };
  }, [base, token]);

  const filteredWithoutStatus = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const eq = (a, b) => String(a ?? '').toLowerCase() === String(b).toLowerCase();
    return all.filter(s => (!q || [s.studentId, s.fullName, s.email].some(v => String(v ?? '').toLowerCase().includes(q))) &&
      (!filters.studentType || eq(s.studentType, filters.studentType)) && (!filters.major || eq(s.major, filters.major)) &&
      (!filters.currentSemester || eq(s.currentSemester, filters.currentSemester)) && (!filters.assignedAdvisor || s.assignedAdvisor?._id === filters.assignedAdvisor) &&
      (!filters.academicStanding || eq(s.academicStanding, filters.academicStanding)) && (!filters.blockingStep || (filters.blockingStep === 'none' ? !s.blockingStep : eq(s.blockingStep, filters.blockingStep))) &&
      (!filters.accountStatus || eq(s.accountStatus, filters.accountStatus)));
  }, [all, filters]);
  const students = useMemo(() => filteredWithoutStatus.filter(s => !filters.workflowStatus || s.workflowStatus === filters.workflowStatus).sort((a, b) => String(sort === 'id' ? a.studentId || '' : a.fullName || '').localeCompare(String(sort === 'id' ? b.studentId || '' : b.fullName || ''), undefined, {numeric: true})), [filteredWithoutStatus, filters.workflowStatus, sort]);
  const selected = students.find(s => s.id === selectedId);
  const student = detail?.id === selectedId ? {...selected, ...detail} : selected;

  useEffect(() => { if (selectedId && !students.some(s => s.id === selectedId)) setSelectedId(null); }, [students, selectedId]);
  useEffect(() => { if (!selectedId) { setDetail(null); return; } const controller = new AbortController(); setDetail(null); setDetailError(''); setDetailLoading(true); setTab('overview');
    request(base, `/api/students/${encodeURIComponent(selectedId)}`, token, {signal: controller.signal}).then(setDetail).catch(e => { if (!controller.signal.aborted) setDetailError(e.message); }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedId, base, token, detailKey]);
  useEffect(() => { if (!student || tab !== 'advising') return; if (!student.studentId) { setExtra(null); setExtraLoading(false); setExtraError('No student ID is available.'); return; } const controller = new AbortController(); setExtra(null); setExtraError(''); setExtraLoading(true);
    request(base, `/api/advising-summary?search=${encodeURIComponent(student.studentId)}`, token, {signal: controller.signal}).then(data => setExtra((data.students || []).find(s => s.id === selectedId) || null)).catch(e => { if (!controller.signal.aborted) setExtraError(e.message); }).finally(() => { if (!controller.signal.aborted) setExtraLoading(false); });
    return () => controller.abort();
  }, [tab, selectedId, student?.studentId, base, token]);

  const keys = [['studentType', 'Student type'], ['major', 'Major'], ['currentSemester', 'Current semester'], ['assignedAdvisor', 'Assigned advisor'], ['academicStanding', 'Academic standing'], ['workflowStatus', 'Workflow status'], ['blockingStep', 'Blocking step'], ['accountStatus', 'Account status']];
  const options = key => key === 'assignedAdvisor' ? [...new Map(all.filter(s => s.assignedAdvisor?._id).map(s => [s.assignedAdvisor._id, {value: s.assignedAdvisor._id, label: s.assignedAdvisor.fullName || s.assignedAdvisor.email}])).values()] : [...new Set((key === 'blockingStep' ? ['none', ...all.map(s => s[key])] : all.map(s => s[key])).filter(v => v !== null && v !== undefined && v !== ''))].sort((a, b) => String(a).localeCompare(String(b), undefined, {numeric: true})).map(v => ({value: v, label: ['studentType', 'accountStatus', 'blockingStep'].includes(key) ? title(v) : v}));
  const set = (key, val) => setFilters(current => ({...current, [key]: val}));
  const sections = student ? [
    {title: 'Student information', fields: [['Student ID', student.studentId], ['Student type', title(student.studentType)], ['Account status', title(student.accountStatus)]]},
    {title: 'University information', fields: [['Faculty', student.faculty], ['Major', student.major], ['GPA', student.gpa], ['Current semester', student.currentSemester], ['Study group', student.studyGroup], ['Academic standing', student.academicStanding]]},
    {title: student.studentType === 'advising' ? 'Advising & scheduling' : 'Scheduling', fields: [
      ...(student.studentType === 'advising' ? [['Assigned advisor', student.assignedAdvisor?.fullName || 'No advisor assigned'], ['Advisor email', student.assignedAdvisor?.email]] : []),
      ['Workflow status', student.workflowStatus], ['Blocking step', student.blockingStep || 'None'], ['Last update', date(student.lastUpdate)]
    ]}
  ] : [];

  return <section className="admin-directory">
    {!embedded && <header className="admin-directory-header"><h1>Student directory</h1></header>}
    <SearchBar value={filters.q} onChange={v => set('q', v)} ariaLabel="Search students" placeholder="Search by student ID, full name or GUC email" activeCount={keys.filter(([key]) => filters[key]).length}>
      {keys.map(([key, label]) => <label className="form-field" key={key}><span>{label}</span><select data-native-select value={filters[key]} onChange={event => set(key, event.target.value)}><option value="">All</option>{options(key).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}
      <ClearButton className="secondary-button" disabled={!Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY)}>Clear</ClearButton>
    </SearchBar>
    <div className={`admin-directory-layout${student ? ' has-detail' : ''}`}>
      <section className="admin-directory-list" aria-label="Students"><div className="admin-directory-list-head"><h2>{loading ? 'Loading students…' : `${students.length} ${students.length === 1 ? 'student' : 'students'}`}</h2><label><span className="admin-directory-sr">Sort students</span><select data-native-select value={sort} onChange={e => setSort(e.target.value)}><option value="name">Sort: Name</option><option value="id">Sort: Student ID</option></select></label></div>
        {error ? <p role="alert">{error}</p> : loading ? <ListSkeleton inset rows={6} label="Loading students…"/> : !students.length ? <p>No students match these filters.</p> : <div className="admin-directory-table"><div className="admin-directory-columns" aria-hidden="true"><span>Student</span><span>Student ID</span><span>Major</span><span>Semester</span><span>Workflow status</span></div><div className="admin-directory-rows">{students.map(s => <button type="button" key={s.id} className={`admin-directory-row${selectedId === s.id ? ' is-selected' : ''}`} onClick={event => { selectedButton.current = event.currentTarget; setSummaryOpen(false); setSelectedId(s.id); }} aria-pressed={selectedId === s.id}><span className="admin-directory-person"><span className="admin-directory-avatar">{initials(s.fullName)}</span><span className="admin-directory-person-copy"><b>{s.fullName || 'Student'}</b><small>{value(s.studentId)} · {value(s.major)} · Sem {value(s.currentSemester)}</small></span></span><span className="admin-directory-cell">{value(s.studentId)}</span><span className="admin-directory-cell">{value(s.major)}</span><span className="admin-directory-cell">{value(s.currentSemester)}</span><span className={`admin-directory-badge ${scheduleStatusTone(s.workflowStatus)}`}>{value(s.workflowStatus)}</span></button>)}</div></div>}
      </section>
      <section className="admin-directory-detail" aria-label="Student details" aria-hidden={!student}>{student && <>
        <div className="admin-directory-detail-head"><span className="admin-directory-avatar large">{initials(student.fullName)}</span><div><span className="admin-directory-kicker">STUDENT DETAILS</span><h2>{student.fullName}</h2><p>{student.email}</p></div><div className="admin-directory-actions">{expandable && <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => setExpanded(true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>Expand</button>}{expandable && student.studentType === 'advising' && onOpenAdvisingStudent && <button type="button" className="secondary-button" disabled={!student.studentId} onClick={() => onOpenAdvisingStudent(student)} aria-label={`Open ${student.fullName} in Advising students`}>Open in Advising students</button>}{!expandable && student.studentType === 'advising' && <button type="button" className="secondary-button" onClick={() => { setTab('advising'); setSummaryOpen(true); }} disabled={!student.studentId}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h16M7 20v-8M12 20V4M17 20v-11"/></svg>Advising summary</button>}<button type="button" className="admin-directory-close" aria-label="Close student details" onClick={() => { setSummaryOpen(false); setSelectedId(null); selectedButton.current?.focus(); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div></div>
        {detailError && <p role="alert">{detailError}</p>}
        <div className="admin-directory-content" aria-busy={detailLoading}>
          {detailLoading && <p role="status">Loading student details…</p>}
          {sections.map(group => <section className="admin-directory-info-section" key={group.title}><h3>{group.title}</h3><dl className="admin-directory-info-fields">{group.fields.map(([label, val]) => <div key={label}><dt>{label}</dt><dd>{value(val)}</dd></div>)}</dl></section>)}
        </div>
      </>}</section>
    </div>
    {expanded && student && <StudentDetailsDialog student={student} loading={detailLoading} error={detailError} base={base} token={token} onRetry={() => setDetailKey(key => key + 1)} onClose={() => setExpanded(false)}/>}
    {summaryOpen && <AdvisingSummaryDetailsDialog selected={extra} loading={extraLoading} error={extraError} onClose={() => setSummaryOpen(false)} />}
  </section>;
}

import { Directory } from './Enhanced.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import SearchBar from './SearchBar.jsx';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import './assign-group-form.css';

const TERM_ORDER = ['Winter', 'Spring', 'Summer'];
const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const sameMajor = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();
const normalizeYear = value => String(value || '').trim().replace(/\s*\/\s*/, '-');
const studentKeyOf = student => String(student.studentId || student.id);

function GroupScheduleDialog({student, template, onClose}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const week = WEEK_DAYS.map(day => ({
    day,
    sessions: (template.sessions || [])
      .filter(session => session.day === day)
      .map(session => ({...session, type: session.activityType}))
  }));

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  return <dialog ref={dialogRef} className="assign-group-schedule-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="assign-group-schedule-header">
      <div><span>STUDY GROUP SCHEDULE</span><h2 id={titleId}>{student.fullName} · Group {template.studyGroup}</h2>
        <p>{template.academicYear} {template.term} · {student.major} · Semester {student.currentSemester}</p></div>
      <button type="button" className="assign-group-schedule-close" aria-label="Close schedule" onClick={onClose}>×</button>
    </header>
    <div className="assign-group-schedule-body">
      <WeeklyTimetable week={week} showHeading={false} showTimeHint={false} label={`${student.fullName}'s group schedule`}/>
    </div>
  </dialog>;
}

export default function AssignGroupForm({base, token}) {
  const root = String(base || '').replace(/\/$/, '');
  const [students, setStudents] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({assignment: '', major: ''});
  const [academicYear, setAcademicYear] = useState('');
  const [term, setTerm] = useState('');
  const [groupSelections, setGroupSelections] = useState({});
  const [busyStudentId, setBusyStudentId] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [schedulePreview, setSchedulePreview] = useState(null);
  const [result, setResult] = useState(null);
  const [success, setSuccess] = useState('');
  const [successVersion, setSuccessVersion] = useState(0);
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const headers = token ? {Authorization: `Bearer ${token}`} : {};
      const [studentResponse, templateResponse] = await Promise.all([
        fetch(`${root}/api/students?studentType=normal`, {headers}),
        fetch(`${root}/api/schedule-templates`, {headers})
      ]);
      const [studentData, templateData] = await Promise.all([
        studentResponse.json().catch(() => ({})),
        templateResponse.json().catch(() => ({}))
      ]);
      if (!studentResponse.ok) throw new Error(studentData.message || 'Could not load the normal students.');
      if (!templateResponse.ok) throw new Error(templateData.message || 'Could not load the schedule groups.');
      setStudents((studentData.students || []).filter(student => student.accountStatus !== 'inactive'));
      setTemplates(Array.isArray(templateData.templates) ? templateData.templates : []);
    } catch (error) {
      setLoadError(error.message || 'Could not load students and schedule groups.');
    } finally {
      setLoading(false);
    }
  }, [root, token]);

  useEffect(() => { load(); }, [load]);

  const years = useMemo(() => [...new Set(templates.map(template => normalizeYear(template.academicYear)).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a)), [templates]);
  const currentCalendarYear = String(new Date().getFullYear());
  const currentAcademicYear = years.find(year => year.split('-')[0] === currentCalendarYear) || years[0] || '';
  const terms = useMemo(() => [...new Set(templates
    .filter(template => normalizeYear(template.academicYear) === academicYear)
    .map(template => template.term))]
    .sort((a, b) => TERM_ORDER.indexOf(a) - TERM_ORDER.indexOf(b)), [academicYear, templates]);

  useEffect(() => {
    setAcademicYear(current => years.includes(current) ? current : currentAcademicYear);
  }, [currentAcademicYear, years]);

  useEffect(() => {
    setTerm(current => terms.includes(current) ? current : terms[0] || '');
  }, [terms]);

  const periodTemplates = useMemo(() => templates.filter(template =>
    normalizeYear(template.academicYear) === academicYear && template.term === term
  ), [academicYear, templates, term]);
  const majors = useMemo(() => [...new Set(students.map(student => String(student.major || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b)), [students]);
  const groupsByStudent = useMemo(() => new Map(students.map(student => {
    const options = [...new Set(periodTemplates
      .filter(template => sameMajor(template.major, student.major)
        && Number(template.semester) === Number(student.currentSemester)
        && (template.sessions || []).length > 0)
      .map(template => String(template.studyGroup)))];
    options.sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
    return [studentKeyOf(student), options];
  })), [periodTemplates, students]);

  const query = search.trim().toLowerCase();
  const visibleStudents = students.filter(student => {
    const assigned = Boolean(student.studyGroup);
    return (!query || [student.fullName, student.studentId, student.email, student.major]
      .some(value => String(value || '').toLowerCase().includes(query)))
      && (!filters.assignment || filters.assignment === (assigned ? 'assigned' : 'not-assigned'))
      && (!filters.major || student.major === filters.major);
  });

  function selectedGroupFor(student) {
    const key = studentKeyOf(student);
    if (Object.prototype.hasOwnProperty.call(groupSelections, key)) return groupSelections[key];
    return String(student.studyGroup || '');
  }

  function templateFor(student, group) {
    return periodTemplates.find(template => sameMajor(template.major, student.major)
      && Number(template.semester) === Number(student.currentSemester)
      && String(template.studyGroup) === String(group)
      && (template.sessions || []).length > 0);
  }

  async function save(target) {
    setBusyStudentId(studentKeyOf(target.student));
    setResult(null);
    setSuccess('');
    try {
      const headers = {'Content-Type': 'application/json'};
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(`${root}/api/students/${encodeURIComponent(target.student.studentId)}/study-group`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({studyGroup: target.group, academicYear: target.academicYear, term: target.term})
      });
      const responseText = await response.text();
      let data;
      try { data = responseText ? JSON.parse(responseText) : {}; } catch { data = responseText; }
      if (!response.ok) {
        setResult({ok: false, status: response.status, data});
        return;
      }
      setGroupSelections(current => ({...current, [studentKeyOf(target.student)]: target.group}));
      setSuccessVersion(version => version + 1);
      setSuccess(`${target.student.fullName} was assigned to group ${target.group}.`);
      await load();
    } catch (error) {
      setResult({ok: false, status: 0, data: error.message || 'Could not save this group assignment.'});
    } finally {
      setBusyStudentId('');
    }
  }

  function requestSave(student, group) {
    if (!group || !student.studentId || !academicYear || !term) {
      setResult({ok: false, status: 0, data: 'Choose a study group, academic year and term before saving.'});
      return;
    }
    setConfirmation({student, group, academicYear, term});
  }

  const activeFilters = Number(Boolean(filters.assignment)) + Number(Boolean(filters.major));
  const resultMessage = typeof result?.data === 'string'
    ? result.data
    : result?.data?.message || result?.data?.error || 'Please try again.';

  return <div className="assign-group-page">
    {success && <LoginSuccessToast key={successVersion} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss student assignment notification"/>}
    {result && !result.ok && <div className="feedback-error-toast assign-group-error-toast" role="alert">
      <span className="feedback-error-icon" aria-hidden="true">!</span>
      <div className="feedback-error-content"><strong>Could not assign the study group</strong><p>{resultMessage}</p></div>
      <button type="button" className="feedback-error-dismiss" aria-label="Dismiss assignment error" onClick={() => setResult(null)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </div>}
    {confirmation && <AccountStatusConfirmation
      message={`Are you sure you want to assign ${confirmation.student.fullName} to group ${confirmation.group} for ${confirmation.term} ${confirmation.academicYear}?`}
      dismissLabel="Close student assignment confirmation"
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}
    />}

    <div className="assign-group-search">
      <SearchBar value={search} onChange={setSearch} ariaLabel="Search normal students" placeholder="Search by student ID, name, email or major"
        activeCount={activeFilters} onClearFilters={() => setFilters({assignment: '', major: ''})}>
        <label className="form-field"><span>Group assignment</span>
          <select value={filters.assignment} onChange={event => setFilters(current => ({...current, assignment: event.target.value}))}>
            <option value="">All students</option><option value="assigned">Assigned</option><option value="not-assigned">Not assigned</option>
          </select>
        </label>
        <label className="form-field"><span>Major</span>
          <select value={filters.major} onChange={event => setFilters(current => ({...current, major: event.target.value}))}>
            <option value="">All majors</option>{majors.map(major => <option key={major} value={major}>{major}</option>)}
          </select>
        </label>
      </SearchBar>
    </div>

    <section className="assign-group-period-panel" aria-label="Schedule period">
      <div className="assign-group-period-copy">
        <h2>Schedule period</h2>
        <p>Choose the academic year and term for the student list.</p>
      </div>
      <div className="assign-group-period">
        <label className="form-field"><span>Academic year</span>
          <select value={academicYear} onChange={event => { setAcademicYear(event.target.value); setGroupSelections({}); setSchedulePreview(null); setResult(null); }} disabled={loading || !years.length}>
            {!years.length && <option value="">No schedule years available</option>}
            {years.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <label className="form-field"><span>Term</span>
          <select value={term} onChange={event => { setTerm(event.target.value); setGroupSelections({}); setSchedulePreview(null); setResult(null); }} disabled={loading || !terms.length}>
            {!terms.length && <option value="">No terms available</option>}
            {terms.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>
    </section>

    <Directory className="assign-group-directory" label="Normal students"
      head={`${visibleStudents.length} ${visibleStudents.length === 1 ? 'student' : 'students'}`}
      loading={loading} loadingLabel="Loading normal students…" error={loadError} onRetry={load}
      empty={students.length ? 'No students match your search and filters.' : 'No normal students were found.'}
      columns={['Student', 'Student ID', 'Major / semester', 'Study group', 'Status', 'Schedule', 'Save']}
      template="minmax(190px, 1.35fr) minmax(100px, .7fr) minmax(130px, .9fr) minmax(155px, 1.05fr) minmax(120px, .8fr) minmax(100px, .65fr) minmax(90px, .55fr)"
      rows={visibleStudents.map(student => {
        const key = studentKeyOf(student);
        const options = groupsByStudent.get(key) || [];
        const currentGroup = String(student.studyGroup || '');
        const selectedGroup = selectedGroupFor(student);
        const schedule = templateFor(student, selectedGroup);
        const isSaving = busyStudentId === key;
        const canSave = Boolean(schedule && student.studentId && selectedGroup !== currentGroup && !busyStudentId);
        return {
          id: key,
          name: student.fullName || '—',
          sub: student.email || '',
          cells: [
            student.studentId || '—',
            <>{student.major || '—'}<small>Semester {student.currentSemester || '—'}</small></>,
            <label className="form-field assign-group-row-select-field">
              <span className="assign-group-visually-hidden">Study group</span>
              <select aria-label={`Study group for ${student.fullName || student.studentId}`}
                value={selectedGroup} disabled={loading || isSaving || !options.length}
                onChange={event => { setGroupSelections(current => ({...current, [key]: event.target.value})); setSchedulePreview(null); setResult(null); }}>
                {!options.length && <option value={currentGroup}>{currentGroup ? `Current group ${currentGroup}` : 'No groups available'}</option>}
                {options.length > 0 && <option value="">Choose a group</option>}
                {currentGroup && !options.includes(currentGroup) && <option value={currentGroup} disabled>Current group {currentGroup} · unavailable for this term</option>}
                {options.map(group => <option key={group} value={group}>Group {group}</option>)}
              </select>
            </label>,
            <span className={`assign-group-status${currentGroup ? ' is-assigned' : ' is-unassigned'}`}>{currentGroup ? 'Assigned' : 'Not assigned'}</span>,
            <button type="button" className="secondary-button assign-group-action-button" disabled={!schedule || Boolean(busyStudentId)}
              onClick={() => setSchedulePreview({student, template: schedule})}>Schedule</button>,
            <button type="button" className="action-submit assign-group-action-button assign-group-save-button" disabled={!canSave}
              onClick={() => requestSave(student, selectedGroup)}>{isSaving ? 'Saving…' : 'Save'}</button>
          ],
        };
      })}
      />
    {schedulePreview && <GroupScheduleDialog student={schedulePreview.student} template={schedulePreview.template} onClose={() => setSchedulePreview(null)}/>}
  </div>;
}

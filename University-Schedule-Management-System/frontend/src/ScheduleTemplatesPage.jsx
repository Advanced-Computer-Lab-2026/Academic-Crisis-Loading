import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ClearButton from './ClearButton.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorToast from './ErrorToast.jsx';
import ScheduleTemplateForm from './ScheduleTemplateForm.jsx';
import './course-catalogues.css';
import './schedule-template-list.css';

const EMPTY_FILTERS = { academicYear: '', term: '', major: '', semester: '', studyGroup: '' };
const yearKey = value => String(value || '').trim().replace(/\s*\/\s*/, '-');
const templateKey = template => [template.academicYear, template.term, template.major, template.semester, template.studyGroup].join('|');
const displayValue = value => value == null || value === '' ? 'Not provided' : String(value);
const sameCode = (a, b) => String(a ?? '').replace(/\s+/g, '').toUpperCase() === String(b ?? '').replace(/\s+/g, '').toUpperCase();
const typeName = type => type.charAt(0).toUpperCase() + type.slice(1);
const rowsFrom = sessions => {
  const seen = new Set();
  return (sessions || []).filter(s => { const key = `${s.courseCode}|${s.activityType}|${s.groupNumber}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .map(s => ({ courseCode: s.courseCode, activityType: s.activityType, groupNumber: String(s.groupNumber) }));
};
const rowsSignature = rows => JSON.stringify(rows.map(r => `${r.courseCode}|${r.activityType}|${r.groupNumber}`).sort());
const Chevron = () => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>;

function ScheduleTemplateCreateDialog({ base, token, onCreated, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector('select')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  function keepFocus(event) {
    if (event.defaultPrevented || event.key !== 'Tab' || event.target.closest('dialog') !== dialogRef.current) return;
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')].filter(control => control.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  return <dialog ref={dialogRef} className="schedule-template-dialog" aria-labelledby={titleId}
    onKeyDown={keepFocus} onCancel={event => { if (event.target !== dialogRef.current) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="schedule-template-dialog-header">
      <div><span className="schedule-template-dialog-kicker">Schedule templates</span><h2 id={titleId}>Create normal student schedule template</h2></div>
      <button type="button" className="schedule-template-dialog-close" aria-label="Close create schedule template" disabled={busy} onClick={onClose}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div className="schedule-template-dialog-body">
      <ScheduleTemplateForm mode="create" base={base} token={token} title="Create normal student schedule template" onCreated={onCreated} onBusyChange={setBusy}/>
    </div>
  </dialog>;
}

function ScheduleTemplateUpdateDialog({ template, base, token, onUpdated, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [major, setMajor] = useState(template.major || '');
  const [semester, setSemester] = useState(String(template.semester ?? ''));
  const [studyGroup, setStudyGroup] = useState(template.studyGroup || '');
  const [attempted, setAttempted] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offerings, setOfferings] = useState([]);
  const [offeringsError, setOfferingsError] = useState('');
  const initialRows = useMemo(() => rowsFrom(template.sessions), [template]);
  const [rows, setRows] = useState(initialRows);
  const [removal, setRemoval] = useState(null);
  const root = String(base || '').replace(/\/$/, '');
  const originalMajor = String(template.major ?? '');
  const originalStudyGroup = String(template.studyGroup ?? '');
  const majorMissing = attempted && !major.trim();
  const semesterNumber = Number(semester);
  const semesterInvalid = attempted && (!semester.trim() || !Number.isInteger(semesterNumber) || semesterNumber < 1 || semesterNumber > 20);
  const studyGroupMissing = attempted && !studyGroup.trim();
  const sessionsChanged = rowsSignature(rows) !== rowsSignature(initialRows);
  const changed = major.trim().toUpperCase() !== originalMajor.toUpperCase()
    || semesterNumber !== Number(template.semester)
    || studyGroup.trim() !== originalStudyGroup
    || sessionsChanged;

  // Published offerings open to this cohort; sessions can only be picked from these.
  const available = useMemo(() => offerings
    .filter(o => yearKey(o.academicYear) === yearKey(template.academicYear) && o.term === template.term
      && (o.eligibleGroups || []).some(g => sameCode(g.major, major) && String(g.semester) === String(semesterNumber)))
    .sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode))), [offerings, template, major, semesterNumber]);
  const offeringOf = row => available.find(o => sameCode(o.courseCode, row.courseCode));
  const slotsOf = row => (offeringOf(row)?.slots || []).filter(s => s.type === row.activityType && String(s.groupNumber) === row.groupNumber);
  const typesOf = row => { const types = new Set((offeringOf(row)?.slots || []).map(s => s.type)); return ['lecture', 'tutorial', 'lab'].filter(t => types.has(t)); };
  const eligibleSlots = row => (offeringOf(row)?.slots || []).filter(s => {
    if (s.type !== row.activityType) return false;
    const sg = studyGroup.trim();
    if (!sg) return false;
    return s.type === 'lecture' ? String(s.groupNumber) === sg : s.parentGroup == null || String(s.parentGroup) === sg;
  });
  const groupsOf = (row, index) => {
    const taken = new Set(rows.filter((other, i) => i !== index && sameCode(other.courseCode, row.courseCode) && other.activityType === row.activityType).map(other => other.groupNumber));
    return [...new Set(eligibleSlots(row).filter(s => !taken.has(String(s.groupNumber))).map(s => String(s.groupNumber)))].sort((a, b) => Number(a) - Number(b));
  };
  const setRow = (index, patch) => { setError(''); setRows(old => old.map((row, i) => i === index ? { ...row, ...patch } : row)); };
  const valid = Boolean(major.trim()) && Number.isInteger(semesterNumber) && semesterNumber >= 1 && semesterNumber <= 20 && Boolean(studyGroup.trim());

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(`${root}/api/offerings?status=published`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
        if (!response.ok) throw new Error('Could not load the published course offerings.');
        const data = await response.json().catch(() => ({}));
        if (!controller.signal.aborted) setOfferings(data.offerings || []);
      } catch (failure) {
        if (!controller.signal.aborted) setOfferingsError(failure.message);
      }
    })();
    return () => controller.abort();
  }, [root, token]);

  function keepFocus(event) {
    if (confirmation || removal !== null || event.defaultPrevented || event.key !== 'Tab' || event.target.closest('dialog') !== dialogRef.current) return;
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary')].filter(control => control.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  function submit(event) {
    event.preventDefault();
    setAttempted(true);
    setError('');
    if (!valid) { setError('Complete the required fields and check the highlighted values.'); return; }
    if (!changed) return;
    const complete = rows.filter(r => r.courseCode && r.activityType && r.groupNumber !== '');
    if (complete.length !== rows.length) { setError('Finish or remove the incomplete session rows.'); return; }
    if (sessionsChanged && !complete.length) { setError('An update needs at least one session.'); return; }
    const payload = {};
    if (major.trim().toUpperCase() !== originalMajor.toUpperCase()) payload.major = major.trim().toUpperCase();
    if (semesterNumber !== Number(template.semester)) payload.semester = semesterNumber;
    if (studyGroup.trim() !== originalStudyGroup) payload.studyGroup = studyGroup.trim();
    if (sessionsChanged) payload.sessions = complete.map(r => ({ courseCode: r.courseCode, activityType: r.activityType, groupNumber: String(r.groupNumber) }));
    setConfirmation({ payload, target: { major: major.trim().toUpperCase(), semester: semesterNumber, studyGroup: studyGroup.trim(), sessions: sessionsChanged } });
  }

  async function save(target) {
    setBusy(true);
    setError('');
    try {
      const path = [template.academicYear, template.term, template.major, template.semester, template.studyGroup].map(encodeURIComponent).join('/');
      const response = await fetch(`${root}/api/schedule-templates/${path}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(target.payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not update this schedule template.');
      onUpdated(data.template || { ...template, ...target.target });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const confirmationMessage = confirmation
    ? `Are you sure you want to update this schedule template to ${confirmation.target.major}, semester ${confirmation.target.semester}, study group ${confirmation.target.studyGroup}${confirmation.target.sessions ? ' with the edited sessions' : ''}?`
    : '';

  return <dialog ref={dialogRef} className="schedule-template-dialog schedule-template-update-dialog" style={{ width: 'min(760px, calc(100% - 32px))' }} aria-labelledby={titleId}
    onKeyDown={keepFocus} onCancel={event => { if (event.target !== dialogRef.current) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="schedule-template-dialog-header">
      <div><span className="schedule-template-dialog-kicker">Schedule templates</span><h2 id={titleId}>Update schedule template</h2></div>
      <button type="button" className="schedule-template-dialog-close" aria-label="Close update schedule template" disabled={busy} onClick={onClose}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div className="schedule-template-update-body">

      <div className="schedule-template-fixed-term"><span>Academic year</span><strong>{template.academicYear}</strong><span>Term</span><strong>{template.term}</strong></div>
      <form className="schedule-template-edit-form" noValidate onSubmit={submit}>
        <label className="catalogue-field"><span>Major <i className="required-mark">Required</i></span>
          <input required maxLength={60} value={major} aria-invalid={majorMissing || undefined} aria-describedby={majorMissing ? `${titleId}-major-error` : undefined} onChange={event => { setMajor(event.target.value); setError(''); }}/>
          {majorMissing && <small id={`${titleId}-major-error`} className="schedule-template-field-error">This field is required</small>}
        </label>
        <label className="catalogue-field"><span>Semester <i className="required-mark">Required</i></span>
          <input required type="number" min="1" max="20" step="1" value={semester} aria-invalid={semesterInvalid || undefined} aria-describedby={semesterInvalid ? `${titleId}-semester-error` : undefined} onChange={event => { setSemester(event.target.value); setError(''); }}/>
          {semesterInvalid && <small id={`${titleId}-semester-error`} className="schedule-template-field-error">{semester.trim() ? 'Choose a whole number from 1 to 20' : 'This field is required'}</small>}
        </label>
        <label className="catalogue-field"><span>Study group <i className="required-mark">Required</i></span>
          <input required maxLength={30} value={studyGroup} aria-invalid={studyGroupMissing || undefined} aria-describedby={studyGroupMissing ? `${titleId}-group-error` : undefined} onChange={event => { setStudyGroup(event.target.value); setError(''); }}/>
          {studyGroupMissing && <small id={`${titleId}-group-error`} className="schedule-template-field-error">This field is required</small>}
        </label>
        <div className="schedule-template-form" style={{ padding: 0, border: 0, boxShadow: 'none', borderRadius: 0, background: 'none' }}>
          <div className="form-field schedule-template-sessions" style={{ marginTop: 4 }}>
            <span>Sessions</span>
            {offeringsError && <p className="muted">{offeringsError}</p>}
            {!offeringsError && !available.length && <p className="muted">No published course offering is open to this major and semester in this term.</p>}
            {rows.map((row, i) => {
              const slots = slotsOf(row);
              const offering = offeringOf(row);
              return <div key={i} className="action-card schedule-template-session">
                <div className="schedule-template-session-heading">
                  <b>Session {i + 1}</b>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => setRemoval(i)}>Remove</button>
                </div>
                <div className="field-grid">
                  <label className="form-field"><span>Course</span>
                    <select value={offering?.courseCode ?? row.courseCode} disabled={busy} onChange={event => setRow(i, { courseCode: event.target.value, activityType: '', groupNumber: '' })}>
                      <option value="">Choose a course</option>
                      {available.map(o => <option key={o.id} value={o.courseCode}>{o.courseCode} — {o.courseName}</option>)}
                      {row.courseCode && !offering && <option value={row.courseCode}>{row.courseCode} (no longer offered)</option>}
                    </select></label>
                  <label className="form-field"><span>Activity type</span>
                    <select value={row.activityType} disabled={busy || !offering} onChange={event => {
                      const type = event.target.value;
                      const options = type ? groupsOf({ ...row, activityType: type }, i) : [];
                      setRow(i, { activityType: type, groupNumber: type === 'lecture' && options.length === 1 ? options[0] : '' });
                    }}>
                      <option value="">Choose a type</option>
                      {typesOf(row).map(t => <option key={t} value={t}>{typeName(t)}</option>)}
                      {row.activityType && !typesOf(row).includes(row.activityType) && <option value={row.activityType}>{typeName(row.activityType)}</option>}
                    </select></label>
                  <label className="form-field"><span>Group</span>
                    <select value={row.groupNumber} disabled={busy || !row.activityType || !studyGroup.trim()} onChange={event => setRow(i, { groupNumber: event.target.value })}>
                      <option value="">Choose a group</option>
                      {groupsOf(row, i).map(g => <option key={g} value={g}>Group {g}</option>)}
                      {row.groupNumber && !groupsOf(row, i).includes(row.groupNumber) && <option value={row.groupNumber}>Group {row.groupNumber}</option>}
                    </select></label>
                  <div className="form-field"><span>From the course offering</span>
                    <small className="muted">{slots.length
                      ? slots.map((s, k) => <span key={k} style={{ display: 'block' }}>{s.day} · {s.startTime}–{s.endTime} · Room {s.room}</span>)
                      : !studyGroup.trim() ? 'Enter the study group first.' : 'Day, time and room appear once a group is chosen.'}</small></div>
                </div>
              </div>;
            })}
            <button type="button" className="secondary-button schedule-template-add-session" disabled={busy || !available.length} onClick={() => { setError(''); setRows(old => [...old, { courseCode: '', activityType: '', groupNumber: '' }]); }}>+ Add session</button>
          </div>
        </div>
        {error && <ErrorToast message={error} dismissLabel="Dismiss schedule template error" onDismiss={() => setError('')}/>}
        <div className="schedule-template-edit-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </div>
    {removal !== null && <AccountStatusConfirmation className="schedule-template-confirmation" message={`Are you sure you want to remove session ${removal + 1}?`} dismissLabel="Close session removal confirmation" onCancel={() => setRemoval(null)} onConfirm={() => { const index = removal; setRemoval(null); setRows(old => old.filter((_, rowIndex) => rowIndex !== index)); setError(''); }}/>}
    {confirmation && <AccountStatusConfirmation className="schedule-template-confirmation" message={confirmationMessage} dismissLabel="Close schedule template confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>}
  </dialog>;
}

export default function ScheduleTemplatesPage({ base, token }) {
  const root = String(base || '').replace(/\/$/, '');
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [updatingTemplate, setUpdatingTemplate] = useState(null);
  const [success, setSuccess] = useState('');
  const [successVersion, setSuccessVersion] = useState(0);
  const id = useId();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    (async () => {
      try {
        const response = await fetch(`${root}/api/schedule-templates`, { headers, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load schedule templates.');
        if (!controller.signal.aborted) setTemplates(Array.isArray(data.templates) ? data.templates : []);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [root, token, reload]);

  const years = [...new Set(templates.map(template => yearKey(template.academicYear)).filter(Boolean))].sort().reverse();
  const terms = [...new Set(templates.map(template => template.term).filter(Boolean))].sort();
  const majors = [...new Set(templates.map(template => template.major).filter(Boolean))].sort();
  const semesters = [...new Set(templates.map(template => String(template.semester)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  const studyGroups = [...new Set(templates.map(template => String(template.studyGroup)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  const filteredTemplates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return templates.filter(template => {
      const sessionText = (template.sessions || []).map(session => `${session.courseCode || ''} ${session.activityType || ''} ${session.groupNumber || ''}`).join(' ');
      const text = `${template.academicYear} ${template.term} ${template.major} ${template.semester} ${template.studyGroup} ${sessionText}`.toLowerCase();
      return (!query || text.includes(query))
        && (!filters.academicYear || yearKey(template.academicYear) === filters.academicYear)
        && (!filters.term || template.term === filters.term)
        && (!filters.major || template.major === filters.major)
        && (!filters.semester || String(template.semester) === filters.semester)
        && (!filters.studyGroup || String(template.studyGroup) === filters.studyGroup);
    });
  }, [templates, search, filters]);
  const filtersActive = Object.values(filters).some(Boolean);
  const refresh = useCallback(() => setReload(value => value + 1), []);

  return <section className="course-catalogues-page schedule-templates-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head catalogue-page-heading">
      <div><h1 id={`${id}-title`}>Normal student schedule template</h1></div>
      <button type="button" className="primary-button catalogue-add-button" disabled={loading} onClick={() => setCreateOpen(true)}><span aria-hidden="true">+</span> Create normal student schedule template</button>
    </div>
    {success && <LoginSuccessToast key={successVersion} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
    <div className="catalogue-toolbar">
      <div className="catalogue-search-row">
        <label className="catalogue-search"><span className="header-sr-only">Search schedule templates</span><input type="search" value={search} placeholder="Search by year, term, major, semester, group or course" onChange={event => setSearch(event.target.value)}/></label>
        <button className="catalogue-filter-toggle" type="button" aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(value => !value)}>Filters <Chevron/></button>
      </div>
      <div className="catalogue-filters schedule-template-filters" id={`${id}-filters`} hidden={!filtersOpen}>
        <label className="catalogue-field"><span>Academic year</span><select data-native-select value={filters.academicYear} onChange={event => setFilters(current => ({ ...current, academicYear: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="catalogue-field"><span>Term</span><select data-native-select value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{terms.map(term => <option key={term}>{term}</option>)}</select></label>
        <label className="catalogue-field"><span>Major</span><select data-native-select value={filters.major} onChange={event => setFilters(current => ({ ...current, major: event.target.value }))}><option value="">All majors</option>{majors.map(major => <option key={major}>{major}</option>)}</select></label>
        <label className="catalogue-field"><span>Semester</span><select data-native-select value={filters.semester} onChange={event => setFilters(current => ({ ...current, semester: event.target.value }))}><option value="">All semesters</option>{semesters.map(semester => <option key={semester}>{semester}</option>)}</select></label>
        <label className="catalogue-field"><span>Study group</span><select data-native-select value={filters.studyGroup} onChange={event => setFilters(current => ({ ...current, studyGroup: event.target.value }))}><option value="">All study groups</option>{studyGroups.map(group => <option key={group}>{group}</option>)}</select></label>
        <ClearButton className="secondary-button catalogue-clear" disabled={!filtersActive} onClear={() => setFilters(EMPTY_FILTERS)}/>
      </div>
    </div>
    <p className="catalogue-count" role="status" aria-live="polite">{loading ? 'Loading schedule templates…' : loadError ? 'Schedule templates unavailable' : `${filteredTemplates.length}${search || filtersActive ? ` of ${templates.length}` : ''} schedule template${filteredTemplates.length === 1 ? '' : 's'}`}</p>
    {loadError ? <div className="catalogue-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={refresh}>Try again</button></div>
      : loading ? <div className="catalogue-state">Loading schedule templates…</div>
      : !filteredTemplates.length ? <div className="catalogue-state">{templates.length ? 'No schedule templates match your search or filters.' : 'No schedule templates have been created yet.'}</div>
      : <div className="catalogue-list">{filteredTemplates.map(template => {
        const sessions = Array.isArray(template.sessions) ? template.sessions : [];
        return <article className="catalogue-card schedule-template-card" key={templateKey(template)} aria-label={`${template.major} semester ${template.semester}, study group ${template.studyGroup}, ${template.term} ${template.academicYear}`}>
          <header className="catalogue-card-header">
            <div className="catalogue-card-identity">
              <div className="schedule-template-badges"><span className="catalogue-code">{template.term} {template.academicYear}</span><span className="schedule-template-study-group">Study group {displayValue(template.studyGroup)}</span></div>
              <h2>{displayValue(template.major)} · Semester {displayValue(template.semester)}</h2>
              <div className="catalogue-snippet"><span>{sessions.length} session{sessions.length === 1 ? '' : 's'}</span><span>Ready for normal-student schedules</span></div>
            </div>
            <div className="catalogue-card-actions">
              <button type="button" className="catalogue-edit" aria-label={`Update template for ${template.major} semester ${template.semester}, study group ${template.studyGroup}`} onClick={() => setUpdatingTemplate(template)}>Update</button>
            </div>
          </header>
          {sessions.length > 0 && <details className="schedule-template-session-details">
            <summary>View sessions ({sessions.length})</summary>
            <ul>{sessions.map((session, index) => <li key={`${session.courseCode || 'session'}-${session.activityType || ''}-${session.groupNumber || ''}-${index}`}>
              <strong>{displayValue(session.courseCode)}</strong><span>{session.activityType ? `${session.activityType} group ${displayValue(session.groupNumber)}` : `Group ${displayValue(session.groupNumber)}`}</span>
            </li>)}</ul>
          </details>}
        </article>;
      })}</div>}
    {createOpen && <ScheduleTemplateCreateDialog base={base} token={token} onCreated={({message}) => {
      setCreateOpen(false);
      setSuccessVersion(value => value + 1);
      setSuccess(message);
      refresh();
    }} onClose={() => setCreateOpen(false)}/>}
    {updatingTemplate && <ScheduleTemplateUpdateDialog template={updatingTemplate} base={base} token={token} onClose={() => setUpdatingTemplate(null)} onUpdated={updated => {
      setUpdatingTemplate(null);
      setSuccessVersion(value => value + 1);
      setSuccess(`Schedule template updated for ${updated.major}, semester ${updated.semester}, study group ${updated.studyGroup}.`);
      refresh();
    }}/>}
  </section>;
}
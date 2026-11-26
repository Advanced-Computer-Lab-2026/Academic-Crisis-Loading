import SearchBar from './SearchBar.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { COURSE_SEASONS, COURSE_TYPES, courseList } from './CourseCatalogueForm.jsx';
import CreateCourseCatalogueDialog from './CreateCourseCatalogueDialog.jsx';
import ImportCataloguesDialog from './ImportCataloguesDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import ClearButton from './ClearButton.jsx';
import { Chips, DetailPanel, Facts, Icon, Section, Skeleton, State, seasonTone } from './CourseHubParts.jsx';
import './course-catalogues.css';

const emptyFilters = { q: '', courseType: '', faculty: '', major: '', semester: '', season: '' };
const keyOf = course => String(course.code || course.id || course._id);
const text = value => value == null || value === '' ? 'Not provided' : String(value);
const typeText = value => value === 'huma' ? 'HUMA' : value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Not provided';
const typeTone = value => ({ core: 'violet', elective: 'teal', huma: 'orange' })[value] || 'neutral';
const dateText = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not provided';
const semesterByMajor = course => {
  const byMajor = course.recommendedSemesterByMajor;
  return byMajor && typeof byMajor === 'object' && Object.keys(byMajor).length ? Object.entries(byMajor).map(([major, semester]) => `${major}: ${semester}`).join(' · ') : '';
};

function CourseDetails({ course }) {
  const byMajor = semesterByMajor(course);
  const dates = [['Created', course.createdAt], ['Last updated', course.updatedAt]].filter(([, value]) => value).map(([label, value]) => [label, dateText(value)]);
  const semester = Number(course.recommendedSemester);
  const hours = [['lecture', 'Lecture hours', course.lectureHours], ['tutorial', 'Tutorial hours', course.tutorialHours], ['lab', 'Lab hours', course.labHours]];
  const prerequisites = courseList(course.prerequisites);
  return <>
    <div className="cd-glance">
      <div className="cd-credit"><strong>{text(course.creditHours)}</strong><span>Credit hours</span></div>
      <div className="cd-semester"><span>Recommended semester</span><strong>{text(course.recommendedSemester)}</strong>
        {semester >= 1 && semester <= 10 && <ol aria-hidden="true">{Array.from({ length: 10 }, (_, index) => <li key={index} className={index + 1 === semester ? 'is-current' : index + 1 < semester ? 'is-before' : ''}/>)}</ol>}
      </div>
    </div>
    <Section title="Teaching hours" icon="clock">
      {hours.some(([, , value]) => Number(value) > 0) && <div className="cd-hours-bar" aria-hidden="true">{hours.filter(([, , value]) => Number(value) > 0).map(([type, , value]) => <i key={type} className={`is-${type}`} style={{ flexGrow: Number(value) }}/>)}</div>}
      <dl className="ct-hours">{hours.map(([type, label, value]) => <div key={type} className={`is-${type}`}><dt>{label}</dt><dd>{text(value)}</dd></div>)}</dl>
    </Section>
    <Section title="Curriculum" icon="cap">
      <Facts items={[
        ['Course type', <span className={`ct-chip is-${typeTone(course.courseType)}`}>{typeText(course.courseType)}</span>],
        ['Faculty', text(course.faculty)],
        ['Majors', <Chips items={courseList(course.majors)} empty="None"/>],
        ...(byMajor ? [['Recommended semester by major', byMajor]] : [])
      ]}/>
      <div className="cd-seasons"><span className="cd-label">Offering seasons</span><div>{courseList(course.offeringSeasons).length ? courseList(course.offeringSeasons).map(season => <span key={season} className={`cd-season ct-term-tone is-${seasonTone(season)}`}><Icon name={season} size={18}/>{season}</span>) : <span className="ct-none">None</span>}</div></div>
    </Section>
    <Section title="Prerequisites" icon="layers">{prerequisites.length ? <div className="cd-path"><div>{prerequisites.map(code => <span key={code} className="cd-node">{code}</span>)}</div><span className="cd-path-arrow" aria-hidden="true"><Icon name="arrow" size={20}/></span><span className="cd-node is-current">{course.code}</span></div> : <span className="ct-none">None</span>}</Section>
    {dates.length > 0 && <dl className="cd-record">{dates.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
  </>;
}

export default function CourseCataloguePage({ base, token, importRequested = false, onImportClosed }) {
  const api = String(base || '').replace(/\/$/, '');
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [selectedKey, setSelectedKey] = useState(null);
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(importRequested);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [success, setSuccess] = useState('');
  const pending = useRef(false);
  const mounted = useRef(false);
  const selectedButton = useRef(null);
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (importRequested) setImporting(true); }, [importRequested]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError('');
    (async () => {
      try {
        const response = await fetch(`${api}/api/courses`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load course catalogues.');
        const list = Array.isArray(data.courses) ? data.courses : Array.isArray(data) ? data : null;
        if (!list) throw new Error('Could not load course catalogues.');
        if (!controller.signal.aborted) setCourses(list);
      } catch (error) { if (!controller.signal.aborted) setLoadError(error.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [api, token, reload]);

  const visible = useMemo(() => courses.filter(course => {
    const query = filters.q.trim().toLowerCase();
    return (!query || `${course.code} ${course.name}`.toLowerCase().includes(query)) && (!filters.courseType || course.courseType === filters.courseType)
      && (!filters.faculty || course.faculty === filters.faculty) && (!filters.major || courseList(course.majors).includes(filters.major))
      && (!filters.semester || String(course.recommendedSemester) === filters.semester) && (!filters.season || courseList(course.offeringSeasons).includes(filters.season));
  }), [courses, filters]);
  const options = (field, defaults = []) => [...new Set([...defaults, ...courses.flatMap(course => field === 'majors' ? courseList(course.majors) : [course[field]]).filter(Boolean)])];
  const filtered = Object.values(filters).some(Boolean);
  const locked = busy || Boolean(editing);
  const selected = visible.find(course => keyOf(course) === selectedKey);

  useEffect(() => { if (selectedKey && !loading && !selected) setSelectedKey(null); }, [selectedKey, loading, selected]);

  function edit(course) { setSaveError(null); setEditing(course); }
  function askDelete(course) { setSaveError(null); setConfirmation({ kind: 'delete', course }); }
  function closeImport() { setImporting(false); onImportClosed?.(); }

  async function mutate(target) {
    if (!target || pending.current) return;
    pending.current = true; setBusy(true); setSaveError(null); setSuccess('');
    const method = target.kind === 'create' ? 'POST' : target.kind === 'update' ? 'PATCH' : 'DELETE';
    try {
      const response = await fetch(`${api}/api/courses${target.course ? `/${encodeURIComponent(keyOf(target.course))}` : ''}`, {
        method, headers: { ...(target.payload ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(target.payload ? { body: JSON.stringify(target.payload) } : {})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || `Could not ${target.kind === 'delete' ? 'delete' : 'save'} this course catalogue.`);
      if (!mounted.current) return;
      if (target.kind === 'delete') {
        setCourses(current => current.filter(course => keyOf(course) !== keyOf(target.course)));
      } else {
        if (data.course) setCourses(current => [...current.filter(course => keyOf(course) !== keyOf(data.course)), data.course].sort((a, b) => a.recommendedSemester - b.recommendedSemester || a.code.localeCompare(b.code)));
        if (!data.course || loadError) setReload(value => value + 1);
        if (target.kind === 'update') setEditing(null);
        else { setCreating(false); setFilters(emptyFilters); }
      }
      setSuccess(`Course catalogue ${target.kind === 'delete' ? target.course.code : data.course?.code || target.course?.code || target.payload.code} ${target.kind === 'delete' ? 'deleted' : target.kind === 'update' ? 'updated' : 'added'} successfully.`);
    } catch (error) { if (mounted.current) setSaveError({ message: error.message }); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  function filterSelect(key, label, values) {
    const allLabel = { courseType: 'All course types', faculty: 'All faculties', major: 'All majors', semester: 'All semesters', season: 'All seasons' };
    return <label className="form-field"><span>{label}</span><select name={key} data-native-select value={filters[key]} disabled={locked} onChange={event => setFilters(current => ({ ...current, [key]: event.target.value }))}><option value="">{allLabel[key]}</option>{values.map(value => <option key={value} value={value}>{key === 'courseType' ? typeText(value) : value}</option>)}</select></label>;
  }

  return <section className="ct-page course-catalogues-page" aria-label="Course Catalogues">
    {success && <LoginSuccessToast key={success} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss course catalogue notification"/>}
    <SearchBar value={filters.q} disabled={locked} onChange={value => setFilters(current => ({ ...current, q: value }))} ariaLabel="Search by course code or name" placeholder="Search by course code or name" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'q' && value).length}>
      {filterSelect('courseType', 'Course type', options('courseType', COURSE_TYPES))}{filterSelect('faculty', 'Faculty', options('faculty'))}{filterSelect('major', 'Major', options('majors'))}{filterSelect('semester', 'Semester', Array.from({ length: 10 }, (_, index) => index + 1))}{filterSelect('season', 'Season', COURSE_SEASONS)}
      <ClearButton className="secondary-button" disabled={locked || !filtered} onClear={() => setFilters(emptyFilters)}/>
    </SearchBar>

    <div className={`admin-directory-layout${selected ? ' has-detail' : ''}`}>
      <section className="admin-directory-list ct-list is-catalogue" aria-labelledby={`${id}-count`}>
        <div className="admin-directory-list-head ct-list-head">
          <h2 id={`${id}-count`} role="status" aria-live="polite">{loading ? 'Loading course catalogues…' : loadError ? 'Course catalogues unavailable' : `${visible.length}${filtered ? ` of ${courses.length}` : ''} course catalogue${visible.length === 1 ? '' : 's'}`}</h2>
          <div className="ct-list-actions">
            <button type="button" className="secondary-button ct-button" disabled={locked} onClick={() => setImporting(true)}><Icon name="upload" size={17}/>Import CSV</button>
            <button type="button" aria-label="Add a new course catalogue" className="primary-button ct-button" disabled={loading || locked} onClick={() => { setSaveError(null); setCreating(true); }}><Icon name="plus" size={17}/>Add</button>
          </div>
        </div>
        {loadError ? <State icon="alert" alert><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></State>
          : loading ? <Skeleton rows={6} label="Loading course catalogues…"/>
          : !visible.length ? <State><p>{courses.length ? 'No course catalogues match your search.' : 'No course catalogues yet.'}</p></State>
          : <div className="admin-directory-table">
            <div className="admin-directory-columns ct-columns" aria-hidden="true"><span>Course</span><span>Course type</span><span>Credit hours</span><span>Semester</span></div>
            <div className="admin-directory-rows">{visible.map(course => { const key = keyOf(course); return <div key={key} className={`ct-row${selectedKey === key ? ' is-selected' : ''}`}>
              <button type="button" className="ct-row-main" aria-pressed={selectedKey === key} aria-label={`Show details for ${course.code} ${course.name}`} onClick={event => { selectedButton.current = event.currentTarget; setSelectedKey(current => current === key ? null : key); }}>
                <span className="ct-row-course"><span className="ct-code">{course.code}</span><span className="ct-row-copy"><b>{course.name}</b><small>{text(course.creditHours)} credit hours · Semester {text(course.recommendedSemester)}</small></span></span>
                <span><span className={`ct-chip is-${typeTone(course.courseType)}`}>{typeText(course.courseType)}</span></span>
                <span className="ct-cell">{text(course.creditHours)} credit hours</span>
                <span className="ct-cell">Semester {text(course.recommendedSemester)}</span>
              </button>
              <div className="ct-row-actions"><button type="button" className="ct-icon-button" aria-label={`Edit ${course.code}`} title="Edit" disabled={locked} onClick={() => edit(course)}><Icon name="edit" size={16}/></button><button type="button" className="ct-icon-button is-danger" aria-label={`Delete ${course.code}`} title="Delete" disabled={locked} onClick={() => askDelete(course)}><Icon name="trash" size={16}/></button></div>
            </div>; })}</div>
          </div>}
      </section>

      <section className="admin-directory-detail" aria-label="Course catalogue details" aria-hidden={!selected}>{selected && <DetailPanel id={selectedKey} tile={selected.code} title={selected.name} closeLabel="Close course catalogue details" onClose={() => { setSelectedKey(null); selectedButton.current?.focus(); }}
        badges={<span className={`ct-chip is-large is-${typeTone(selected.courseType)}`}>{typeText(selected.courseType)}</span>}
        actions={<><button type="button" className="ct-hero-button" disabled={locked} onClick={() => edit(selected)}><Icon name="edit" size={16}/>Edit</button><button type="button" className="ct-hero-button is-ghost" disabled={locked} onClick={() => askDelete(selected)}><Icon name="trash" size={16}/>Delete</button></>}>
        <CourseDetails course={selected}/>
      </DetailPanel>}</section>
    </div>

    {creating && <CreateCourseCatalogueDialog courses={courses} busy={busy} onChange={() => setSaveError(null)} onClose={() => { setCreating(false); setSaveError(null); }} onRequestSave={draft => { setSaveError(null); setConfirmation({ ...draft, kind: 'create' }); }}/>}
    {editing && <CreateCourseCatalogueDialog key={keyOf(editing)} course={editing} courses={courses} busy={busy} onChange={() => setSaveError(null)} onClose={() => { setEditing(null); setSaveError(null); }} onRequestSave={draft => { setSaveError(null); setConfirmation({ ...draft, kind: 'update' }); }}
      extra={semesterByMajor(editing) && <div className="offering-system-field"><span>Recommended semester by major</span><strong>{semesterByMajor(editing)}</strong></div>}/>}
    {importing && <ImportCataloguesDialog api={api} token={token} onClose={closeImport} onImported={() => setReload(value => value + 1)}/>}
    {confirmation && <AccountStatusConfirmation message={confirmation.kind === 'create' ? 'Are you sure you want to add this course catalogue?' : `Are you sure you want to ${confirmation.kind === 'delete' ? 'delete' : 'update'} course catalogue ${confirmation.course.code}?`} dismissLabel="Close course catalogue confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); mutate(target); }}/>}
    {saveError && <ErrorDialog message={saveError.message} onClose={() => setSaveError(null)}/>}
  </section>;
}

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import CourseCatalogueForm, { COURSE_SEASONS, COURSE_TYPES, courseList } from './CourseCatalogueForm.jsx';
import CreateCourseCatalogueDialog from './CreateCourseCatalogueDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ClearButton from './ClearButton.jsx';
import './course-catalogues.css';

const emptyFilters = { q: '', courseType: '', faculty: '', major: '', semester: '', season: '' };
const keyOf = course => String(course.code || course.id || course._id);
const text = value => value == null || value === '' ? 'Not provided' : String(value);
const listText = value => courseList(value).join(', ') || 'None';
const typeText = value => value === 'huma' ? 'HUMA' : value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Not provided';
const dateText = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not provided';
const Chevron = () => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>;
const EditIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z M14 5l5 5"/></svg>;
const DeleteIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>;

function CourseDetails({ course, editing = false }) {
  const byMajor = course.recommendedSemesterByMajor;
  const fields = editing ? [] : [
    ['Faculty', text(course.faculty)], ['Majors', listText(course.majors)], ['Recommended semester', text(course.recommendedSemester)],
    ['Credit hours', text(course.creditHours)], ['Course type', typeText(course.courseType)], ['Offering seasons', listText(course.offeringSeasons)],
    ['Lecture hours', text(course.lectureHours)], ['Tutorial hours', text(course.tutorialHours)], ['Lab hours', text(course.labHours)],
    ['Prerequisites', listText(course.prerequisites)]
  ];
  if (byMajor && typeof byMajor === 'object' && Object.keys(byMajor).length) fields.push(['Recommended semester by major', Object.entries(byMajor).map(([major, semester]) => `${major}: ${semester}`).join(' · ')]);
  if (!editing && course.createdAt) fields.push(['Created', dateText(course.createdAt)]);
  if (!editing && course.updatedAt) fields.push(['Last updated', dateText(course.updatedAt)]);
  return fields.length ? <dl className={`catalogue-details-grid${editing ? ' catalogue-preserved-details' : ''}`}>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null;
}

export default function CourseCataloguePage({ base, token }) {
  const api = String(base || '').replace(/\/$/, '');
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [success, setSuccess] = useState('');
  const pending = useRef(false);
  const mounted = useRef(false);
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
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

  function toggle(key) { setExpanded(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; }); }
  function edit(course) { setSaveError(null); setEditing(course); setExpanded(current => new Set(current).add(keyOf(course))); }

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
        setExpanded(current => { const next = new Set(current); next.delete(keyOf(target.course)); return next; });
      } else {
        if (data.course) setCourses(current => [...current.filter(course => keyOf(course) !== keyOf(data.course)), data.course].sort((a, b) => a.recommendedSemester - b.recommendedSemester || a.code.localeCompare(b.code)));
        if (!data.course || loadError) setReload(value => value + 1);
        if (target.kind === 'update') setEditing(null);
        else { setCreating(false); setFilters(emptyFilters); }
      }
      setSuccess(`Course catalogue ${target.kind === 'delete' ? target.course.code : data.course?.code || target.course?.code || target.payload.code} ${target.kind === 'delete' ? 'deleted' : target.kind === 'update' ? 'updated' : 'added'} successfully.`);
    } catch (error) { if (mounted.current) setSaveError({ kind: target.kind, key: target.course ? keyOf(target.course) : null, message: error.message }); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  function filterSelect(key, label, values) {
    const allLabel = { courseType: 'All course types', faculty: 'All faculties', major: 'All majors', semester: 'All semesters', season: 'All seasons' };
    return <label className="catalogue-field"><span>{label}</span><select name={key} data-native-select value={filters[key]} disabled={busy || Boolean(editing)} onChange={event => setFilters(current => ({ ...current, [key]: event.target.value }))}><option value="">{allLabel[key]}</option>{values.map(value => <option key={value} value={value}>{key === 'courseType' ? typeText(value) : value}</option>)}</select></label>;
  }

  return <section className="course-catalogues-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head catalogue-page-heading"><h1 id={`${id}-title`}>Course Catalogues</h1><button type="button" className="primary-button catalogue-add-button" disabled={loading || busy || Boolean(editing)} onClick={() => { setSaveError(null); setCreating(true); }}><span aria-hidden="true">+</span> Add a new course catalogue</button></div>
    {success && <LoginSuccessToast key={success} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss course catalogue notification"/>}
    <div className="catalogue-toolbar">
      <div className="catalogue-search-row"><label className="catalogue-search"><span className="header-sr-only">Search by course code or name</span><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" name="q" placeholder="Search by course code or name" value={filters.q} disabled={busy || Boolean(editing)} onChange={event => setFilters(current => ({ ...current, q: event.target.value }))}/></label>
        <button type="button" className="catalogue-filter-toggle" aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(current => !current)}>Filters <Chevron/></button>
      </div>
      <div className="catalogue-filters" id={`${id}-filters`} hidden={!filtersOpen}>{filterSelect('courseType', 'Course type', options('courseType', COURSE_TYPES))}{filterSelect('faculty', 'Faculty', options('faculty'))}{filterSelect('major', 'Major', options('majors'))}{filterSelect('semester', 'Semester', Array.from({ length: 10 }, (_, index) => index + 1))}{filterSelect('season', 'Season', COURSE_SEASONS)}<ClearButton className="secondary-button catalogue-clear" disabled={busy || Boolean(editing) || !filtered} onClear={() => setFilters(emptyFilters)}/></div>
    </div>
    <p className="catalogue-count" role="status" aria-live="polite">{loading ? 'Loading course catalogues…' : loadError ? 'Course catalogues unavailable' : `${visible.length}${filtered ? ` of ${courses.length}` : ''} course catalogue${visible.length === 1 ? '' : 's'}`}</p>
    {loadError ? <div className="catalogue-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>
      : loading ? <div className="catalogue-state">Loading course catalogues…</div>
      : !visible.length ? <div className="catalogue-state">{courses.length ? 'No course catalogues match your search.' : 'No course catalogues yet.'}</div>
      : <div className="catalogue-list">{visible.map((course, index) => {
        const key = keyOf(course); const open = expanded.has(key); const isEditing = editing && keyOf(editing) === key; const detailsId = `${id}-course-${index}`;
        return <article className="catalogue-card" key={key} aria-label={`${course.code} ${course.name}`}>
          <header className="catalogue-card-header"><div className="catalogue-card-identity"><span className="catalogue-code">{course.code}</span><h2>{course.name}</h2><div className="catalogue-snippet"><span>{typeText(course.courseType)}</span><span>{text(course.creditHours)} credit hours</span><span>Semester {text(course.recommendedSemester)}</span></div></div>
            <div className="catalogue-card-actions"><button type="button" className="catalogue-edit" aria-label={`Edit ${course.code}`} disabled={busy || Boolean(editing)} onClick={() => edit(course)}><EditIcon/>Edit</button><button type="button" className="catalogue-delete" aria-label={`Delete ${course.code}`} disabled={busy || Boolean(editing)} onClick={() => { setSaveError(null); setConfirmation({ kind: 'delete', course }); }}><DeleteIcon/>Delete</button><button type="button" className="catalogue-toggle" aria-label={`${open ? 'Hide' : 'Show'} details for ${course.code}`} aria-expanded={open} aria-controls={detailsId} disabled={busy} onClick={() => toggle(key)}><Chevron/></button></div>
          </header>
          {saveError?.kind === 'delete' && saveError.key === key && <div className="notice error-notice catalogue-delete-error" role="alert">{saveError.message}</div>}
          <div className="catalogue-card-details" id={detailsId} hidden={!open}>{isEditing ? <><CourseCatalogueForm course={editing} courses={courses} busy={busy} error={saveError?.kind === 'update' ? saveError.message : ''} onChange={() => setSaveError(null)} onCancel={() => { setEditing(null); setSaveError(null); }} onRequestSave={draft => { setSaveError(null); setConfirmation({ ...draft, kind: 'update' }); }}/><CourseDetails course={course} editing/></> : <CourseDetails course={course}/>}</div>
        </article>;
      })}</div>}
    {creating && <CreateCourseCatalogueDialog courses={courses} busy={busy} error={saveError?.kind === 'create' ? saveError.message : ''} onChange={() => setSaveError(null)} onClose={() => { setCreating(false); setSaveError(null); }} onRequestSave={draft => { setSaveError(null); setConfirmation({ ...draft, kind: 'create' }); }}/>}
    {confirmation && <AccountStatusConfirmation message={confirmation.kind === 'create' ? 'Are you sure you want to add this course catalogue?' : `Are you sure you want to ${confirmation.kind === 'delete' ? 'delete' : 'update'} course catalogue ${confirmation.course.code}?`} dismissLabel="Close course catalogue confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); mutate(target); }}/>}
  </section>;
}

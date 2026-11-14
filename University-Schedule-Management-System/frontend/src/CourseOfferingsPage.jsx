import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ClearButton from './ClearButton.jsx';
import OfferingDialog from './OfferingDialog.jsx';
import OfferingForm from './OfferingForm.jsx';
import OfferingSlotForm from './OfferingSlotForm.jsx';
import { OFFERING_HOURS, OFFERING_TERMS, capitalise, displayOfferingValue as show, normalYear, offeringCode, offeringLabel, offeringName, sortedMeetings } from './offeringUi.js';
import './course-catalogues.css';
import './course-offerings.css';

const emptyFilters = { search: '', year: '', term: '', status: '' };
const Chevron = () => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>;
const requestError = (data, fallback) => data.message || data.error || fallback;

function OfferingFacts({ offering }) {
  const dateText = value => new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const sources = { curriculum_hours: 'Curriculum', request: 'Offering setting', course: 'Course catalogue' };
  const facts = [['Academic year', offering.academicYear], ['Term', offering.term], ['Publication status', offering.status === 'published' ? 'Published' : 'Draft'],
    ['Assigned instructors', (offering.instructors || []).map(instructor => typeof instructor === 'object' ? instructor.name : instructor).join(', ') || 'None assigned'],
    ['Eligible groups', (offering.eligibleGroups || []).map(group => `${group.major} · Semester ${group.semester}`).join(', ') || 'None'],
    ['Assigned students', show(offering.assignedStudentCount)], ['Total capacity', show(offering.totalCapacity)], ['Remaining capacity', show(offering.remainingCapacity)],
    ...OFFERING_HOURS.map(([key, label]) => { const meetings = offering.sessionsPerWeek?.[key.replace('Hours', '')]; return [label, `${show(offering[key])}${offering[key] != null && meetings != null ? ` · ${meetings} meeting${meetings === 1 ? '' : 's'}/week` : ''}`]; })];
  if (offering.hoursSource) facts.push(['Teaching hours source', Object.entries(offering.hoursSource).map(([type, source]) => `${capitalise(type)}: ${sources[source] || 'Not provided'}`).join(' · ')]);
  for (const [key, label] of [['publishedAt', 'Published at'], ['createdAt', 'Created'], ['updatedAt', 'Last updated']]) if (offering[key]) facts.push([label, dateText(offering[key])]);
  return <dl className="catalogue-details-grid offering-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function MeetingFacts({ slot }) {
  const facts = [['Type', capitalise(slot.type)], ['Group number', slot.groupNumber], ['Parent lecture group', slot.parentGroup ?? 'Not applicable'], ['Day', slot.day], ['Start time', slot.startTime], ['End time', slot.endTime], ['Room', slot.room], ['Maximum capacity', slot.maxCapacity], ['Assigned students', slot.assignedCount], ['Remaining capacity', slot.remainingCapacity]];
  return <dl className="offering-meeting-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{show(value)}</dd></div>)}</dl>;
}

export default function CourseOfferingsPage({ base, token }) {
  const api = String(base || '').replace(/\/$/, '');
  const [offerings, setOfferings] = useState([]);
  const [references, setReferences] = useState({ courses: [], terms: [], instructors: [], instructorError: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [detailsLoading, setDetailsLoading] = useState({});
  const [editor, setEditor] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState('');
  const [warnings, setWarnings] = useState(null);
  const pending = useRef(false);
  const preparingAction = useRef(false);
  const mounted = useRef(false);
  const version = useRef(0);
  const requests = useRef(new Map());
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requests.current.forEach(controller => controller.abort()); }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError('');
    (async () => {
      const results = await Promise.allSettled(['/api/offerings', '/api/courses', '/api/terms', '/api/instructors'].map(async path => {
        const response = await fetch(`${api}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(requestError(data, 'Could not load this information.'));
        return data;
      }));
      if (controller.signal.aborted) return;
      if (results[0].status === 'fulfilled' && Array.isArray(results[0].value.offerings)) setOfferings(results[0].value.offerings);
      else setLoadError(results[0].reason?.message || 'Could not load course offerings.');
      setReferences({ courses: results[1].value?.courses || [], terms: results[2].value?.terms || [], instructors: results[3].value?.instructors || [], instructorError: results[3].status === 'rejected' ? 'Could not load instructors.' : '' });
      setLoading(false);
    })();
    return () => controller.abort();
  }, [api, token, reload]);

  const visible = useMemo(() => offerings.filter(offering => (!filters.search || `${offeringCode(offering)} ${offeringName(offering)}`.toLowerCase().includes(filters.search.trim().toLowerCase())) && (!filters.year || normalYear(offering.academicYear) === normalYear(filters.year)) && (!filters.term || offering.term === filters.term) && (!filters.status || offering.status === filters.status)), [offerings, filters]);
  const years = [...new Set([...offerings, ...references.terms].map(item => normalYear(item.academicYear)).filter(Boolean))].sort().reverse();
  const filtered = Object.values(filters).some(Boolean);
  const locked = busy || preparing || Boolean(editor);
  function replace(offering) { setOfferings(current => { const found = current.some(item => item.id === offering.id); return found ? current.map(item => item.id === offering.id ? offering : item) : [offering, ...current]; }); }

  async function refresh(offering) {
    requests.current.get(offering.id)?.abort();
    const controller = new AbortController(); requests.current.set(offering.id, controller);
    const startVersion = version.current;
    setDetailsLoading(current => ({ ...current, [offering.id]: true }));
    try {
      const response = await fetch(`${api}/api/offerings/${encodeURIComponent(offering.id)}`, { headers, signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !data.offering) throw new Error(requestError(data, 'Could not refresh offering details.'));
      if (controller.signal.aborted || !mounted.current || startVersion !== version.current) return null;
      replace(data.offering); return data.offering;
    } catch (failure) { if (!controller.signal.aborted && mounted.current && startVersion === version.current) setError({ id: offering.id, message: failure.message }); return null; }
    finally { if (mounted.current && requests.current.get(offering.id) === controller) { requests.current.delete(offering.id); setDetailsLoading(current => ({ ...current, [offering.id]: false })); } }
  }

  function toggle(offering) {
    const opening = !expanded.has(offering.id);
    setExpanded(current => { const next = new Set(current); if (next.has(offering.id)) next.delete(offering.id); else next.add(offering.id); return next; });
    if (opening && !editor) refresh(offering);
  }
  async function startEdit(offering) {
    if (preparingAction.current) return;
    preparingAction.current = true; setPreparing(true);
    setError(null); setExpanded(current => new Set(current).add(offering.id));
    const fresh = await refresh(offering);
    if (fresh) setEditor({ kind: 'offering', offering: fresh });
    preparingAction.current = false; if (mounted.current) setPreparing(false);
  }
  async function startDuplicate(offering) {
    if (preparingAction.current) return;
    preparingAction.current = true; setPreparing(true);
    setError(null);
    const fresh = await refresh(offering);
    if (fresh) setDialog({ kind: 'duplicate', source: fresh });
    preparingAction.current = false; if (mounted.current) setPreparing(false);
  }
  function request(target) { setError(null); setConfirmation(target); }

  async function mutate(target) {
    if (pending.current) return;
    pending.current = true; version.current += 1; setBusy(true); setError(null); setSuccess(''); setWarnings(null);
    let path = '/api/offerings'; let method = 'POST';
    if (target.offering) path += `/${encodeURIComponent(target.offering.id)}`;
    if (target.kind === 'update') method = 'PATCH';
    if (target.kind === 'delete') method = 'DELETE';
    if (['publish', 'unpublish'].includes(target.kind)) { path += `/${target.kind}`; method = 'PATCH'; }
    if (['addSlot', 'updateSlot', 'deleteSlot'].includes(target.kind)) {
      path += '/slots'; if (target.slot) path += `/${encodeURIComponent(target.slot.id)}`;
      method = target.kind === 'addSlot' ? 'POST' : target.kind === 'updateSlot' ? 'PATCH' : 'DELETE';
    }
    try {
      const response = await fetch(`${api}${path}`, { method, headers: { ...headers, ...(target.payload ? { 'Content-Type': 'application/json' } : {}) }, ...(target.payload ? { body: JSON.stringify(target.payload) } : {}) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(requestError(data, 'Could not complete this action.'));
      if (!mounted.current) return;
      version.current += 1;
      if (target.kind === 'delete') {
        setOfferings(current => current.filter(item => item.id !== target.offering.id));
        setExpanded(current => { const next = new Set(current); next.delete(target.offering.id); return next; });
      } else if (data.offering) { replace(data.offering); refresh(data.offering); }
      else setReload(current => current + 1);
      if (['create', 'duplicate'].includes(target.kind)) { setDialog(null); setFilters(emptyFilters); }
      setEditor(null);
      const messages = { create: 'Course offering added successfully.', duplicate: 'Course offering duplicated successfully as a draft.', update: 'Course offering updated successfully.', delete: 'Course offering deleted successfully.', addSlot: 'Meeting added successfully.', updateSlot: 'Meeting updated successfully.', deleteSlot: 'Meeting deleted successfully.', publish: 'Course offering published successfully.', unpublish: 'Course offering unpublished successfully.' };
      setSuccess(messages[target.kind]);
      if (data.warnings?.length) setWarnings({ id: target.offering?.id || data.offering?.id, messages: data.warnings });
    } catch (failure) { if (mounted.current) setError({ id: target.offering?.id || null, message: failure.message }); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  function confirmationText(target) {
    if (target.kind === 'create') return 'Are you sure you want to add this course offering?';
    if (target.kind === 'duplicate') return `Are you sure you want to duplicate ${offeringCode(dialog.source)} into ${target.payload.term} ${target.payload.academicYear}?`;
    const label = offeringLabel(target.offering);
    if (target.kind === 'addSlot') return `Are you sure you want to add this meeting to ${label}?`;
    if (target.kind === 'updateSlot') return `Are you sure you want to update this meeting in ${label}?`;
    if (target.kind === 'deleteSlot') return `Are you sure you want to delete ${capitalise(target.slot.type)} group ${target.slot.groupNumber}'s ${target.slot.day} meeting from ${label}?`;
    return `Are you sure you want to ${target.kind} ${label}?`;
  }
  const closeEditor = () => { setEditor(null); setError(null); };
  const formReferences = { courses: references.courses, terms: references.terms, instructors: references.instructors, instructorError: references.instructorError };

  return <section className="course-catalogues-page course-offerings-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head catalogue-page-heading"><h1 id={`${id}-title`}>Course Offerings</h1><button type="button" className="primary-button catalogue-add-button" disabled={loading || locked} onClick={() => { setError(null); setDialog({ kind: 'create' }); }}><span aria-hidden="true">+</span> Add a new course offering</button></div>
    {success && <LoginSuccessToast key={success} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss offering notification"/>}
    <div className="catalogue-toolbar"><div className="catalogue-search-row"><label className="catalogue-search"><span className="header-sr-only">Search offerings by course code or name</span><input name="offeringSearch" type="search" value={filters.search} disabled={locked} placeholder="Search by course code or name" onChange={event => setFilters(current => ({ ...current, search: event.target.value }))}/></label><button className="catalogue-filter-toggle" type="button" aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(current => !current)}>Filters <Chevron/></button></div>
      <div className="catalogue-filters offering-filters" id={`${id}-filters`} hidden={!filtersOpen}><label className="catalogue-field"><span>Academic year</span><select data-native-select name="filterYear" disabled={locked} value={filters.year} onChange={event => setFilters(current => ({ ...current, year: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year}>{year}</option>)}</select></label><label className="catalogue-field"><span>Term</span><select data-native-select name="filterTerm" disabled={locked} value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{OFFERING_TERMS.map(term => <option key={term}>{term}</option>)}</select></label><label className="catalogue-field"><span>Publication status</span><select data-native-select name="filterStatus" disabled={locked} value={filters.status} onChange={event => setFilters(current => ({ ...current, status: event.target.value }))}><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option></select></label><ClearButton className="secondary-button catalogue-clear" disabled={locked || !filtered} onClear={() => setFilters(emptyFilters)}/></div>
    </div>
    <p className="catalogue-count" role="status" aria-live="polite">{loading ? 'Loading course offerings…' : loadError ? 'Course offerings unavailable' : `${visible.length}${filtered ? ` of ${offerings.length}` : ''} course offering${visible.length === 1 ? '' : 's'}`}</p>
    {loadError ? <div className="catalogue-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(current => current + 1)}>Try again</button></div> : loading ? <div className="catalogue-state">Loading course offerings…</div> : !visible.length ? <div className="catalogue-state">{offerings.length ? 'No course offerings match your filters.' : 'No course offerings yet.'}</div> : <div className="catalogue-list">{visible.map((offering, index) => {
      const open = expanded.has(offering.id); const editing = editor?.offering.id === offering.id; const metaEditing = editing && editor.kind === 'offering'; const detailsId = `${id}-details-${index}`;
      return <article className="catalogue-card offering-card" key={offering.id} aria-label={offeringLabel(offering)}>
        <header className="catalogue-card-header"><div className="catalogue-card-identity"><div className="offering-identity-badges"><span className="catalogue-code">{offeringCode(offering)}</span><span className={`offering-status ${offering.status}`}>{offering.status === 'published' ? 'Published' : 'Draft'}</span></div><h2>{offeringName(offering)}</h2><div className="catalogue-snippet"><span>{offering.term} {offering.academicYear}</span><span>{offering.slots?.length || 0} meeting{offering.slots?.length === 1 ? '' : 's'}</span><span>{(offering.instructors || []).map(instructor => typeof instructor === 'object' ? instructor.name : instructor).join(', ') || 'No instructors assigned'}</span></div></div>
          <div className="catalogue-card-actions offering-card-actions"><button type="button" className="catalogue-edit" aria-label={`Edit ${offeringLabel(offering)}`} disabled={locked || detailsLoading[offering.id]} onClick={() => startEdit(offering)}>Edit</button><button type="button" className="catalogue-delete" aria-label={`Delete ${offeringLabel(offering)}`} disabled={locked || detailsLoading[offering.id]} onClick={() => request({ kind: 'delete', offering })}>Delete</button><button type="button" className="catalogue-edit offering-duplicate" aria-label={`Duplicate ${offeringLabel(offering)}`} disabled={locked || detailsLoading[offering.id]} onClick={() => startDuplicate(offering)}>Duplicate</button><button type="button" className="catalogue-toggle" aria-label={`${open ? 'Hide' : 'Show'} details for ${offeringLabel(offering)}`} aria-expanded={open} aria-controls={detailsId} disabled={busy} onClick={() => toggle(offering)}><Chevron/></button></div>
        </header>
        {error?.id === offering.id && !editing && <div className="notice error-notice offering-card-error" role="alert">{error.message}</div>}
        <div className="catalogue-card-details" hidden={!open} id={detailsId}>
          {detailsLoading[offering.id] && <p className="offering-detail-loading" role="status">Refreshing offering details…</p>}
          {metaEditing ? <OfferingForm key={`metadata-${offering.id}`} offering={editor.offering} {...formReferences} busy={busy} error={error?.id === offering.id ? error.message : ''} onChange={() => setError(null)} onCancel={closeEditor} onRequestSave={payload => request({ kind: 'update', offering, payload })}/> : <OfferingFacts offering={offering}/>}
          <div className="offering-publication-row"><span>{offering.status === 'published' ? 'Published for this academic term.' : 'Only a published offering can be scheduled in its academic term.'}</span><button type="button" className="offering-secondary-action" disabled={locked || detailsLoading[offering.id] || (offering.status !== 'published' && offering.publishReadiness?.ready === false)} onClick={() => request({ kind: offering.status === 'published' ? 'unpublish' : 'publish', offering })}>{offering.status === 'published' ? 'Unpublish' : 'Publish'}</button></div>
          {offering.status !== 'published' && offering.publishReadiness?.problems?.length > 0 && <div className="offering-readiness"><strong>Before publishing</strong><ul>{offering.publishReadiness.problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul></div>}
          {warnings?.id === offering.id && <div className="offering-readiness" role="status"><ul>{warnings.messages.map((warning, i) => <li key={i}>{warning}</li>)}</ul></div>}
          <section className="offering-meetings-section"><div className="offering-section-heading"><h3>Lecture, tutorial and lab meetings</h3><button type="button" className="offering-secondary-action" disabled={locked || detailsLoading[offering.id]} onClick={() => { setError(null); setEditor({ kind: 'addSlot', offering }); }}>+ Add meeting</button></div>
            {editing && editor.kind === 'addSlot' && <div className="offering-meeting-card"><h4>New meeting</h4><OfferingSlotForm busy={busy} error={error?.id === offering.id ? error.message : ''} onChange={() => setError(null)} onCancel={closeEditor} onRequestSave={payload => request({ kind: 'addSlot', offering, payload })}/></div>}
            <div className="offering-meeting-list">{sortedMeetings(offering.slots).map(slot => <article className="offering-meeting-card" key={slot.id} aria-label={`${capitalise(slot.type)} group ${slot.groupNumber} ${slot.day}`}><header><div><h4>{capitalise(slot.type)} · Group {slot.groupNumber}</h4><span>{slot.day} · {slot.startTime}–{slot.endTime}</span></div><div className="offering-meeting-actions"><button type="button" className="catalogue-edit" disabled={locked || detailsLoading[offering.id]} onClick={() => { setError(null); setEditor({ kind: 'updateSlot', offering, slot }); }}>Edit meeting</button><button type="button" className="catalogue-delete" disabled={locked || detailsLoading[offering.id] || Number(slot.assignedCount) > 0} title={Number(slot.assignedCount) > 0 ? 'Move assigned students before deleting this meeting' : undefined} onClick={() => request({ kind: 'deleteSlot', offering, slot })}>Delete meeting</button></div></header>{editing && editor.kind === 'updateSlot' && editor.slot.id === slot.id ? <OfferingSlotForm key={`${slot.id}-${offering.updatedAt || ''}`} slot={editor.slot} busy={busy} error={error?.id === offering.id ? error.message : ''} onChange={() => setError(null)} onCancel={closeEditor} onRequestSave={payload => request({ kind: 'updateSlot', offering, slot, payload })}/> : <MeetingFacts slot={slot}/>}</article>)}</div>
            {!offering.slots?.length && <p className="offering-detail-loading">No meetings have been added.</p>}
          </section>
        </div>
      </article>;
    })}</div>}
    {dialog && <OfferingDialog title={dialog.kind === 'duplicate' ? 'Duplicate course offering' : 'Add a new course offering'} busy={busy} onClose={() => { setDialog(null); setError(null); }}><OfferingForm duplicate={dialog.source} {...formReferences} busy={busy} error={!error?.id ? error?.message : ''} onChange={() => setError(null)} onCancel={() => { setDialog(null); setError(null); }} onRequestSave={payload => request({ kind: dialog.kind, payload })}/></OfferingDialog>}
    {confirmation && <AccountStatusConfirmation message={confirmationText(confirmation)} dismissLabel="Close offering confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); mutate(target); }}/>}
  </section>;
}

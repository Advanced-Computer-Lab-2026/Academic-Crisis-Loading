import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ClearButton from './ClearButton.jsx';
import OfferingDialog from './OfferingDialog.jsx';
import OfferingForm from './OfferingForm.jsx';
import OfferingErrorToast from './OfferingErrorToast.jsx';
import { OFFERING_HOURS, OFFERING_TERMS, capitalise, displayOfferingValue as show, normalYear, offeringCode, offeringLabel, offeringName, sortedMeetings, termOrder } from './offeringUi.js';
import './course-catalogues.css';
import './course-offerings.css';

const emptyFilters = { search: '', year: '', term: '', status: '' };
const termActionTabs = [
  { id: 'publication', label: 'Publish or unpublish a term' },
  { id: 'duplication', label: 'Duplicate a season' }
];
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
  const facts = [['Type', capitalise(slot.type)], ['Group number', slot.groupNumber], ['Lecture group', slot.parentGroup ?? 'Not applicable'], ['Day', slot.day], ['Start time', slot.startTime], ['End time', slot.endTime], ['Room', slot.room], ['Maximum capacity', slot.maxCapacity], ['Assigned students', slot.assignedCount], ['Remaining capacity', slot.remainingCapacity]];
  return <dl className="offering-meeting-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{show(value)}</dd></div>)}</dl>;
}

export default function CourseOfferingsPage({ base, token }) {
  const api = String(base || '').replace(/\/$/, '');
  const [offerings, setOfferings] = useState([]);
  const [references, setReferences] = useState({ courses: [], terms: [], instructors: [], instructorError: '', termError: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [termActionTab, setTermActionTab] = useState('publication');
  const [offeringDialog, setOfferingDialog] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState({});
  const [dialog, setDialog] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState('');
  const [warnings, setWarnings] = useState(null);
  const [publicationTermId, setPublicationTermId] = useState('');
  const [duplicateSourceTermId, setDuplicateSourceTermId] = useState('');
  const [duplicateTargetTermId, setDuplicateTargetTermId] = useState('');
  const [bulkError, setBulkError] = useState(null);
  const [bulkResult, setBulkResult] = useState(null);
  const pending = useRef(false);
  const preparingAction = useRef(false);
  const mounted = useRef(false);
  const version = useRef(0);
  const requests = useRef(new Map());
  const termActionTabRefs = useRef([]);
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requests.current.forEach(controller => controller.abort()); }; }, []);
  useEffect(() => {
    if (!bulkResult) return;
    const timer = window.setTimeout(() => setBulkResult(null), 5000);
    return () => window.clearTimeout(timer);
  }, [bulkResult]);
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
      setReferences({ courses: results[1].value?.courses || [], terms: results[2].value?.terms || [], instructors: results[3].value?.instructors || [], instructorError: results[3].status === 'rejected' ? 'Could not load instructors.' : '', termError: results[2].status === 'rejected' ? 'Could not load academic terms.' : '' });
      setLoading(false);
    })();
    return () => controller.abort();
  }, [api, token, reload]);

  const visible = useMemo(() => offerings.filter(offering => (!filters.search || `${offeringCode(offering)} ${offeringName(offering)}`.toLowerCase().includes(filters.search.trim().toLowerCase())) && (!filters.year || normalYear(offering.academicYear) === normalYear(filters.year)) && (!filters.term || offering.term === filters.term) && (!filters.status || offering.status === filters.status)), [offerings, filters]);
  const years = [...new Set([...offerings, ...references.terms].map(item => normalYear(item.academicYear)).filter(Boolean))].sort().reverse();
  const filtered = Object.values(filters).some(Boolean);
  const locked = busy || preparing || Boolean(offeringDialog);
  const sourceTerms = references.terms.filter(term => ['Winter', 'Spring', 'Summer'].includes(term.season));
  const publicationTerm = references.terms.find(term => term.id === publicationTermId);
  const termOfferings = publicationTerm ? offerings.filter(offering => normalYear(offering.academicYear) === normalYear(publicationTerm.academicYear) && offering.term === publicationTerm.season) : [];
  const duplicateSourceTerm = sourceTerms.find(term => term.id === duplicateSourceTermId);
  const duplicateSourceOfferings = duplicateSourceTerm ? offerings.filter(offering => normalYear(offering.academicYear) === normalYear(duplicateSourceTerm.academicYear) && offering.term === duplicateSourceTerm.season) : [];
  const duplicateTargetTerms = duplicateSourceTerm
    ? references.terms.filter(term => termOrder(term.academicYear, term.season) > termOrder(duplicateSourceTerm.academicYear, duplicateSourceTerm.season))
    : [];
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

  async function toggle(offering) {
    if (offeringDialog?.offering.id === offering.id && offeringDialog.mode === 'view') { setOfferingDialog(null); return; }
    if (offeringDialog || preparingAction.current) return;
    setError(null);
    const fresh = await refresh(offering);
    if (fresh && mounted.current) setOfferingDialog({ offering: fresh, mode: 'view' });
  }
  async function startEdit(offering) {
    if (preparingAction.current) return;
    preparingAction.current = true; setPreparing(true);
    setError(null);
    const fresh = await refresh(offering);
    if (fresh) setOfferingDialog({ offering: fresh, mode: 'edit' });
    preparingAction.current = false; if (mounted.current) setPreparing(false);
  }
  function request(target) { setError(null); setBulkError(null); setBulkResult(null); setConfirmation(target); }
  function selectTermActionTab(tab) {
    setTermActionTab(tab); setBulkError(null); setBulkResult(null);
  }
  function navigateTermActionTabs(event, index) {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % termActionTabs.length;
    else if (event.key === 'ArrowLeft') next = (index + termActionTabs.length - 1) % termActionTabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = termActionTabs.length - 1;
    else return;
    event.preventDefault();
    if (busy || preparing) return;
    selectTermActionTab(termActionTabs[next].id);
    termActionTabRefs.current[next]?.focus();
  }

  async function mutate(target) {
    if (pending.current) return;
    pending.current = true; version.current += 1; setBusy(true); setError(null); setBulkError(null); setBulkResult(null); setSuccess(''); setWarnings(null);
    let path = '/api/offerings'; let method = 'POST';
    if (target.offering) path += `/${encodeURIComponent(target.offering.id)}`;
    if (target.kind === 'update') method = 'PATCH';
    if (target.kind === 'delete') method = 'DELETE';
    if (target.kind === 'publishTerm' || target.kind === 'unpublishTerm') {
      path = `/api/offerings/term/${encodeURIComponent(target.term.id)}/${target.kind === 'publishTerm' ? 'publish' : 'unpublish'}`;
      method = 'PATCH';
    }
    if (target.kind === 'duplicateTerm') path = '/api/offerings/duplicate';
    try {
      const response = await fetch(`${api}${path}`, { method, headers: { ...headers, ...(target.payload ? { 'Content-Type': 'application/json' } : {}) }, ...(target.payload ? { body: JSON.stringify(target.payload) } : {}) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(requestError(data, 'Could not complete this action.')), { responseData: data });
      if (!mounted.current) return;
      version.current += 1;
      if (target.kind === 'delete') {
        setOfferings(current => current.filter(item => item.id !== target.offering.id));
        setOfferingDialog(current => current?.offering.id === target.offering.id ? null : current);
      } else if (target.kind === 'publishTerm' || target.kind === 'unpublishTerm') {
        setOfferings(data.offerings || []);
        setOfferingDialog(null);
        setBulkResult({ kind: target.kind, data });
        const count = data.publishedCount ?? data.unpublishedCount ?? 0;
        setSuccess(`${count} offering${count === 1 ? '' : 's'} ${target.kind === 'publishTerm' ? 'published' : 'unpublished'} for ${target.term.season} ${target.term.academicYear}.`);
      } else if (target.kind === 'duplicateTerm') {
        setReload(current => current + 1);
        setFilters(emptyFilters);
        setPublicationTermId(target.targetTerm.id);
        setBulkResult({ kind: target.kind, data });
        setSuccess(`${data.summary?.copied || 0} offering${data.summary?.copied === 1 ? '' : 's'} copied as drafts to ${data.target?.season} ${data.target?.academicYear}.`);
      } else if (data.offering) {
        replace(data.offering);
        setOfferingDialog(current => current?.offering.id === data.offering.id
          ? { offering: data.offering, mode: target.kind === 'update' ? 'view' : current.mode }
          : current);
        refresh(data.offering);
      }
      else setReload(current => current + 1);
      if (target.kind === 'create') { setDialog(null); setFilters(emptyFilters); setSuccess('Course offering added successfully.'); }
      if (target.kind === 'update') setSuccess('Course offering updated successfully.');
      if (target.kind === 'delete') setSuccess('Course offering deleted successfully.');
      if (data.warnings?.length) setWarnings({ id: target.offering?.id || data.offering?.id, messages: data.warnings });
    } catch (failure) {
      if (!mounted.current) return;
      if (['publishTerm', 'unpublishTerm', 'duplicateTerm'].includes(target.kind)) {
        setBulkError({ message: failure.message, errors: failure.responseData?.errors || [] });
      } else setError({ id: target.offering?.id || null, message: failure.message });
    }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }

  function confirmationText(target) {
    if (target.kind === 'create') return 'Are you sure you want to add this course offering?';
    if (target.kind === 'update') return `Are you sure you want to update ${offeringLabel(target.offering)}?`;
    if (target.kind === 'publishTerm') return `Are you sure you want to publish all draft course offerings for ${target.term.season} ${target.term.academicYear}?`;
    if (target.kind === 'unpublishTerm') return `Are you sure you want to unpublish all course offerings for ${target.term.season} ${target.term.academicYear}?`;
    if (target.kind === 'duplicateTerm') return `Are you sure you want to duplicate all course offerings from ${target.source.season} ${target.source.academicYear} to ${target.targetTerm.season} ${target.targetTerm.academicYear}?`;
    return `Are you sure you want to delete ${offeringLabel(target.offering)}?`;
  }
  const closeOfferingDialog = () => { setOfferingDialog(null); setError(null); };
  const formReferences = { courses: references.courses, terms: references.terms, instructors: references.instructors, instructorError: references.instructorError };
  const confirmationDialog = confirmation && <AccountStatusConfirmation className="offering-confirmation-dialog" message={confirmationText(confirmation)} dismissLabel="Close offering confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); mutate(target); }}/>;
  const successToast = success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss offering notification"/>;

  return <section className="course-catalogues-page course-offerings-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head catalogue-page-heading"><h1 id={`${id}-title`}>Course Offerings</h1><button type="button" className="primary-button catalogue-add-button" disabled={loading || locked} onClick={() => { setError(null); setDialog({ kind: 'create' }); }}><span aria-hidden="true">+</span> Add a new course offering</button></div>
    {!dialog && !offeringDialog && successToast}
    <section className="offering-term-actions" aria-label="Term-wide actions">
      <div className="offering-term-tabs" role="tablist" aria-label="Term-wide actions">
        {termActionTabs.map((tab, index) => <button key={tab.id} ref={element => { termActionTabRefs.current[index] = element; }} type="button" role="tab"
          id={`${id}-${tab.id}-tab`} aria-selected={termActionTab === tab.id} aria-controls={`${id}-${tab.id}-panel`} tabIndex={termActionTab === tab.id ? 0 : -1}
          disabled={busy || preparing} onClick={() => selectTermActionTab(tab.id)} onKeyDown={event => navigateTermActionTabs(event, index)}>{tab.label}</button>)}
      </div>
      {references.termError && <div className="notice error-notice offering-term-notice" role="alert">{references.termError} Reload the page to try again.</div>}
      {!references.termError && !references.terms.length && !loading && <p className="offering-term-empty">No academic terms available.</p>}
      <div className="offering-term-panels">
        <article className="offering-term-action-card" role="tabpanel" id={`${id}-publication-panel`} aria-labelledby={`${id}-publication-tab`} hidden={termActionTab !== 'publication'} tabIndex={0}>
          <div className="offering-term-card-heading"><h3>Publish or unpublish a term</h3></div>
          <label className="catalogue-field"><span>Academic term</span><select data-native-select required disabled={loading || Boolean(references.termError) || locked} value={publicationTermId} onChange={event => { setPublicationTermId(event.target.value); setBulkError(null); setBulkResult(null); }}><option value="">Choose a term</option>{references.terms.map(term => <option key={term.id} value={term.id}>{term.season} {term.academicYear}</option>)}</select></label>
          {publicationTerm && <p className="offering-term-count" role="status">{loadError ? 'Offering counts unavailable; the server will validate this action.' : `${termOfferings.length} offering${termOfferings.length === 1 ? '' : 's'} · ${termOfferings.filter(offering => offering.status === 'published').length} published · ${termOfferings.filter(offering => offering.status !== 'published').length} draft`}</p>}
          <div className="offering-term-buttons">
            <button type="button" className="primary-button" disabled={!publicationTerm || (!loadError && !termOfferings.some(offering => offering.status !== 'published')) || loading || locked} onClick={() => request({ kind: 'publishTerm', term: publicationTerm })}>Publish all drafts</button>
            <button type="button" className="offering-secondary-action" disabled={!publicationTerm || (!loadError && !termOfferings.some(offering => offering.status === 'published')) || loading || locked} onClick={() => request({ kind: 'unpublishTerm', term: publicationTerm })}>Unpublish all</button>
          </div>

        </article>
        <article className="offering-term-action-card" role="tabpanel" id={`${id}-duplication-panel`} aria-labelledby={`${id}-duplication-tab`} hidden={termActionTab !== 'duplication'} tabIndex={0}>
          <div className="offering-term-card-heading"><h3>Duplicate a season</h3></div>
          <form className="offering-term-duplicate-form" onSubmit={event => {
            event.preventDefault();
            const source = sourceTerms.find(term => term.id === duplicateSourceTermId);
            const targetTerm = duplicateTargetTerms.find(term => term.id === duplicateTargetTermId);
            if (!source || !targetTerm) return;
            request({ kind: 'duplicateTerm', source, targetTerm, payload: { sourceAcademicYear: source.academicYear, sourceSeason: source.season, targetTermId: targetTerm.id } });
          }}>
            <label className="catalogue-field"><span>Source term</span><select data-native-select required disabled={loading || Boolean(references.termError) || locked} value={duplicateSourceTermId} onChange={event => { setDuplicateSourceTermId(event.target.value); setDuplicateTargetTermId(''); setBulkError(null); setBulkResult(null); }}><option value="">Choose a source season</option>{sourceTerms.map(term => <option key={term.id} value={term.id}>{term.season} {term.academicYear}</option>)}</select></label>
            <label className="catalogue-field"><span>Existing target term</span><select data-native-select required disabled={!duplicateSourceTerm || !duplicateTargetTerms.length || locked} value={duplicateTargetTermId} onChange={event => { setDuplicateTargetTermId(event.target.value); setBulkError(null); setBulkResult(null); }}><option value="">Choose a later term</option>{duplicateTargetTerms.map(term => <option key={term.id} value={term.id}>{term.season} {term.academicYear}</option>)}</select></label>
            {duplicateSourceTerm && !loadError && <p className="offering-term-help">{duplicateSourceOfferings.length} offering{duplicateSourceOfferings.length === 1 ? '' : 's'} will be considered for copying.</p>}
            {duplicateSourceTerm && !duplicateTargetTerms.length && <p className="offering-term-help">No later academic terms available.</p>}
            <button type="submit" className="primary-button" disabled={!duplicateSourceTerm || !duplicateTargetTermId || loading || locked}>Duplicate all offerings</button>
          </form>

        </article>
      </div>
      {bulkError && <OfferingErrorToast message={bulkError.message} onDismiss={() => setBulkError(null)}>{bulkError.errors.length > 0 && <ul>{bulkError.errors.map((item, index) => <li key={`${item.offeringId || item.courseCode || index}`}><strong>{item.courseCode || 'Offering'}:</strong> {(item.problems || []).join(' · ')}</li>)}</ul>}</OfferingErrorToast>}
      {bulkResult?.kind === 'publishTerm' && <div className="notice success-notice offering-bulk-result" role="status">{bulkResult.data.publishedCount} offering{bulkResult.data.publishedCount === 1 ? '' : 's'} published; {bulkResult.data.alreadyPublishedCount || 0} already published.</div>}
      {bulkResult?.kind === 'unpublishTerm' && <div className="notice success-notice offering-bulk-result" role="status">{bulkResult.data.unpublishedCount} offering{bulkResult.data.unpublishedCount === 1 ? '' : 's'} unpublished.</div>}
      {bulkResult?.kind === 'duplicateTerm' && <div className="offering-bulk-result offering-duplicate-result">
        <div className={`notice ${bulkResult.data.summary.copied ? 'success-notice' : 'error-notice'}`} role="status">
          <div><strong>{bulkResult.data.summary.copied} draft offering{bulkResult.data.summary.copied === 1 ? '' : 's'} created for {bulkResult.data.target.season} {bulkResult.data.target.academicYear}.</strong><p>{bulkResult.data.summary.skipped} skipped · {bulkResult.data.summary.withConflicts} with conflicts.</p></div>
        </div>
        {bulkResult.data.copied.length > 0 && <div className="offering-duplicate-result-list" aria-label="Copied offerings">{bulkResult.data.copied.map(item => <div className="offering-duplicate-result-row" key={item.id}><strong>{item.courseCode}</strong><span>Draft</span>{item.conflicts.length > 0 && <ul>{item.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul>}</div>)}</div>}
        {bulkResult.data.skipped.length > 0 && <div className="offering-duplicate-skipped-list" aria-label="Skipped offerings">{bulkResult.data.skipped.map((item, index) => <p key={`${item.courseCode}-${index}`}><strong>{item.courseCode}</strong> was skipped: {item.reason}</p>)}</div>}
      </div>}
    </section>
    <div className="catalogue-toolbar"><div className="catalogue-search-row"><label className="catalogue-search"><span className="header-sr-only">Search offerings by course code or name</span><input name="offeringSearch" type="search" value={filters.search} disabled={locked} placeholder="Search by course code or name" onChange={event => setFilters(current => ({ ...current, search: event.target.value }))}/></label><button className="catalogue-filter-toggle" type="button" aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(current => !current)}>Filters <Chevron/></button></div>
      <div className="catalogue-filters offering-filters" id={`${id}-filters`} hidden={!filtersOpen}><label className="catalogue-field"><span>Academic year</span><select data-native-select name="filterYear" disabled={locked} value={filters.year} onChange={event => setFilters(current => ({ ...current, year: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year}>{year}</option>)}</select></label><label className="catalogue-field"><span>Term</span><select data-native-select name="filterTerm" disabled={locked} value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{OFFERING_TERMS.map(term => <option key={term}>{term}</option>)}</select></label><label className="catalogue-field"><span>Publication status</span><select data-native-select name="filterStatus" disabled={locked} value={filters.status} onChange={event => setFilters(current => ({ ...current, status: event.target.value }))}><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option></select></label><ClearButton className="secondary-button catalogue-clear" disabled={locked || !filtered} onClear={() => setFilters(emptyFilters)}/></div>
    </div>
    <p className="catalogue-count" role="status" aria-live="polite">{loading ? 'Loading course offerings…' : loadError ? 'Course offerings unavailable' : `${visible.length}${filtered ? ` of ${offerings.length}` : ''} course offering${visible.length === 1 ? '' : 's'}`}</p>
    {loadError ? <div className="catalogue-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(current => current + 1)}>Try again</button></div> : loading ? <div className="catalogue-state">Loading course offerings…</div> : !visible.length ? <div className="catalogue-state">{offerings.length ? 'No course offerings match your filters.' : 'No course offerings yet.'}</div> : <div className="catalogue-list">{visible.map(offering => {
      const viewingOpen = offeringDialog?.offering.id === offering.id;
      return <article className="catalogue-card offering-card" key={offering.id} aria-label={offeringLabel(offering)}>
        <header className="catalogue-card-header"><div className="catalogue-card-identity"><div className="offering-identity-badges"><span className="catalogue-code">{offeringCode(offering)}</span><span className={`offering-status ${offering.status}`}>{offering.status === 'published' ? 'Published' : 'Draft'}</span></div><h2>{offeringName(offering)}</h2><div className="catalogue-snippet"><span>{offering.term} {offering.academicYear}</span><span>{offering.slots?.length || 0} meeting{offering.slots?.length === 1 ? '' : 's'}</span><span>{(offering.instructors || []).map(instructor => typeof instructor === 'object' ? instructor.name : instructor).join(', ') || 'No instructors assigned'}</span></div></div>
          <div className="catalogue-card-actions offering-card-actions">
            <button type="button" className="catalogue-edit" aria-label={`Edit ${offeringLabel(offering)}`} disabled={locked || detailsLoading[offering.id]} onClick={() => startEdit(offering)}>Edit</button>
            <button type="button" className="catalogue-delete" aria-label={`Delete ${offeringLabel(offering)}`} disabled={locked || detailsLoading[offering.id]} onClick={() => request({ kind: 'delete', offering })}>Delete</button>
            <button type="button" className="catalogue-toggle" aria-label={`${viewingOpen ? 'Hide' : 'Show'} details for ${offeringLabel(offering)}`} aria-haspopup="dialog" aria-expanded={viewingOpen} disabled={locked || detailsLoading[offering.id]} onClick={() => toggle(offering)}><Chevron/></button>
          </div>
        </header>
      </article>;
    })}</div>}
    {offeringDialog && <OfferingDialog title={offeringName(offeringDialog.offering) || offeringCode(offeringDialog.offering)} variant="offering-details-dialog" busy={busy} onClose={closeOfferingDialog}>
      <div className="offering-detail-content">
        {offeringDialog.mode === 'edit' ? <OfferingForm key={`edit-${offeringDialog.offering.id}`} offering={offeringDialog.offering} {...formReferences} busy={busy} error={error?.id === offeringDialog.offering.id ? error.message : ''} onChange={() => setError(null)} onCancel={() => { setError(null); setOfferingDialog(current => current ? { ...current, mode: 'view' } : current); }} onRequestSave={payload => request({ kind: 'update', offering: offeringDialog.offering, payload })}/> : <>
          <div className="offering-detail-actions">
            <button type="button" className="catalogue-edit" disabled={busy} onClick={() => setOfferingDialog(current => current ? { ...current, mode: 'edit' } : current)}>Edit</button>
            <button type="button" className="catalogue-delete" disabled={busy} onClick={() => request({ kind: 'delete', offering: offeringDialog.offering })}>Delete</button>
          </div>
          <OfferingFacts offering={offeringDialog.offering}/>
          {offeringDialog.offering.status !== 'published' && offeringDialog.offering.publishReadiness?.problems?.length > 0 && <div className="offering-readiness"><strong>Before publishing</strong><ul>{offeringDialog.offering.publishReadiness.problems.map((problem, index) => <li key={index}>{problem}</li>)}</ul></div>}
          {warnings?.id === offeringDialog.offering.id && <div className="offering-readiness" role="status"><ul>{warnings.messages.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
          <section className="offering-meetings-section"><div className="offering-section-heading"><h3>Lecture, tutorial and lab meetings</h3><span>{offeringDialog.offering.slots?.length || 0} meeting{offeringDialog.offering.slots?.length === 1 ? '' : 's'}</span></div>
            <div className="offering-meeting-list">{sortedMeetings(offeringDialog.offering.slots).map(slot => <article className="offering-meeting-card" key={slot.id} aria-label={`${capitalise(slot.type)} group ${slot.groupNumber} ${slot.day}`}><header><div><h4>{capitalise(slot.type)} · Group {slot.groupNumber}</h4><span>{slot.day} · {slot.startTime}–{slot.endTime}</span></div></header><MeetingFacts slot={slot}/></article>)}</div>
            {!offeringDialog.offering.slots?.length && <p className="offering-detail-loading">No meetings have been added.</p>}
          </section>
        </>}
      </div>
      {offeringDialog.mode === 'view' && error && <OfferingErrorToast message={error.message} onDismiss={() => setError(null)}/>}
      {successToast}
      {confirmationDialog}
    </OfferingDialog>}
    {dialog && <OfferingDialog title="Add a new course offering" variant="offering-blue-heading" busy={busy} onClose={() => { setDialog(null); setError(null); }}><OfferingForm {...formReferences} busy={busy} error={!error?.id ? error?.message : ''} onChange={() => setError(null)} onCancel={() => { setDialog(null); setError(null); }} onRequestSave={payload => request({ kind: 'create', payload })}/>{successToast}{confirmationDialog}</OfferingDialog>}
    {!dialog && !offeringDialog && error && <OfferingErrorToast message={error.message} onDismiss={() => setError(null)}/>}
    {!dialog && !offeringDialog && confirmationDialog}
  </section>;
}

import SearchBar from './SearchBar.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ClearButton from './ClearButton.jsx';
import OfferingForm from './OfferingForm.jsx';
import OfferingErrorToast from './OfferingErrorToast.jsx';
import OfferingTermActions, { DuplicateResultDialog } from './OfferingTermActions.jsx';
import { Callout, Chips, DetailPanel, Facts, Icon, Section, Skeleton, State } from './CourseHubParts.jsx';
import PageTitleBack from './PageTitleBack.jsx';
import { OFFERING_HOURS, OFFERING_TERMS, OFFERING_TYPES, capitalise, displayOfferingValue as show, normalYear, offeringCode, offeringLabel, offeringName, sortedMeetings, termOrder } from './offeringUi.js';
import './course-catalogues.css';
import './course-offerings.css';
import './offering-meetings.css';
import useMeetingAccordion from './useMeetingAccordion.js';

const emptyFilters = { search: '', year: '', term: '', status: '' };
const requestError = (data, fallback) => data.message || data.error || fallback;
const instructorNames = offering => (offering.instructors || []).map(instructor => typeof instructor === 'object' ? instructor.name : instructor);
const statusText = offering => offering.status === 'published' ? 'Published' : 'Draft';
const statusTone = offering => offering.status === 'published' ? 'green' : 'amber';
const meetingCount = offering => `${offering.slots?.length || 0} meeting${offering.slots?.length === 1 ? '' : 's'}`;

const initials = name => String(name || '?').replace(/^(dr|eng|prof|mr|mrs|ms)\.?\s+/i, '').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

function Capacity({ assigned, total, remaining, totalLabel, ring = false }) {
  const share = Number(total) > 0 ? Math.min(100, Number(assigned || 0) / Number(total) * 100) : 0;
  const facts = <dl><div><dt>Assigned students</dt><dd>{show(assigned)}</dd></div><div><dt>{totalLabel}</dt><dd>{show(total)}</dd></div><div><dt>Remaining capacity</dt><dd>{show(remaining)}</dd></div></dl>;
  if (!ring) return <div className="ct-capacity">{facts}<span className="ct-meter" aria-hidden="true"><i style={{ width: `${share}%` }}/></span></div>;
  return <div className="ct-capacity cd-capacity">
    <svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34"/><circle className="is-value" cx="42" cy="42" r="34" pathLength="100" strokeDasharray={`${share} 100`} transform="rotate(-90 42 42)"/></svg>
    {facts}
  </div>;
}

function OfferingDetails({ offering, warnings }) {
  const dateText = value => new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const sources = { curriculum_hours: 'Curriculum', request: 'Offering setting', course: 'Course catalogue' };
  const problems = offering.status !== 'published' ? offering.publishReadiness?.problems || [] : [];
  const dates = [['publishedAt', 'Published at'], ['createdAt', 'Created'], ['updatedAt', 'Last updated']].filter(([key]) => offering[key]).map(([key, label]) => [label, dateText(offering[key])]);
  const meetings = sortedMeetings(offering.slots);
  return <>
    {problems.length > 0 && <Callout key={`p-${problems.join('|')}`} title="Before publishing" items={problems} closeLabel="Close publishing warnings"/>}
    {warnings?.length > 0 && <Callout key={`w-${warnings.join('|')}`} items={warnings} closeLabel="Close warnings"/>}
    <Section title="Capacity" icon="users"><Capacity ring assigned={offering.assignedStudentCount} total={offering.totalCapacity} remaining={offering.remainingCapacity} totalLabel="Total capacity"/></Section>
    <Section title="Teaching hours" icon="clock"><dl className="ct-hours">{OFFERING_HOURS.map(([key, label]) => { const type = key.replace('Hours', ''); const weekly = offering.sessionsPerWeek?.[type]; return <div key={key} className={`is-${type}`}><dt>{label}</dt><dd>{show(offering[key])}</dd>{offering[key] != null && weekly != null && <small>{weekly} meeting{weekly === 1 ? '' : 's'}/week</small>}</div>; })}</dl>
      {offering.hoursSource && <Facts items={[['Teaching hours source', Object.entries(offering.hoursSource).map(([type, source]) => `${capitalise(type)}: ${sources[source] || 'Not provided'}`).join(' · ')]]}/>}</Section>
    <Section title="People and groups" icon="cap">
      <span className="cd-label">Assigned instructors</span>
      {instructorNames(offering).length ? <ul className="cd-people">{instructorNames(offering).map((name, index) => <li key={`${name}-${index}`}><span className="admin-directory-avatar" aria-hidden="true">{initials(name)}</span>{name}</li>)}</ul> : <span className="ct-none">None assigned</span>}
      <span className="cd-label is-next">Eligible groups</span>
      <Chips items={(offering.eligibleGroups || []).map(group => `${group.major} · Semester ${group.semester}`)} empty="None"/>
    </Section>
    <Section title="Lecture, tutorial and lab meetings" icon="calendar" aside={meetingCount(offering)}>
      {meetings.length ? [...OFFERING_TYPES, ...new Set(meetings.map(slot => slot.type).filter(type => !OFFERING_TYPES.includes(type)))].filter(type => meetings.some(slot => slot.type === type)).map(type => <div className={`cd-meetings is-${type}`} key={type}>{meetings.filter(slot => slot.type === type).map(slot => <article className={`ct-meeting is-${type}`} key={slot.id} aria-label={`${capitalise(slot.type)} group ${slot.groupNumber} ${slot.day}`}>
        <div className="cd-when"><b>{show(slot.day)}</b><span>{show(slot.startTime)}–{show(slot.endTime)}</span><small><Icon name="pin" size={14}/><span className="admin-directory-sr">Room </span>{show(slot.room)}</small></div>
        <div className="cd-what"><header><b>{capitalise(slot.type)} · Group {show(slot.groupNumber)}</b><small>Lecture group: {slot.parentGroup ?? 'Not applicable'}</small></header><Capacity assigned={slot.assignedCount} total={slot.maxCapacity} remaining={slot.remainingCapacity} totalLabel="Maximum capacity"/></div>
      </article>)}</div>) : <span className="ct-none">No meetings have been added.</span>}
    </Section>
    {dates.length > 0 && <dl className="cd-record">{dates.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
  </>;
}

function InlineOfferingEditor({ title, onClose, children }) {
  const bodyRef = useRef(null);
  const titleId = useId();
  const [sections, setSections] = useState([]);
  const [active, setActive] = useState(0);
  useMeetingAccordion(bodyRef);

  useEffect(() => {
    const nodes = [...(bodyRef.current?.querySelectorAll('[data-section]') || [])];
    setSections(nodes.map(node => ({ title: node.dataset.section })));
  }, []);

  function track() {
    const body = bodyRef.current;
    if (!body) return;
    const nodes = [...body.querySelectorAll('[data-section]')];
    if (!nodes.length) return;
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 4 && body.scrollTop > 0;
    const top = body.getBoundingClientRect().top + 90;
    setActive(atEnd ? nodes.length - 1 : Math.max(0, nodes.filter(node => node.getBoundingClientRect().top <= top).length - 1));
  }

  function go(index) {
    const body = bodyRef.current;
    const node = body?.querySelectorAll('[data-section]')[index];
    if (!body || !node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.scrollTo({ top: body.scrollTop + node.getBoundingClientRect().top - body.getBoundingClientRect().top - 18, behavior: reduced ? 'auto' : 'smooth' });
  }

  return <section className="ct-inline-offering-editor" aria-labelledby={titleId}>
    <header className="ct-inline-offering-heading ed-head">
      <PageTitleBack onBack={onClose} label="Back to course offerings" noHelp>
        <div><span>COURSE OFFERINGS</span><h1 id={titleId}>{title}</h1></div>
      </PageTitleBack>
    </header>
    <div className="ct-inline-offering-shell">
      <div className="ed-main">
        <nav className="ed-rail" aria-label="Form sections">
          {sections.map((section, index) => <button type="button" key={section.title}
            className={active === index ? 'is-active' : ''} aria-current={active === index ? 'step' : undefined}
            onClick={() => go(index)}>
            <span>{section.title}</span>
          </button>)}
        </nav>
        <div className="ed-body" ref={bodyRef} onScroll={track}>{children}</div>
      </div>
    </div>
  </section>;
}

export default function CourseOfferingsPage({ base, token }) {
  const api = String(base || '').replace(/\/$/, '');
  const [offerings, setOfferings] = useState([]);
  const [references, setReferences] = useState({ courses: [], terms: [], instructors: [], instructorError: '', termError: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const [termTool, setTermTool] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [editor, setEditor] = useState(null); // offering open in the edit window
  const [detailsLoading, setDetailsLoading] = useState({});
  const [creating, setCreating] = useState(false);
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
  const selectedButton = useRef(null);
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; requests.current.forEach(controller => controller.abort()); }; }, []);
  useEffect(() => {
    if (!bulkResult || bulkResult.kind === 'duplicateTerm') return; // a duplication result stays until closed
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
  const locked = busy || preparing || Boolean(editor);
  const selected = visible.find(offering => offering.id === selectedId);
  // Requirement 24: offerings are duplicated FROM a previous term, so only the current term (the one in
  // progress, otherwise the one that ended most recently) and earlier terms can be the source.
  const now = Date.now();
  const order = term => termOrder(term.academicYear, term.season);
  const inProgress = references.terms.filter(term => term.termStart && term.termEnd && new Date(term.termStart) <= now && new Date(term.termEnd) >= now).sort((a, b) => order(a) - order(b));
  const ended = references.terms.filter(term => term.termEnd && new Date(term.termEnd) < now).sort((a, b) => new Date(b.termEnd) - new Date(a.termEnd));
  const currentTerm = inProgress[0] || ended[0] || null;
  const sourceTerms = references.terms.filter(term => ['Winter', 'Spring', 'Summer'].includes(term.season) && currentTerm && order(term) <= order(currentTerm));
  const publicationTerm = references.terms.find(term => term.id === publicationTermId);
  const termOfferings = publicationTerm ? offerings.filter(offering => normalYear(offering.academicYear) === normalYear(publicationTerm.academicYear) && offering.term === publicationTerm.season) : [];
  const duplicateSourceTerm = sourceTerms.find(term => term.id === duplicateSourceTermId);
  const duplicateSourceOfferings = duplicateSourceTerm ? offerings.filter(offering => normalYear(offering.academicYear) === normalYear(duplicateSourceTerm.academicYear) && offering.term === duplicateSourceTerm.season) : [];
  const duplicateTargetTerms = duplicateSourceTerm
    ? references.terms.filter(term => termOrder(term.academicYear, term.season) > termOrder(duplicateSourceTerm.academicYear, duplicateSourceTerm.season))
    : [];
  const editorActive = Boolean(editor || creating);
  function replace(offering) { setOfferings(current => { const found = current.some(item => item.id === offering.id); return found ? current.map(item => item.id === offering.id ? offering : item) : [offering, ...current]; }); }
  function closeOfferingEditor() {
    if (busy) return;
    setEditor(null);
    setCreating(false);
    setConfirmation(null);
    setError(null);
  }

  useEffect(() => { if (selectedId && !loading && !selected) setSelectedId(null); }, [selectedId, loading, selected]);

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

  function select(offering) {
    if (preparingAction.current) return;
    setError(null);
    if (offering.id === selectedId) {
      setSelectedId(null);
      return;
    }
    setSelectedId(offering.id);
    refresh(offering);
  }
  async function startEdit(offering) {
    if (preparingAction.current) return;
    preparingAction.current = true; setPreparing(true);
    setError(null);
    const fresh = await refresh(offering);
    if (fresh && mounted.current) setEditor(fresh);
    preparingAction.current = false; if (mounted.current) setPreparing(false);
  }
  function request(target) { setError(null); setBulkError(null); setBulkResult(null); setConfirmation(target); }
  const clearBulk = () => { setBulkError(null); setBulkResult(null); };
  function openTermTool(tool) { if (busy || preparing) return; setTermTool(tool); clearBulk(); }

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
      } else if (target.kind === 'publishTerm' || target.kind === 'unpublishTerm') {
        setOfferings(data.offerings || []);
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
        refresh(data.offering);
      }
      else setReload(current => current + 1);
      if (target.kind === 'create') { setCreating(false); setFilters(emptyFilters); setSuccess('Course offering added successfully.'); }
      if (target.kind === 'update') { setEditor(null); if (data.offering) setSelectedId(data.offering.id); setSuccess('Course offering updated successfully.'); }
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
  function submitDuplication() {
    const source = sourceTerms.find(term => term.id === duplicateSourceTermId);
    const targetTerm = duplicateTargetTerms.find(term => term.id === duplicateTargetTermId);
    if (!source || !targetTerm) return;
    request({ kind: 'duplicateTerm', source, targetTerm, payload: { sourceAcademicYear: source.academicYear, sourceSeason: source.season, targetTermId: targetTerm.id } });
  }
  const formReferences = { courses: references.courses, terms: references.terms, instructors: references.instructors, instructorError: references.instructorError };

  return <section className="ct-page course-catalogues-page course-offerings-page" aria-label="Course Offerings">
    {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss offering notification"/>}
    {editorActive ? <InlineOfferingEditor title={editor ? `Edit ${offeringName(editor) || offeringCode(editor)}` : 'Add a new course offering'} onClose={closeOfferingEditor}>
      <OfferingForm key={editor ? `edit-${editor.id}` : 'create-offering'} inline offering={editor || undefined} {...formReferences}
        busy={busy} error={error?.message}
        saveConfirmation={confirmation && ['create', 'update'].includes(confirmation.kind) ? confirmationText(confirmation) : ''}
        onCancelSave={() => setConfirmation(null)}
        onConfirmSave={() => { const target = confirmation; setConfirmation(null); mutate(target); }}
        onChange={() => setError(null)} onCancel={closeOfferingEditor}
        onRequestSave={payload => request({ kind: editor ? 'update' : 'create', ...(editor ? { offering: editor } : {}), payload })}/>
    </InlineOfferingEditor> : <>
    <SearchBar value={filters.search} disabled={locked} onChange={value => setFilters(current => ({ ...current, search: value }))} ariaLabel="Search offerings by course code or name" placeholder="Search by course code or name" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>
      <label className="form-field"><span>Academic year</span><select data-native-select name="filterYear" disabled={locked} value={filters.year} onChange={event => setFilters(current => ({ ...current, year: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year}>{year}</option>)}</select></label>
      <label className="form-field"><span>Term</span><select data-native-select name="filterTerm" disabled={locked} value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{OFFERING_TERMS.map(term => <option key={term}>{term}</option>)}</select></label>
      <label className="form-field"><span>Publication status</span><select data-native-select name="filterStatus" disabled={locked} value={filters.status} onChange={event => setFilters(current => ({ ...current, status: event.target.value }))}><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option></select></label>
      <ClearButton className="secondary-button" disabled={locked || !filtered} onClear={() => setFilters(emptyFilters)}/>
    </SearchBar>

    <OfferingTermActions open={termTool} onOpen={openTermTool} loading={loading} locked={locked} loadError={loadError} references={references} result={bulkResult}
      publication={{ termId: publicationTermId, term: publicationTerm, offerings: termOfferings, onChange: value => { setPublicationTermId(value); clearBulk(); }, onPublish: () => request({ kind: 'publishTerm', term: publicationTerm }), onUnpublish: () => request({ kind: 'unpublishTerm', term: publicationTerm }) }}
      duplication={{ sourceId: duplicateSourceTermId, source: duplicateSourceTerm, sourceTerms, sourceOfferings: duplicateSourceOfferings, targetId: duplicateTargetTermId, targetTerms: duplicateTargetTerms, onSource: value => { setDuplicateSourceTermId(value); setDuplicateTargetTermId(''); clearBulk(); }, onTarget: value => { setDuplicateTargetTermId(value); clearBulk(); }, onSubmit: submitDuplication }}/>

    <div className={`admin-directory-layout${selected ? ' has-detail' : ''}`}>
      <section className="admin-directory-list ct-list is-offering" aria-labelledby={`${id}-count`}>
        <div className="admin-directory-list-head ct-list-head">
          <h2 id={`${id}-count`} role="status" aria-live="polite">{loading ? 'Loading course offerings…' : loadError ? 'Course offerings unavailable' : `${visible.length}${filtered ? ` of ${offerings.length}` : ''} course offering${visible.length === 1 ? '' : 's'}`}</h2>
          <div className="ct-list-actions"><button type="button" aria-label="Add a new course offering" className="primary-button ct-button" disabled={loading || locked} onClick={() => { setError(null); setCreating(true); }}><Icon name="plus" size={17}/>Add</button></div>
        </div>
        {loadError ? <State icon="alert" alert><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(current => current + 1)}>Try again</button></State>
          : loading ? <Skeleton rows={6} label="Loading course offerings…"/>
          : !visible.length ? <State><p>{offerings.length ? 'No course offerings match your filters.' : 'No course offerings yet.'}</p></State>
          : <div className="admin-directory-table">
            <div className="admin-directory-columns ct-columns" aria-hidden="true"><span>Course</span><span>Term</span><span>Meetings</span><span>Instructors</span><span>Status</span></div>
            <div className="admin-directory-rows">{visible.map(offering => <div key={offering.id} className={`ct-row${selectedId === offering.id ? ' is-selected' : ''}`}>
              <button type="button" className="ct-row-main" aria-pressed={selectedId === offering.id} aria-label={`Show details for ${offeringLabel(offering)}`} disabled={locked} onClick={event => { selectedButton.current = event.currentTarget; select(offering); }}>
                <span className="ct-row-course"><span className="ct-code">{offeringCode(offering)}</span><span className="ct-row-copy"><b>{offeringName(offering)}</b><small>{offering.term} {offering.academicYear} · {meetingCount(offering)}</small></span></span>
                <span className="ct-cell">{offering.term} {offering.academicYear}</span>
                <span className="ct-cell">{meetingCount(offering)}</span>
                <span className="ct-cell">{instructorNames(offering).join(', ') || 'No instructors assigned'}</span>
                <span><span className={`ct-chip is-${statusTone(offering)}`}>{statusText(offering)}</span></span>
              </button>
              <div className="ct-row-actions"><button type="button" className="ct-icon-button" aria-label={`Edit ${offeringLabel(offering)}`} title="Edit" disabled={locked || detailsLoading[offering.id]} onClick={() => startEdit(offering)}><Icon name="edit" size={16}/></button><button type="button" className="ct-icon-button is-danger" aria-label={`Delete ${offeringLabel(offering)}`} title="Delete" disabled={locked || detailsLoading[offering.id]} onClick={() => request({ kind: 'delete', offering })}><Icon name="trash" size={16}/></button></div>
            </div>)}</div>
          </div>}
      </section>

      <section className="admin-directory-detail" aria-label="Course offering details" aria-hidden={!selected}>{selected && <DetailPanel id={selectedId} tile={offeringCode(selected)} title={offeringName(selected) || offeringCode(selected)} subtitle={`${selected.term} ${selected.academicYear}`} busy={Boolean(detailsLoading[selected.id])} closeLabel="Close course offering details" onClose={() => { setSelectedId(null); selectedButton.current?.focus(); }}
        badges={<span className={`ct-chip is-large is-${statusTone(selected)}`}>{statusText(selected)}</span>}
        actions={<><button type="button" className="ct-hero-button" disabled={locked || detailsLoading[selected.id]} onClick={() => startEdit(selected)}><Icon name="edit" size={16}/>Edit</button><button type="button" className="ct-hero-button is-ghost" disabled={locked || detailsLoading[selected.id]} onClick={() => request({ kind: 'delete', offering: selected })}><Icon name="trash" size={16}/>Delete</button></>}>
        <OfferingDetails offering={selected} warnings={warnings?.id === selected.id ? warnings.messages : null}/>
      </DetailPanel>}</section>
    </div>
    </>}
    {bulkResult?.kind === 'duplicateTerm' && <DuplicateResultDialog data={bulkResult.data} onClose={() => setBulkResult(null)}/>}
    {confirmation && !['create', 'update'].includes(confirmation.kind) && <AccountStatusConfirmation className="offering-confirmation-dialog" message={confirmationText(confirmation)} dismissLabel="Close offering confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); mutate(target); }}/>}
    {bulkError && <OfferingErrorToast message={bulkError.message} onDismiss={() => setBulkError(null)}>{bulkError.errors.length > 0 && <ul>{bulkError.errors.map((item, index) => <li key={`${item.offeringId || item.courseCode || index}`}><strong>{item.courseCode || 'Offering'}:</strong> {(item.problems || []).join(' · ')}</li>)}</ul>}</OfferingErrorToast>}
    {error && !editorActive && <OfferingErrorToast message={error.message} onDismiss={() => setError(null)}/>}
  </section>;
}
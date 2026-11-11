import {useEffect, useState} from 'react';
import UpdateOfferingPage from './UpdateOfferingPage.jsx';

// Must match the backend (models/CourseOffering.js).
const TERMS = ['Winter', 'Spring', 'Summer', 'Fall'];
const TARGET_TERMS = ['Winter', 'Spring', 'Summer', 'Fall'];
const termOrder = (year, season) =>
  Number(String(year).replace('/', '-').split('-')[0]) * TARGET_TERMS.length + TARGET_TERMS.indexOf(season);

const TYPE_ORDER = {lecture: 0, tutorial: 1, lab: 2};
const DAY_ORDER = {Saturday: 0, Sunday: 1, Monday: 2, Tuesday: 3, Wednesday: 4, Thursday: 5};
const cap = value => String(value || '').replace(/^\w/, c => c.toUpperCase());
const publicationStatus = status => status === 'published' ? 'Published' : 'Not published';
const dash = value => (value === null || value === undefined || value === '' ? '—' : value);
const when = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
};
const instructorNames = list => (list || []).map(i => (typeof i === 'object' ? i.name : i)).join(', ') || '—';
const hoursText = (hours, sessions) => (hours === null || hours === undefined ? '—' : `${hours} h${sessions ? ` · ${sessions}/week` : ''}`);
const offeringAssigned = o => o.assignedStudentCount ?? (o.slots || []).reduce((sum, s) => sum + (s.assignedCount || 0), 0);
const offeringCapacity = o => o.totalCapacity ?? (o.slots || []).reduce((sum, s) => sum + (s.maxCapacity || 0), 0);
const offeringRemaining = o => o.remainingCapacity ?? offeringCapacity(o) - offeringAssigned(o);

// Slots with students assigned can't be deleted, so they're shown but can't be picked.
const slotLabel = s =>
  `${cap(s.type)} group ${s.groupNumber} — ${s.day} ${s.startTime}–${s.endTime} · ${s.room}` +
  (s.assignedCount > 0 ? ` — ${s.assignedCount} student${s.assignedCount === 1 ? '' : 's'} assigned, can’t be deleted` : '');

function sortedSlots(slots) {
  return [...(slots || [])].sort((a, b) =>
    (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) ||
    a.groupNumber - b.groupNumber ||
    (DAY_ORDER[a.day] ?? 9) - (DAY_ORDER[b.day] ?? 9) ||
    String(a.startTime).localeCompare(String(b.startTime)));
}

export function OfferingList({offerings, onOpen}) {
  return <section className="offering-results">
    <div className="result-heading"><h3>Offerings</h3><span>{offerings.length} {offerings.length === 1 ? 'item' : 'items'}</span></div>
    <div className="data-table-wrap"><table className="data-table offering-table">
      <thead><tr><th>Course</th><th>Year · Term</th><th>Groups</th><th>Slots</th><th>Status</th><th>Assigned</th><th>Remaining</th><th/></tr></thead>
      <tbody>{offerings.map(o => <tr key={o.id} className="clickable" onClick={() => onOpen(o)}>
        <td><b>{dash(o.courseCode)}</b><small>{dash(o.courseName)}</small></td>
        <td>{o.academicYear} · {o.term}</td>
        <td>{(o.eligibleGroups || []).map(g => `${g.major} S${g.semester}`).join(', ') || '—'}</td>
        <td>{(o.slots || []).length}</td>
        <td><span className={`pill ${o.status}`}>{publicationStatus(o.status)}</span></td>
        <td>{dash(offeringAssigned(o))}</td>
        <td>{dash(offeringRemaining(o))}</td>
        <td><button type="button" className="quiet-button" onClick={e => {e.stopPropagation(); onOpen(o);}}>View details</button></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

export function OfferingDetails({offering, loading, actions = null}) {
  const slots = sortedSlots(offering.slots);
  const pairs = [
    ['Publication status', publicationStatus(offering.status)],
    ['Academic year', offering.academicYear],
    ['Term', offering.term],
    ['Assigned students', offeringAssigned(offering)],
    ['Total capacity', offeringCapacity(offering)],
    ['Remaining capacity', offeringRemaining(offering)],
    ['Instructors', instructorNames(offering.instructors)],
    ['Eligible groups', (offering.eligibleGroups || []).map(g => `${g.major} · Semester ${g.semester}`).join(', ') || '—'],
    ['Lecture hours', hoursText(offering.lectureHours, offering.sessionsPerWeek?.lecture)],
    ['Tutorial hours', hoursText(offering.tutorialHours, offering.sessionsPerWeek?.tutorial)],
    ['Lab hours', hoursText(offering.labHours, offering.sessionsPerWeek?.lab)],
    ['Hours source', offering.hoursSource ? [...new Set(Object.values(offering.hoursSource))].join(', ') : '—'],
    ['Published at', when(offering.publishedAt)]
  ];
  return <>
    <div className="offering-detail-head">
      <div><h2 id="offering-modal-title">{dash(offering.courseCode)} <span>·</span> {dash(offering.courseName)}</h2>
        <p className="muted">Offering ID: {offering.id}{loading ? ' · refreshing…' : ''}</p></div>
      <span className={`pill ${offering.status}`}>{publicationStatus(offering.status)}</span>
    </div>
    {actions}
    {offering.status !== 'published' && offering.publishReadiness?.problems?.length > 0 && <div className="notice error-notice" role="alert">
      <span className="notice-icon">!</span>
      <div>
        <b>This offering is not ready to publish</b>
        <ul className="result-list">
          {offering.publishReadiness.problems.map((problem, index) => <li key={index}>{problem}</li>)}
        </ul>
      </div>
    </div>}
    {offering.status !== 'published' && offering.publishReadiness?.ready && <div className="notice success-notice" role="status">
      <span className="notice-icon">✓</span>
      <div><b>This offering is ready to publish.</b></div>
    </div>}
    <div className="data-cards offering-pairs">{pairs.map(([label, value]) =>
      <div className="data-card data-pair" key={label}><span>{label}</span><b>{dash(value)}</b></div>)}</div>

    <div className="result-heading"><h3>Slots</h3><span>{slots.length} {slots.length === 1 ? 'slot' : 'slots'}</span></div>
    {slots.length ? <div className="data-table-wrap"><table className="data-table">
      <thead><tr><th>Type</th><th>Group</th><th>Lecture group</th><th>Day</th><th>Time</th><th>Room</th><th>Assigned</th><th>Capacity</th><th>Remaining</th></tr></thead>
      <tbody>{slots.map(s => <tr key={s.id}>
        <td>{cap(s.type)}</td><td>{s.groupNumber}</td><td>{dash(s.parentGroup)}</td><td>{s.day}</td>
        <td>{s.startTime}–{s.endTime}</td><td>{s.room}</td>
        <td>{s.assignedCount}</td><td>{s.maxCapacity}</td><td>{s.remainingCapacity}</td>
      </tr>)}</tbody>
    </table></div> : <p className="muted">This offering has no slots yet.</p>}
  </>;
}

// Pop-up window: closes with the × button, the Escape key, or a click outside it.
export function Modal({onClose, children}) {
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onClick={onClose}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="offering-modal-title" onClick={e => e.stopPropagation()}>
      <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>×</button>
      {children}
    </div>
  </div>;
}

// Shown after the single Delete button is pressed: choose the whole offering or one slot.
function DeletePanel({offering, busy, error, onBack, onDeleteOffering, onDeleteSlot}) {
  const [scope, setScope] = useState('offering'); // 'offering' | 'slot'
  const [slotId, setSlotId] = useState('');
  const slots = sortedSlots(offering.slots);
  const canSubmit = scope === 'offering' || !!slotId;

  return <>
    <button type="button" className="quiet-button" onClick={onBack}>← Back to details</button>
    <div className="offering-detail-head"><h2 id="offering-modal-title">Delete from {offering.courseCode} <span>·</span> {offering.academicYear} {offering.term}</h2></div>
    <form onSubmit={e => { e.preventDefault(); scope === 'offering' ? onDeleteOffering() : onDeleteSlot(slotId); }}>
      <div className="field-grid">
        <label className="form-field span-2"><span>What do you want to delete?<i className="required-mark">Required</i></span>
          <select value={scope} onChange={e => { setScope(e.target.value); setSlotId(''); }}>
            <option value="offering">The whole offering (with all of its slots)</option>
            <option value="slot">One slot of this offering</option>
          </select></label>
        {scope === 'slot' && <label className="form-field span-2"><span>Slot<i className="required-mark">Required</i></span>
          <select value={slotId} onChange={e => setSlotId(e.target.value)}>
            <option value="">{slots.length ? 'Choose a slot' : 'This offering has no slots'}</option>
            {slots.map(s => <option key={s.id} value={s.id} disabled={s.assignedCount > 0}>{slotLabel(s)}</option>)}
          </select></label>}
      </div>
      <button className="action-submit danger-button" disabled={busy || !canSubmit}>{busy ? 'Please wait…' : 'Delete'}</button>
    </form>
    {error && <div className="notice error-notice" role="alert" style={{marginTop: '16px'}}><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{error}</p></div></div>}
  </>;
}

export default function OfferingsBrowserPage({base, token}) {
  const [academicYear, setAcademicYear] = useState('');
  const [term, setTerm] = useState('');
  const [offerings, setOfferings] = useState(null);
  const [loadedSource, setLoadedSource] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [confirmDuplicateOpen, setConfirmDuplicateOpen] = useState(false);
  const [duplicateTerms, setDuplicateTerms] = useState([]);
  const [targetTermId, setTargetTermId] = useState('');
  const [loadingDuplicateTerms, setLoadingDuplicateTerms] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [duplicateResult, setDuplicateResult] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalNotice, setModalNotice] = useState('');
  const [notice, setNotice] = useState('');

  const api = path => `${base.replace(/\/$/, '')}${path}`;
  const headers = token ? {Authorization: `Bearer ${token}`} : {};

  // The backend accepts the year as 2026/2027 or 2026-2027 and explains it if it is not valid.
  async function load(event) {
    event.preventDefault();
    setBusy(true); setError(''); setSelected(null); setNotice('');
    setOfferings(null); setLoadedSource(null);
    try {
      const query = new URLSearchParams({academicYear: academicYear.trim(), term});
      const response = await fetch(api(`/api/offerings?${query}`), {headers});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load the offerings.');
      setOfferings(data.offerings || []);
      setLoadedSource({academicYear: academicYear.trim(), season: term});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Show the row's data straight away, then refresh it with the full record.
  async function open(offering) {
    setSelected(offering); setEditing(false); setDeleteOpen(false); setModalError(''); setModalNotice(''); setRefreshing(true);
    try {
      const response = await fetch(api(`/api/offerings/${encodeURIComponent(offering.id)}`), {headers});
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.offering) setSelected(data.offering);
    } catch { /* keep the data from the list */ }
    finally { setRefreshing(false); }
  }

  const closeModal = () => {
    setSelected(null); setEditing(false); setDeleteOpen(false);
    setModalError(''); setModalNotice('');
  };

  async function startDuplicate() {
    if (!loadedSource || !offerings?.length) return;
    setDuplicateOpen(true);
    setConfirmDuplicateOpen(false);
    setTargetTermId('');
    setDuplicateResult(null);
    setModalError('');
    setLoadingDuplicateTerms(true);
    try {
      const response = await fetch(api('/api/terms'), {headers});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'Could not load academic terms.');
      setDuplicateTerms(data.terms || []);
    } catch (err) {
      setModalError(err.message);
    } finally {
      setLoadingDuplicateTerms(false);
    }
  }

  async function confirmDuplicate() {
    if (!loadedSource || !targetTermId) return;
    setDuplicating(true);
    setModalError('');
    try {
      const response = await fetch(api('/api/offerings/duplicate'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...headers},
        body: JSON.stringify({
          sourceAcademicYear: loadedSource.academicYear,
          sourceSeason: loadedSource.season,
          targetTermId
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'Could not duplicate this course offering.');
      setDuplicateResult(data);
      setConfirmDuplicateOpen(false);
    } catch (err) {
      setConfirmDuplicateOpen(false);
      setModalError(err.message);
    } finally {
      setDuplicating(false);
    }
  }

  // Keep the list and the open offering in step with edits made in the update form.
  const changed = o => { setOfferings(list => (list || []).map(x => (x.id === o.id ? o : x))); setSelected(o); };

  async function removeOffering() {
    const target = selected;
    const name = `${target.courseCode} — ${target.academicYear} ${target.term}`;
    if (!window.confirm(`Delete the whole offering ${name}? This change may not be reversible.`)) return;
    setDeleting(true); setModalError('');
    try {
      const response = await fetch(api(`/api/offerings/${encodeURIComponent(target.id)}`), {method: 'DELETE', headers});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'Please try again.');
      setOfferings(list => (list || []).filter(x => x.id !== target.id));
      closeModal();
      setNotice(`Deleted ${name}.`);
    } catch (err) {
      setModalError(err.message);
    } finally {
      setDeleting(false);
    }
  }

  async function removeSlot(slotId) {
    const target = selected;
    const slot = (target.slots || []).find(s => s.id === slotId);
    if (!slot) return setModalError('Please choose a slot.');
    if (!window.confirm(`Delete ${slotLabel(slot)}? This change may not be reversible.`)) return;
    setDeleting(true); setModalError('');
    try {
      const response = await fetch(api(`/api/offerings/${encodeURIComponent(target.id)}/slots/${encodeURIComponent(slot.id)}`), {method: 'DELETE', headers});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'Please try again.');
      if (data.offering) changed(data.offering);
      setDeleteOpen(false);
      setModalNotice(['Slot deleted.', ...(data.warnings || [])].join(' '));
    } catch (err) {
      setModalError(err.message);
    } finally {
      setDeleting(false);
    }
  }

  const actionBar = <>
    <div className="offering-actions">
      <button type="button" className="quiet-button" onClick={() => { setEditing(true); setModalError(''); setModalNotice(''); }}>Update offering</button>
      <button type="button" className="quiet-button" style={{color: '#a8403d', borderColor: '#e6c4c2'}} onClick={() => { setDeleteOpen(true); setModalError(''); setModalNotice(''); }}>Delete</button>
    </div>
    {modalNotice && <div className="notice success-notice" style={{marginBottom: '16px'}}><span className="notice-icon">✓</span><div><b>{modalNotice}</b></div></div>}
  </>;

  return <section className="feature-view">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>›</span> Course offerings</div>
      <h1>Course offerings</h1>
      <p>Enter an academic year and choose a term to see its offerings, then select one to view all of its details and slots.</p>
    </div></div>

    <div className="action-stack"><article className="action-card">
      <form onSubmit={load}>
        <div className="field-grid">
          <label className="form-field"><span>Academic year<i className="required-mark">Required</i></span>
            <input required value={academicYear} placeholder="2026/2027 or 2026-2027" onChange={e => {
              setAcademicYear(e.target.value); setOfferings(null); setLoadedSource(null);
            }}/></label>
          <label className="form-field"><span>Term<i className="required-mark">Required</i></span>
            <select required value={term} onChange={e => {
              setTerm(e.target.value); setOfferings(null); setLoadedSource(null);
            }}>
              <option value="">Choose a term</option>{TERMS.map(t => <option key={t}>{t}</option>)}
            </select></label>
        </div>
        <div className="offering-load-actions">
          <button className="action-submit" disabled={busy}>{busy ? 'Please wait…' : 'Load offerings'}</button>
          {offerings !== null && loadedSource && <button
            type="button"
            className="duplicate-offering-button"
            disabled={!offerings.length || busy}
            onClick={startDuplicate}
          >Duplicate Offering</button>}
        </div>
      </form>
      {error && <section className="result-panel"><div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{error}</p></div></div></section>}
      {notice && <section className="result-panel"><div className="notice success-notice"><span className="notice-icon">✓</span><div><b>{notice}</b></div></div></section>}
      {offerings && <section className="result-panel">
        {offerings.length ? <OfferingList offerings={offerings} onOpen={open}/> : <p className="muted">This term has no course offerings.</p>}
      </section>}
    </article></div>

    {selected && <Modal onClose={closeModal}>
      {editing
        ? <>
            <button type="button" className="quiet-button" onClick={() => setEditing(false)}>← Back to details</button>
            <div className="offering-detail-head"><h2 id="offering-modal-title">Update {selected.courseCode} <span>·</span> {selected.courseName}</h2></div>
            <UpdateOfferingPage embedded base={base} token={token} initialOfferingId={selected.id} onOfferingChange={changed}/>
          </>
        : deleteOpen
          ? <DeletePanel offering={selected} busy={deleting} error={modalError}
              onBack={() => { setDeleteOpen(false); setModalError(''); }}
              onDeleteOffering={removeOffering} onDeleteSlot={removeSlot}/>
          : <OfferingDetails offering={selected} loading={refreshing} actions={actionBar}/>}
    </Modal>}
    {duplicateOpen && <Modal onClose={() => !duplicating && setDuplicateOpen(false)}>
      <button type="button" className="quiet-button duplicate-back" onClick={() => setDuplicateOpen(false)}>← Back to offerings</button>
      <div className="offering-detail-head"><div>
        <h2 id="offering-modal-title">Duplicate Offering</h2>
        <p className="muted">Source: {loadedSource?.academicYear} · {loadedSource?.season}</p>
      </div></div>
      {loadingDuplicateTerms ? <p className="muted">Loading target academic terms…</p> : <form onSubmit={event => {event.preventDefault(); setModalError(''); setConfirmDuplicateOpen(true);}}>
        <div className="field-grid">
          <label className="form-field span-2"><span>Target academic term<i className="required-mark">Required</i></span>
            <select required value={targetTermId} onChange={event => {setTargetTermId(event.target.value); setDuplicateResult(null);}}>
              <option value="">Choose an existing later term</option>
              {duplicateTerms
                .filter(target => termOrder(target.academicYear, target.season) > termOrder(loadedSource?.academicYear, loadedSource?.season))
                .map(target => <option key={target.id} value={target.id}>{target.academicYear} · {target.season}</option>)}
            </select>
            <small>All offerings from the selected source term will be copied as unpublished drafts. Existing target offerings are skipped, never replaced.</small>
          </label>
        </div>
        {!duplicateTerms.some(target => termOrder(target.academicYear, target.season) > termOrder(loadedSource?.academicYear, loadedSource?.season))
          && <p className="duplicate-inline-note">There are no existing later terms available as a target.</p>}
        <div className="duplicate-safeguards">
          <b>Included in the copy</b>
          <p>Course offerings, instructors, eligible major/semester groups, and lecture, tutorial and lab meetings with days, times, rooms and maximum capacities.</p>
          <p>Students, assigned counts, schedule assignments, requests, publication status and activity history are not copied. Remaining capacity is recalculated, and conflicts are flagged for review.</p>
        </div>
        <button className="action-submit" disabled={!targetTermId || duplicating}>Continue</button>
      </form>}
      {modalError && <div className="notice error-notice duplicate-modal-notice" role="alert">{modalError}</div>}
      {duplicateResult && <>
        <div className={`notice ${duplicateResult.summary.copied ? 'success-notice' : 'error-notice'} duplicate-modal-notice`} role="status">
          {duplicateResult.summary.copied
            ? <div>{duplicateResult.summary.copied} draft offering{duplicateResult.summary.copied === 1 ? '' : 's'} created for {duplicateResult.target.academicYear} · {duplicateResult.target.season}. Review and publish them before scheduling uses them.</div>
            : <div>No offerings were copied to {duplicateResult.target.academicYear} · {duplicateResult.target.season}.</div>}
          <p>{duplicateResult.summary.skipped} skipped · {duplicateResult.summary.withConflicts} with conflicts</p>
        </div>
        {duplicateResult.copied.map(offering => <div className="duplicate-result-row" key={offering.id}>
          <b>{offering.courseCode}</b> · Draft
          {offering.conflicts.length > 0 && <ul className="duplicate-conflict-list">
            {offering.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}
          </ul>}
        </div>)}
        {duplicateResult.skipped.map((offering, index) => <div className="duplicate-skipped" key={`${offering.courseCode}-${index}`}>
          <b>{offering.courseCode}</b> was skipped: {offering.reason}
        </div>)}
      </>}
    </Modal>}
    {duplicateOpen && confirmDuplicateOpen && <div className="confirm-modal-backdrop" onClick={() => !duplicating && setConfirmDuplicateOpen(false)}>
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="duplicate-confirm-title" onClick={event => event.stopPropagation()}>
        <button type="button" className="modal-close" aria-label="Close confirmation" onClick={() => !duplicating && setConfirmDuplicateOpen(false)}>×</button>
        <h2 id="duplicate-confirm-title">Confirm duplication</h2>
        <p>Are you sure you want to duplicate all {offerings?.length || 0} offerings from {loadedSource?.academicYear} · {loadedSource?.season}?</p>
        <div className="confirm-modal-actions">
          <button type="button" className="quiet-button" disabled={duplicating} onClick={() => setConfirmDuplicateOpen(false)}>No</button>
          <button type="button" className="action-submit" disabled={duplicating} onClick={confirmDuplicate}>{duplicating ? 'Duplicating…' : 'Yes'}</button>
        </div>
      </div>
    </div>}
  </section>;
}

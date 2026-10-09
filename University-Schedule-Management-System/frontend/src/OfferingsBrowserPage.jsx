import {useEffect, useState} from 'react';

const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
const TYPE_ORDER = {lecture: 0, tutorial: 1, lab: 2};
const DAY_ORDER = {Saturday: 0, Sunday: 1, Monday: 2, Tuesday: 3, Wednesday: 4, Thursday: 5};
const cap = value => String(value || '').replace(/^\w/, c => c.toUpperCase());
const dash = value => (value === null || value === undefined || value === '' ? '—' : value);
const when = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-EG', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
};
const instructorNames = list => (list || []).map(i => (typeof i === 'object' ? i.name : i)).join(', ') || '—';
const hoursText = (hours, sessions) => (hours === null || hours === undefined ? '—' : `${hours} h${sessions ? ` · ${sessions}/week` : ''}`);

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
      <thead><tr><th>Course</th><th>Year · Term</th><th>Groups</th><th>Slots</th><th>Status</th><th/></tr></thead>
      <tbody>{offerings.map(o => <tr key={o.id} className="clickable" onClick={() => onOpen(o)}>
        <td><b>{dash(o.courseCode)}</b><small>{dash(o.courseName)}</small></td>
        <td>{o.academicYear} · {o.term}</td>
        <td>{(o.eligibleGroups || []).map(g => `${g.major} S${g.semester}`).join(', ') || '—'}</td>
        <td>{(o.slots || []).length}</td>
        <td><span className={`pill ${o.status}`}>{cap(o.status)}</span></td>
        <td><button type="button" className="quiet-button" onClick={e => {e.stopPropagation(); onOpen(o);}}>View details</button></td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

export function OfferingDetails({offering, loading}) {
  const slots = sortedSlots(offering.slots);
  const pairs = [
    ['Academic year', offering.academicYear],
    ['Term', offering.term],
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
      <span className={`pill ${offering.status}`}>{cap(offering.status)}</span>
    </div>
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

export default function OfferingsBrowserPage({base, token}) {
  const [year, setYear] = useState('');
  const [season, setSeason] = useState('Winter');
  const [offerings, setOfferings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const api = path => `${base.replace(/\/$/, '')}${path}`;
  const headers = token ? {Authorization: `Bearer ${token}`} : {};

  async function load(event) {
    event.preventDefault();
    // 2027-2028 and 2027/2028 are the same year; the term route uses the dash form.
    const match = /^(\d{4})\s*[-/]\s*(\d{4})$/.exec(year.trim());
    if (!match || Number(match[2]) !== Number(match[1]) + 1) return setError('Please enter the academic year like 2027-2028 (or 2027/2028).');
    setBusy(true); setError(''); setSelected(null);
    try {
      const response = await fetch(api(`/api/offerings/term/${encodeURIComponent(`${match[1]}-${match[2]}-${season}`)}`), {headers});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load the offerings.');
      setOfferings(data.offerings || []);
    } catch (err) {
      setOfferings(null); setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Show the row's data straight away, then refresh it with the full record.
  async function open(offering) {
    setSelected(offering); setRefreshing(true);
    try {
      const response = await fetch(api(`/api/offerings/${encodeURIComponent(offering.id)}`), {headers});
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.offering) setSelected(data.offering);
    } catch { /* keep the data from the list */ }
    finally { setRefreshing(false); }
  }

  return <section className="feature-view">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>›</span> Course offerings</div>
      <h1>Course offerings</h1>
      <p>Enter an academic year and season to see the term's offerings, then select one to view all of its details and slots.</p>
    </div></div>

    <div className="action-stack"><article className="action-card">
      <form onSubmit={load}>
        <div className="field-grid">
          <label className="form-field"><span>Academic year<i className="required-mark">Required</i></span>
            <input required value={year} placeholder="2027-2028" onChange={e => setYear(e.target.value)}/></label>
          <label className="form-field"><span>Season<i className="required-mark">Required</i></span>
            <select value={season} onChange={e => setSeason(e.target.value)}>{SEASONS.map(s => <option key={s}>{s}</option>)}</select></label>
        </div>
        <button className="action-submit" disabled={busy}>{busy ? 'Please wait…' : 'Load offerings'}</button>
      </form>
      {error && <section className="result-panel"><div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{error}</p></div></div></section>}
      {offerings && <section className="result-panel">
        {offerings.length ? <OfferingList offerings={offerings} onOpen={open}/> : <p className="muted">This term has no course offerings.</p>}
      </section>}
    </article></div>

    {selected && <Modal onClose={() => setSelected(null)}><OfferingDetails offering={selected} loading={refreshing}/></Modal>}
  </section>;
}
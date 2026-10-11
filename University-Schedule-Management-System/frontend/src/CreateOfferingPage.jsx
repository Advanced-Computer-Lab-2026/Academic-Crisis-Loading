import {useEffect, useState} from 'react';

// Must match the backend (models/CourseOffering.js).
const TERMS = ['Winter', 'Spring', 'Summer'];
const MAJORS = ['CSEN', 'DMET'];
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['lecture', 'tutorial', 'lab'];
const HALLS = Array.from({length: 19}, (_, i) => `H${i + 1}`);
const SEMESTERS = Array.from({length: 10}, (_, i) => String(i + 1));
const cap = value => String(value || '').replace(/^\w/, c => c.toUpperCase());
const dash = value => (value === null || value === undefined || value === '' ? '-' : value);
const publicationStatus = status => status === 'published' ? 'Published' : 'Not published';

const emptyGroup = () => ({major: 'CSEN', semester: '1'});
const emptySlot = () => ({type: 'lecture', groupNumber: '1', parentGroup: '', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: '', maxCapacity: ''});

// Every session is 90 minutes, so the end time follows the start time.
function plus90(time) {
  const [h, m] = time.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const total = h * 60 + m + 90;
  if (total >= 24 * 60) return '';
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function OfferingSummary({offering}) {
  const slots = offering.slots || [];
  const assigned = offering.assignedStudentCount ?? slots.reduce((sum, slot) => sum + (slot.assignedCount || 0), 0);
  const capacity = offering.totalCapacity ?? slots.reduce((sum, slot) => sum + (slot.maxCapacity || 0), 0);
  const remaining = offering.remainingCapacity ?? capacity - assigned;
  return <section style={{marginTop: '16px'}}>
    <div className="data-cards offering-pairs">
      <div className="data-card data-pair"><span>Publication status</span><b>{publicationStatus(offering.status)}</b></div>
      <div className="data-card data-pair"><span>Assigned students</span><b>{dash(assigned)}</b></div>
      <div className="data-card data-pair"><span>Total capacity</span><b>{dash(capacity)}</b></div>
      <div className="data-card data-pair"><span>Remaining capacity</span><b>{dash(remaining)}</b></div>
    </div>
    <div className="result-heading"><h3>Created slots</h3><span>{slots.length} {slots.length === 1 ? 'slot' : 'slots'}</span></div>
    {slots.length > 0 && <div className="data-table-wrap"><table className="data-table">
      <thead><tr><th>Type</th><th>Group</th><th>Lecture group</th><th>Day</th><th>Time</th><th>Room</th><th>Assigned</th><th>Capacity</th><th>Remaining</th></tr></thead>
      <tbody>{slots.map(slot => <tr key={slot.id || `${slot.type}-${slot.groupNumber}-${slot.day}-${slot.startTime}`}>
        <td>{cap(slot.type)}</td>
        <td>{slot.groupNumber}</td>
        <td>{dash(slot.parentGroup)}</td>
        <td>{slot.day}</td>
        <td>{slot.startTime}-{slot.endTime}</td>
        <td>{slot.room}</td>
        <td>{dash(slot.assignedCount)}</td>
        <td>{dash(slot.maxCapacity)}</td>
        <td>{dash(slot.remainingCapacity ?? (Number(slot.maxCapacity) || 0) - (slot.assignedCount || 0))}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

export default function CreateOfferingPage({base, token}) {
  const [courseCode, setCourseCode] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [term, setTerm] = useState('Winter');
  const [hours, setHours] = useState({lectureHours: '', tutorialHours: '', labHours: ''});
  const [groups, setGroups] = useState([emptyGroup()]);
  const [slots, setSlots] = useState([emptySlot()]);
  const [available, setAvailable] = useState([]);       // instructors from the database
  const [chosen, setChosen] = useState([]);             // selected instructor ids
  const [loadError, setLoadError] = useState('');
  const [typed, setTyped] = useState('');               // fallback if the list cannot load
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const api = path => `${base.replace(/\/$/, '')}${path}`;
  const authHeaders = token ? {Authorization: `Bearer ${token}`} : {};

  useEffect(() => {
    let cancelled = false;
    fetch(api('/api/instructors'), {headers: authHeaders})
      .then(r => r.json().then(data => ({ok: r.ok, data})))
      .then(({ok, data}) => {
        if (cancelled) return;
        if (!ok) throw Error(data.message || 'Could not load instructors.');
        setAvailable(data.instructors || []);
      })
      .catch(err => !cancelled && setLoadError(err.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, token]);

  const updateGroup = (i, patch) => setGroups(old => old.map((g, idx) => (idx === i ? {...g, ...patch} : g)));
  const updateSlot = (i, patch) => setSlots(old => old.map((s, idx) => (idx === i ? {...s, ...patch} : s)));
  const nameOf = id => available.find(x => x.id === id)?.name || id;

  async function submit(event) {
    event.preventDefault();
    setResult(null);
    if (!courseCode.trim()) return setResult({ok: false, message: 'Please enter the course code.'});

    const body = {
      courseCode: courseCode.trim(),
      academicYear: academicYear.trim(),
      term,
      eligibleGroups: groups.map(g => ({major: g.major, semester: Number(g.semester)})),
      slots: slots.map(s => {
        const slot = {
          type: s.type,
          groupNumber: Number(s.groupNumber),
          day: s.day,
          startTime: s.startTime,
          endTime: s.endTime,
          room: s.room.trim(),
          maxCapacity: Number(s.maxCapacity)
        };
        if (s.type !== 'lecture' && s.parentGroup !== '') slot.parentGroup = Number(s.parentGroup);
        return slot;
      })
    };
    for (const [key, value] of Object.entries(hours)) if (value !== '') body[key] = Number(value);

    const names = loadError ? typed.split(',').map(x => x.trim()).filter(Boolean) : chosen;
    if (names.length) body.instructors = names;

    setBusy(true);
    try {
      const response = await fetch(api('/api/offerings'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...authHeaders},
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) setResult({ok: false, message: data.message || data.error || 'Please try again.'});
      else setResult({
        ok: true,
        message: `Offering created for ${body.courseCode} (${body.term} ${body.academicYear}).`,
        offering: data.offering
      });
    } catch (err) {
      setResult({ok: false, message: err.message});
    } finally {
      setBusy(false);
    }
  }

  return <section className="feature-view">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>›</span> Create course offering</div>
      <h1>Create course offering</h1>
      <p>Create an offering and its time slots.</p>
    </div></div>

    <div className="action-stack"><article className="action-card">
      <form onSubmit={submit}>
        <div className="field-grid">
          <label className="form-field"><span>Course code<i className="required-mark">Required</i></span>
            <input required value={courseCode} placeholder="CSEN 102" onChange={e => setCourseCode(e.target.value)}/></label>
          <label className="form-field"><span>Academic year<i className="required-mark">Required</i></span>
            <input required value={academicYear} placeholder="2027-2028" pattern="\d{4}\s*[/\-]\s*\d{4}" title="Use the form 2027-2028 or 2027/2028" onChange={e => setAcademicYear(e.target.value)}/>
            <small className="muted">Write it as 2027-2028 or 2027/2028.</small></label>
          <label className="form-field"><span>Term<i className="required-mark">Required</i></span>
            <select value={term} onChange={e => setTerm(e.target.value)}>{TERMS.map(t => <option key={t}>{t}</option>)}</select></label>
          <div className="form-field"><span>Publication status</span><b className="slot-label">Not published</b></div>
          {[['lectureHours', 'Lecture hours'], ['tutorialHours', 'Tutorial hours'], ['labHours', 'Lab hours']].map(([key, label]) =>
            <label className="form-field" key={key}><span>{label}<i className="required-mark">Optional</i></span>
              <input type="number" min="0" value={hours[key]} placeholder="From curriculum" onChange={e => setHours(old => ({...old, [key]: e.target.value}))}/></label>)}
        </div>

        <h3 className="offering-section">Eligible groups</h3>
        {groups.map((g, i) => <div className="offering-row groups-row" key={i}>
          <label className="form-field"><span>Major</span>
            <select value={g.major} onChange={e => updateGroup(i, {major: e.target.value})}>{MAJORS.map(m => <option key={m}>{m}</option>)}</select></label>
          <label className="form-field"><span>Semester</span>
            <select value={g.semester} onChange={e => updateGroup(i, {semester: e.target.value})}>{SEMESTERS.map(s => <option key={s}>{s}</option>)}</select></label>
          <button type="button" className="quiet-button row-remove" disabled={groups.length === 1} onClick={() => setGroups(old => old.filter((_, idx) => idx !== i))}>Remove</button>
        </div>)}
        <button type="button" className="quiet-button" onClick={() => setGroups(old => [...old, emptyGroup()])}>+ Add group</button>

        <h3 className="offering-section">Lecture, tutorial and lab slots</h3>
        {slots.map((s, i) => <div className="offering-row slots-row" key={i}>
          <label className="form-field"><span>Type</span>
            <select value={s.type} onChange={e => updateSlot(i, {type: e.target.value, room: '', parentGroup: ''})}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
          <label className="form-field"><span>Group no.</span>
            <input type="number" min="1" required value={s.groupNumber} onChange={e => updateSlot(i, {groupNumber: e.target.value})}/></label>
          <label className="form-field"><span>Lecture group</span>
            <input type="number" min="1" disabled={s.type === 'lecture'} required={s.type !== 'lecture'} placeholder={s.type === 'lecture' ? '—' : 'Parent'} value={s.parentGroup} onChange={e => updateSlot(i, {parentGroup: e.target.value})}/></label>
          <label className="form-field"><span>Day</span>
            <select value={s.day} onChange={e => updateSlot(i, {day: e.target.value})}>{DAYS.map(d => <option key={d}>{d}</option>)}</select></label>
          <label className="form-field"><span>Start</span>
            <input type="time" required value={s.startTime} onChange={e => updateSlot(i, {startTime: e.target.value, endTime: plus90(e.target.value) || s.endTime})}/></label>
          <label className="form-field"><span>End</span>
            <input type="time" required value={s.endTime} onChange={e => updateSlot(i, {endTime: e.target.value})}/></label>
          <label className="form-field"><span>Room</span>
            {s.type === 'lecture'
              ? <select required value={s.room} onChange={e => updateSlot(i, {room: e.target.value})}><option value="">Choose hall</option>{HALLS.map(h => <option key={h}>{h}</option>)}</select>
              : <input required value={s.room} placeholder="C5.201" onChange={e => updateSlot(i, {room: e.target.value})}/>}</label>
          <label className="form-field"><span>Capacity</span>
            <input type="number" min="1" required value={s.maxCapacity} onChange={e => updateSlot(i, {maxCapacity: e.target.value})}/></label>
          <div className="form-field"><span>Assigned students</span><b className="slot-label">0</b></div>
          <div className="form-field"><span>Remaining capacity</span><b className="slot-label">{Number(s.maxCapacity) || '-'}</b></div>
          <button type="button" className="quiet-button row-remove" disabled={slots.length === 1} onClick={() => setSlots(old => old.filter((_, idx) => idx !== i))}>Remove</button>
        </div>)}
        <button type="button" className="quiet-button" onClick={() => setSlots(old => [...old, emptySlot()])}>+ Add slot</button>

        <h3 className="offering-section">Instructors</h3>
        {loadError
          ? <label className="form-field"><span>Instructor names<i className="required-mark">Optional</i></span>
              <input value={typed} placeholder="Dr. Ahmed Hassan, Dr. Sara Mostafa" onChange={e => setTyped(e.target.value)}/>
              <small className="muted">The instructor list could not be loaded ({loadError}). Type names separated by commas.</small></label>
          : <>
              <label className="form-field"><span>Add an instructor<i className="required-mark">Optional</i></span>
                <select value="" onChange={e => e.target.value && setChosen(old => [...old, e.target.value])}>
                  <option value="">{available.length ? 'Choose an instructor' : 'Loading…'}</option>
                  {available.filter(x => !chosen.includes(x.id)).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select></label>
              {chosen.length > 0 && <div className="chip-list">{chosen.map(id =>
                <span className="chip" key={id}>{nameOf(id)}<button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => setChosen(old => old.filter(x => x !== id))}>×</button></span>)}</div>}
            </>}

        <button className="action-submit" disabled={busy}>{busy ? 'Please wait…' : 'Create'}</button>
      </form>

      {result && <section className="result-panel" aria-live="polite">
        {result.ok
          ? <div className="notice success-notice"><span className="notice-icon">✓</span><div><b>{result.message}</b></div></div>
          : <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{result.message}</p></div></div>}
        {result.ok && result.offering && <OfferingSummary offering={result.offering}/>}
      </section>}
    </article></div>
  </section>;
}

import {useEffect, useRef, useState} from 'react';

// Must match the backend (models/CourseOffering.js).
const MAJORS = ['CSEN', 'DMET'];
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['lecture', 'tutorial', 'lab'];
const HALLS = Array.from({length: 19}, (_, i) => `H${i + 1}`);
const SEMESTERS = Array.from({length: 10}, (_, i) => String(i + 1));
const TYPE_ORDER = {lecture: 0, tutorial: 1, lab: 2};
const DAY_ORDER = {Saturday: 0, Sunday: 1, Monday: 2, Tuesday: 3, Wednesday: 4, Thursday: 5};

const cap = value => String(value || '').replace(/^\w/, c => c.toUpperCase());
const publicationStatus = status => status === 'published' ? 'Published' : 'Not published';
const idOf = i => (typeof i === 'object' ? i.id : i);
const emptySlot = () => ({type: 'lecture', groupNumber: '1', parentGroup: '', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: '', maxCapacity: ''});

// Every session is 90 minutes, so the end time follows the start time.
function plus90(time) {
  const [h, m] = String(time).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const total = h * 60 + m + 90;
  if (total >= 24 * 60) return '';
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function sortedSlots(slots) {
  return [...(slots || [])].sort((a, b) =>
    (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) ||
    a.groupNumber - b.groupNumber ||
    (DAY_ORDER[a.day] ?? 9) - (DAY_ORDER[b.day] ?? 9) ||
    String(a.startTime).localeCompare(String(b.startTime)));
}

// Form values for the "details" card, taken from an offering.
export const toForm = o => ({
  lectureHours: o.lectureHours ?? '',
  tutorialHours: o.tutorialHours ?? '',
  labHours: o.labHours ?? '',
  groups: (o.eligibleGroups || []).map(g => ({major: g.major, semester: String(g.semester)})),
  instructors: (o.instructors || []).map(idOf)
});

// Only the fields the admin actually changed are sent, so nothing else is revalidated.
export function detailsPatch(offering, form, canEditInstructors = true) {
  const before = toForm(offering);
  const body = {};
  for (const key of ['lectureHours', 'tutorialHours', 'labHours']) {
    if (String(form[key]) !== String(before[key]) && form[key] !== '') body[key] = Number(form[key]);
  }
  const groups = list => JSON.stringify(list.map(g => ({major: g.major, semester: Number(g.semester)})));
  if (groups(form.groups) !== groups(before.groups)) body.eligibleGroups = JSON.parse(groups(form.groups));
  const ids = list => [...list].sort().join(',');
  if (canEditInstructors && ids(form.instructors) !== ids(before.instructors)) body.instructors = form.instructors;
  return body;
}

export function slotPatch(slot, draft) {
  const patch = {};
  if (slot.type !== 'lecture' && draft.parentGroup !== '' && Number(draft.parentGroup) !== slot.parentGroup) patch.parentGroup = Number(draft.parentGroup);
  for (const key of ['day', 'startTime', 'endTime', 'room']) {
    if (String(draft[key]).trim() !== String(slot[key])) patch[key] = String(draft[key]).trim();
  }
  if (draft.maxCapacity !== '' && Number(draft.maxCapacity) !== slot.maxCapacity) patch.maxCapacity = Number(draft.maxCapacity);
  return patch;
}

function Notice({msg}) {
  if (!msg) return null;
  return msg.ok
    ? <div className="notice success-notice"><span className="notice-icon">✓</span><div><b>{msg.message}</b></div></div>
    : <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{msg.message}</p></div></div>;
}

function RoomField({type, value, onChange}) {
  if (type !== 'lecture') return <input required value={value} placeholder="C5.201" onChange={e => onChange(e.target.value)}/>;
  const halls = value && !HALLS.includes(value) ? [value, ...HALLS] : HALLS;
  return <select required value={value} onChange={e => onChange(e.target.value)}><option value="">Choose hall</option>{halls.map(h => <option key={h}>{h}</option>)}</select>;
}

// One existing slot, editable in place. Saved on its own.
function SlotRow({slot, msg, busy, onSave}) {
  const [d, setD] = useState({
    parentGroup: slot.parentGroup ?? '', day: slot.day, startTime: slot.startTime,
    endTime: slot.endTime, room: slot.room, maxCapacity: String(slot.maxCapacity)
  });
  const set = patch => setD(old => ({...old, ...patch}));
  return <div className="offering-row slots-row">
    <div className="form-field"><span>Slot</span><b className="slot-label">{cap(slot.type)} · group {slot.groupNumber}</b></div>
    <label className="form-field"><span>Lecture group</span>
      <input type="number" min="1" disabled={slot.type === 'lecture'} placeholder={slot.type === 'lecture' ? '—' : 'Parent'} value={d.parentGroup} onChange={e => set({parentGroup: e.target.value})}/></label>
    <label className="form-field"><span>Day</span>
      <select value={d.day} onChange={e => set({day: e.target.value})}>{DAYS.map(x => <option key={x}>{x}</option>)}</select></label>
    <label className="form-field"><span>Start</span>
      <input type="time" value={d.startTime} onChange={e => set({startTime: e.target.value, endTime: plus90(e.target.value) || d.endTime})}/></label>
    <label className="form-field"><span>End</span>
      <input type="time" value={d.endTime} onChange={e => set({endTime: e.target.value})}/></label>
    <label className="form-field"><span>Room</span><RoomField type={slot.type} value={d.room} onChange={room => set({room})}/></label>
    <label className="form-field"><span>Capacity</span>
      <input type="number" min="1" value={d.maxCapacity} onChange={e => set({maxCapacity: e.target.value})}/></label>
    <div className="form-field"><span>Assigned students</span><b className="slot-label">{slot.assignedCount ?? 0}</b></div>
    <div className="form-field"><span>Remaining capacity</span><b className="slot-label">{d.maxCapacity === '' ? '-' : Math.max((Number(d.maxCapacity) || 0) - (slot.assignedCount || 0), 0)}</b></div>
    <button type="button" className="quiet-button row-remove" disabled={busy} onClick={() => onSave(slot, d)}>{busy ? 'Saving…' : 'Save slot'}</button>
    {msg && <div className="row-msg"><Notice msg={msg}/></div>}
  </div>;
}

// Used as a whole screen, or embedded in the offering pop-up (embedded + initialOfferingId).
export default function UpdateOfferingPage({base, token, initialOfferingId = '', embedded = false, onOfferingChange}) {
  const [offerings, setOfferings] = useState(null);
  const [listError, setListError] = useState('');
  const [available, setAvailable] = useState([]);
  const [instructorError, setInstructorError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [offering, setOffering] = useState(null);
  const [form, setForm] = useState(null);
  const [detailsMsg, setDetailsMsg] = useState(null);
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [slotMsgs, setSlotMsgs] = useState({});
  const [savingSlot, setSavingSlot] = useState('');
  const [newSlot, setNewSlot] = useState(emptySlot());
  const [addMsg, setAddMsg] = useState(null);
  const [addBusy, setAddBusy] = useState(false);
  const current = useRef('');

  const api = path => `${base.replace(/\/$/, '')}${path}`;
  const authHeaders = token ? {Authorization: `Bearer ${token}`} : {};
  const jsonHeaders = {'Content-Type': 'application/json', ...authHeaders};

  async function getJson(path) {
    const response = await fetch(api(path), {headers: authHeaders});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.message || data.error || 'Please try again.');
    return data;
  }

  useEffect(() => {
    if (!embedded) getJson('/api/offerings').then(d => setOfferings(d.offerings || [])).catch(e => setListError(e.message));
    if (initialOfferingId) choose(initialOfferingId);
    getJson('/api/instructors').then(d => setAvailable(d.instructors || [])).catch(e => setInstructorError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, token]);

  // Keep the chosen offering and the dropdown label in sync with what the server returned.
  function applyOffering(o, resetForm) {
    setOffering(o);
    if (resetForm) setForm(toForm(o));
    setOfferings(list => (list || []).map(x => (x.id === o.id ? o : x)));
    onOfferingChange?.(o);
  }

  async function choose(id) {
    current.current = id;
    setSelectedId(id); setDetailsMsg(null); setSlotMsgs({}); setAddMsg(null); setNewSlot(emptySlot());
    if (!id) { setOffering(null); setForm(null); return; }
    const item = (offerings || []).find(x => x.id === id);
    if (item) { setOffering(item); setForm(toForm(item)); }
    try {
      const data = await getJson(`/api/offerings/${encodeURIComponent(id)}`);
      if (current.current === id && data.offering) applyOffering(data.offering, true);
    } catch (err) { if (embedded) setListError(err.message); }
  }

  async function send(method, path, body) {
    const response = await fetch(api(path), {method, headers: jsonHeaders, body: JSON.stringify(body)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.message || data.error || 'Please try again.');
    return data;
  }

  async function saveDetails(event) {
    event.preventDefault();
    const body = detailsPatch(offering, form, !instructorError);
    if (!Object.keys(body).length) return setDetailsMsg({ok: false, message: 'Nothing to save: no details were changed.'});
    setDetailsBusy(true); setDetailsMsg(null);
    try {
      const data = await send('PATCH', `/api/offerings/${encodeURIComponent(offering.id)}`, body);
      applyOffering(data.offering, true);
      setDetailsMsg({ok: true, message: 'Changes saved.'});
    } catch (err) {
      setDetailsMsg({ok: false, message: err.message});
    } finally {
      setDetailsBusy(false);
    }
  }

  async function saveSlot(slot, draft) {
    const patch = slotPatch(slot, draft);
    if (!Object.keys(patch).length) return setSlotMsgs(old => ({...old, [slot.id]: {ok: false, message: 'Nothing to save: this slot was not changed.'}}));
    setSavingSlot(slot.id); setSlotMsgs(old => ({...old, [slot.id]: null}));
    try {
      const data = await send('PATCH', `/api/offerings/${encodeURIComponent(offering.id)}/slots/${encodeURIComponent(slot.id)}`, patch);
      applyOffering(data.offering, false);
      setSlotMsgs(old => ({...old, [slot.id]: {ok: true, message: 'Slot saved.'}}));
    } catch (err) {
      setSlotMsgs(old => ({...old, [slot.id]: {ok: false, message: err.message}}));
    } finally {
      setSavingSlot('');
    }
  }

  async function addSlot(event) {
    event.preventDefault();
    const s = newSlot;
    const body = {
      type: s.type, groupNumber: Number(s.groupNumber), day: s.day, startTime: s.startTime,
      endTime: s.endTime, room: s.room.trim(), maxCapacity: Number(s.maxCapacity)
    };
    if (s.type !== 'lecture' && s.parentGroup !== '') body.parentGroup = Number(s.parentGroup);
    setAddBusy(true); setAddMsg(null);
    try {
      const data = await send('POST', `/api/offerings/${encodeURIComponent(offering.id)}/slots`, body);
      applyOffering(data.offering, false);
      setNewSlot(emptySlot());
      setAddMsg({ok: true, message: 'Slot added.'});
    } catch (err) {
      setAddMsg({ok: false, message: err.message});
    } finally {
      setAddBusy(false);
    }
  }

  const setGroup = (i, patch) => setForm(f => ({...f, groups: f.groups.map((g, idx) => (idx === i ? {...g, ...patch} : g))}));
  const nameOf = id => available.find(x => x.id === id)?.name || id;
  const label = o => `${o.courseCode || 'Course'} — ${o.academicYear} ${o.term} (${o.status})`;

  return <section className={embedded ? 'update-embedded' : 'feature-view'}>
    {!embedded && <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>›</span> Update offering or slots</div>
      <h1>Update offering or slots</h1>
      <p>Choose an offering, then change its details or edit, add and save its slots.</p>
    </div></div>}

    <div className="action-stack">
      {embedded && !offering && (listError ? <Notice msg={{ok: false, message: listError}}/> : <p className="muted">Loading…</p>)}
      {!embedded && <article className="action-card">
        <div className="field-grid">
          <label className="form-field span-2"><span>Offering<i className="required-mark">Required</i></span>
            <select value={selectedId} onChange={e => choose(e.target.value)}>
              <option value="">{offerings ? 'Choose an offering' : listError ? 'Could not load offerings' : 'Loading…'}</option>
              {(offerings || []).map(o => <option key={o.id} value={o.id}>{label(o)}</option>)}
            </select></label>
        </div>
        {listError && <section className="result-panel"><Notice msg={{ok: false, message: listError}}/></section>}
      </article>}

      {offering && form && <>
        <article className="action-card">
          <div className="action-card-head"><div className="action-symbol">＋</div>
            <div><h2>Offering details</h2><p>{offering.courseCode} · {offering.courseName} — {offering.academicYear} {offering.term}</p></div></div>
          <form onSubmit={saveDetails}>
            <div className="field-grid">
              <div className="form-field"><span>Publication status</span><b className="slot-label">{publicationStatus(offering.status)}</b></div>
              <div className="form-field"><span>Assigned students</span><b className="slot-label">{offering.assignedStudentCount ?? 0}</b></div>
              <div className="form-field"><span>Remaining capacity</span><b className="slot-label">{offering.remainingCapacity ?? '-'}</b></div>
              {[['lectureHours', 'Lecture hours'], ['tutorialHours', 'Tutorial hours'], ['labHours', 'Lab hours']].map(([key, text]) =>
                <label className="form-field" key={key}><span>{text}</span>
                  <input type="number" min="0" value={form[key]} onChange={e => setForm(f => ({...f, [key]: e.target.value}))}/></label>)}
            </div>

            <h3 className="offering-section">Eligible groups</h3>
            {form.groups.map((g, i) => <div className="offering-row groups-row" key={i}>
              <label className="form-field"><span>Major</span>
                <select value={g.major} onChange={e => setGroup(i, {major: e.target.value})}>{MAJORS.map(m => <option key={m}>{m}</option>)}</select></label>
              <label className="form-field"><span>Semester</span>
                <select value={g.semester} onChange={e => setGroup(i, {semester: e.target.value})}>{SEMESTERS.map(x => <option key={x}>{x}</option>)}</select></label>
              <button type="button" className="quiet-button row-remove" disabled={form.groups.length === 1}
                onClick={() => setForm(f => ({...f, groups: f.groups.filter((_, idx) => idx !== i)}))}>Remove</button>
            </div>)}
            <button type="button" className="quiet-button" onClick={() => setForm(f => ({...f, groups: [...f.groups, {major: 'CSEN', semester: '1'}]}))}>+ Add group</button>

            <h3 className="offering-section">Instructors</h3>
            {instructorError
              ? <p className="muted">The instructor list could not be loaded ({instructorError}), so instructors are left unchanged.</p>
              : <>
                  <label className="form-field"><span>Add an instructor</span>
                    <select value="" onChange={e => e.target.value && setForm(f => ({...f, instructors: [...f.instructors, e.target.value]}))}>
                      <option value="">{available.length ? 'Choose an instructor' : 'Loading…'}</option>
                      {available.filter(x => !form.instructors.includes(x.id)).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select></label>
                  {form.instructors.length > 0 && <div className="chip-list">{form.instructors.map(id =>
                    <span className="chip" key={id}>{nameOf(id)}<button type="button" aria-label={`Remove ${nameOf(id)}`}
                      onClick={() => setForm(f => ({...f, instructors: f.instructors.filter(x => x !== id)}))}>×</button></span>)}</div>}
                </>}

            <button className="action-submit" disabled={detailsBusy}>{detailsBusy ? 'Please wait…' : 'Save changes'}</button>
          </form>
          {detailsMsg && <section className="result-panel"><Notice msg={detailsMsg}/></section>}
        </article>

        <article className="action-card">
          <div className="action-card-head"><div className="action-symbol">＋</div>
            <div><h2>Slots</h2><p>Change a slot and save it on its own. Capacity and lecture group apply to every meeting of the same group.</p></div></div>
          {sortedSlots(offering.slots).map(s =>
            <SlotRow key={`${s.id}|${s.day}|${s.startTime}|${s.endTime}|${s.room}|${s.maxCapacity}|${s.parentGroup ?? ''}`}
              slot={s} msg={slotMsgs[s.id]} busy={savingSlot === s.id} onSave={saveSlot}/>)}
          {!offering.slots.length && <p className="muted">This offering has no slots yet.</p>}
        </article>

        <article className="action-card">
          <div className="action-card-head"><div className="action-symbol">＋</div>
            <div><h2>Add a slot</h2><p>Add a lecture, tutorial or lab meeting to this offering.</p></div></div>
          <form onSubmit={addSlot}>
            <div className="offering-row slots-row">
              <label className="form-field"><span>Type</span>
                <select value={newSlot.type} onChange={e => setNewSlot(s => ({...s, type: e.target.value, room: '', parentGroup: ''}))}>{TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
              <label className="form-field"><span>Group no.</span>
                <input type="number" min="1" required value={newSlot.groupNumber} onChange={e => setNewSlot(s => ({...s, groupNumber: e.target.value}))}/></label>
              <label className="form-field"><span>Lecture group</span>
                <input type="number" min="1" disabled={newSlot.type === 'lecture'} required={newSlot.type !== 'lecture'} placeholder={newSlot.type === 'lecture' ? '—' : 'Parent'} value={newSlot.parentGroup} onChange={e => setNewSlot(s => ({...s, parentGroup: e.target.value}))}/></label>
              <label className="form-field"><span>Day</span>
                <select value={newSlot.day} onChange={e => setNewSlot(s => ({...s, day: e.target.value}))}>{DAYS.map(d => <option key={d}>{d}</option>)}</select></label>
              <label className="form-field"><span>Start</span>
                <input type="time" required value={newSlot.startTime} onChange={e => setNewSlot(s => ({...s, startTime: e.target.value, endTime: plus90(e.target.value) || s.endTime}))}/></label>
              <label className="form-field"><span>End</span>
                <input type="time" required value={newSlot.endTime} onChange={e => setNewSlot(s => ({...s, endTime: e.target.value}))}/></label>
              <label className="form-field"><span>Room</span><RoomField type={newSlot.type} value={newSlot.room} onChange={room => setNewSlot(s => ({...s, room}))}/></label>
              <label className="form-field"><span>Capacity</span>
                <input type="number" min="1" required value={newSlot.maxCapacity} onChange={e => setNewSlot(s => ({...s, maxCapacity: e.target.value}))}/></label>
              <div className="form-field"><span>Assigned students</span><b className="slot-label">0</b></div>
              <div className="form-field"><span>Remaining capacity</span><b className="slot-label">{Number(newSlot.maxCapacity) || '-'}</b></div>
            </div>
            <button className="action-submit" disabled={addBusy}>{addBusy ? 'Please wait…' : 'Add slot'}</button>
          </form>
          {addMsg && <section className="result-panel"><Notice msg={addMsg}/></section>}
        </article>
      </>}
    </div>
  </section>;
}

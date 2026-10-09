import {useEffect, useRef, useState} from 'react';

const TYPE_ORDER = {lecture: 0, tutorial: 1, lab: 2};
const DAY_ORDER = {Saturday: 0, Sunday: 1, Monday: 2, Tuesday: 3, Wednesday: 4, Thursday: 5};
const cap = value => String(value || '').replace(/^\w/, c => c.toUpperCase());

const offeringLabel = o => `${o.courseCode || 'Course'} — ${o.academicYear} ${o.term} (${o.status})`;

function sortedSlots(slots) {
  return [...(slots || [])].sort((a, b) =>
    (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) ||
    a.groupNumber - b.groupNumber ||
    (DAY_ORDER[a.day] ?? 9) - (DAY_ORDER[b.day] ?? 9) ||
    String(a.startTime).localeCompare(String(b.startTime)));
}

// A slot with students assigned cannot be deleted, so it is shown but cannot be picked.
const slotLabel = s =>
  `${cap(s.type)} group ${s.groupNumber} — ${s.day} ${s.startTime}–${s.endTime} · ${s.room}` +
  (s.assignedCount > 0 ? ` — ${s.assignedCount} student${s.assignedCount === 1 ? '' : 's'} assigned, can’t be deleted` : '');

function Notice({msg}) {
  if (!msg) return null;
  return <section className="result-panel" aria-live="polite">
    {msg.ok
      ? <div className="notice success-notice"><span className="notice-icon">✓</span><div><b>{msg.message}</b>{msg.warnings?.map(w => <p key={w}>{w}</p>)}</div></div>
      : <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>We couldn’t complete that request</b><p>{msg.message}</p></div></div>}
  </section>;
}

export default function DeleteOfferingPage({base, token}) {
  const [offerings, setOfferings] = useState(null);
  const [listError, setListError] = useState('');

  // card 1: delete a whole offering
  const [offeringId, setOfferingId] = useState('');
  const [offeringBusy, setOfferingBusy] = useState(false);
  const [offeringMsg, setOfferingMsg] = useState(null);

  // card 2: delete one slot
  const [slotOfferingId, setSlotOfferingId] = useState('');
  const [slotId, setSlotId] = useState('');
  const [slotBusy, setSlotBusy] = useState(false);
  const [slotMsg, setSlotMsg] = useState(null);
  const current = useRef('');

  const api = path => `${base.replace(/\/$/, '')}${path}`;
  const authHeaders = token ? {Authorization: `Bearer ${token}`} : {};

  async function call(method, path) {
    const response = await fetch(api(path), {method, headers: authHeaders});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.message || data.error || 'Please try again.');
    return data;
  }

  useEffect(() => {
    call('GET', '/api/offerings').then(d => setOfferings(d.offerings || [])).catch(e => setListError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, token]);

  const byId = id => (offerings || []).find(o => o.id === id);
  const replaceOffering = o => setOfferings(list => (list || []).map(x => (x.id === o.id ? o : x)));
  const slotOffering = byId(slotOfferingId);

  async function chooseSlotOffering(id) {
    current.current = id;
    setSlotOfferingId(id); setSlotId(''); setSlotMsg(null);
    if (!id) return;
    try {
      const data = await call('GET', `/api/offerings/${encodeURIComponent(id)}`);
      if (current.current === id && data.offering) replaceOffering(data.offering); // fresh slot list
    } catch { /* keep the list from the page load */ }
  }

  async function deleteOffering(event) {
    event.preventDefault();
    const target = byId(offeringId);
    if (!target) return setOfferingMsg({ok: false, message: 'Please choose an offering.'});
    if (!window.confirm(`Delete ${offeringLabel(target)}? This change may not be reversible.`)) return;
    setOfferingBusy(true); setOfferingMsg(null);
    try {
      await call('DELETE', `/api/offerings/${encodeURIComponent(target.id)}`);
      setOfferings(list => list.filter(o => o.id !== target.id));
      if (slotOfferingId === target.id) { setSlotOfferingId(''); setSlotId(''); }
      setOfferingId('');
      setOfferingMsg({ok: true, message: `Deleted ${offeringLabel(target)}.`});
    } catch (err) {
      setOfferingMsg({ok: false, message: err.message});
    } finally {
      setOfferingBusy(false);
    }
  }

  async function deleteSlot(event) {
    event.preventDefault();
    const slot = slotOffering?.slots.find(s => s.id === slotId);
    if (!slotOffering || !slot) return setSlotMsg({ok: false, message: 'Please choose an offering and a slot.'});
    if (!window.confirm(`Delete ${slotLabel(slot)} from ${offeringLabel(slotOffering)}? This change may not be reversible.`)) return;
    setSlotBusy(true); setSlotMsg(null);
    try {
      const data = await call('DELETE', `/api/offerings/${encodeURIComponent(slotOffering.id)}/slots/${encodeURIComponent(slot.id)}`);
      if (data.offering) replaceOffering(data.offering);
      setSlotId('');
      setSlotMsg({ok: true, message: 'Slot deleted.', warnings: data.warnings});
    } catch (err) {
      setSlotMsg({ok: false, message: err.message});
    } finally {
      setSlotBusy(false);
    }
  }

  const placeholder = offerings ? 'Choose an offering' : listError ? 'Could not load offerings' : 'Loading…';
  const offeringOptions = (offerings || []).map(o => <option key={o.id} value={o.id}>{offeringLabel(o)}</option>);

  return <section className="feature-view">
    <div className="feature-view-head"><div>
      <div className="breadcrumb">University services <span>›</span> Delete offering or slot</div>
      <h1>Delete offering or slot</h1>
      <p>Manage and review your university information.</p>
    </div></div>

    {listError && <Notice msg={{ok: false, message: listError}}/>}

    <div className="action-stack">
      <article className="action-card">
        <div className="action-card-head"><div className="action-symbol">−</div>
          <div><h2>Delete the offering of a course in one academic year and term</h2>
            <p>Delete a whole offering with all of its slots.</p></div></div>
        <form onSubmit={deleteOffering}>
          <div className="field-grid">
            <label className="form-field span-2"><span>Offering<i className="required-mark">Required</i></span>
              <select value={offeringId} onChange={e => { setOfferingId(e.target.value); setOfferingMsg(null); }}>
                <option value="">{placeholder}</option>{offeringOptions}
              </select></label>
          </div>
          <button className="action-submit danger-button" disabled={offeringBusy || !offeringId}>{offeringBusy ? 'Please wait…' : 'Remove'}</button>
        </form>
        <Notice msg={offeringMsg}/>
      </article>

      <article className="action-card">
        <div className="action-card-head"><div className="action-symbol">−</div>
          <div><h2>Delete a slot of a course offering</h2>
            <p>Choose the offering, then the slot to remove.</p></div></div>
        <form onSubmit={deleteSlot}>
          <div className="field-grid">
            <label className="form-field"><span>Offering<i className="required-mark">Required</i></span>
              <select value={slotOfferingId} onChange={e => chooseSlotOffering(e.target.value)}>
                <option value="">{placeholder}</option>{offeringOptions}
              </select></label>
            <label className="form-field"><span>Slot<i className="required-mark">Required</i></span>
              <select value={slotId} disabled={!slotOffering} onChange={e => { setSlotId(e.target.value); setSlotMsg(null); }}>
                <option value="">{!slotOffering ? 'Choose an offering first' : slotOffering.slots.length ? 'Choose a slot' : 'This offering has no slots'}</option>
                {sortedSlots(slotOffering?.slots).map(s =>
                  <option key={s.id} value={s.id} disabled={s.assignedCount > 0}>{slotLabel(s)}</option>)}
              </select></label>
          </div>
          <button className="action-submit danger-button" disabled={slotBusy || !slotId}>{slotBusy ? 'Please wait…' : 'Remove'}</button>
        </form>
        <Notice msg={slotMsg}/>
      </article>
    </div>
  </section>;
}
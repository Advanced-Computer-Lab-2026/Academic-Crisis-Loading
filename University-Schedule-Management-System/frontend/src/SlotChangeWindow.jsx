import { useEffect, useId, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorToast from './ErrorToast.jsx';
import { Icon } from './CourseHubParts.jsx';
import './course-editor.css';
import './slot-change.css';

const MAX_NOTE = 500;
const capitalise = value => String(value || '').replace(/^./, character => character.toUpperCase());

export async function submitSlotChange({ base, headers, session, preferenceNote }) {
  const response = await fetch(`${base.replace(/\/$/, '')}/api/schedule-changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      courseCode: session.courseCode,
      componentType: String(session.type || '').trim().toLowerCase(),
      groupNumber: Number(session.groupNumber),
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      room: session.room || '',
      preferenceNote
    })
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.message || 'Could not submit your slot-change request.');
  return body;
}

// One weekly slot: day, time and room, in the colour of its type on the timetable.
export function SlotCard({ title, course, type, group, slot = {}, approved }) {
  return <article className={`sc-slot${approved ? ' is-approved' : ''}`} data-type={String(type || '').toLowerCase()}>
    {title && <span className="sc-slot-title">{title}</span>}
    {course && <b className="sc-slot-course">{course}</b>}
    <div className="sc-slot-tags">{type && <span>{capitalise(type)}</span>}<span>Group {group || '—'}</span></div>
    <ul>
      <li><Icon name="calendar" size={17}/>{slot.day || '—'}</li>
      <li><Icon name="clock" size={17}/>{slot.startTime && slot.endTime ? `${slot.startTime}–${slot.endTime}` : 'Time unavailable'}</li>
      {slot.room && <li><Icon name="pin" size={17}/>{slot.room}</li>}
    </ul>
  </article>;
}

// Opened by a slot of My schedule.
export default function SlotChangeWindow({ base, token, session, info, onClose, onSubmitted }) {
  const ref = useRef(null);
  const titleId = useId();
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const blocked = info && !info.eligible ? info.message || 'Requests are not currently available.' : '';

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  async function send() {
    setConfirming(false);
    setBusy(true);
    try {
      const body = await submitSlotChange({ base, headers: token ? { Authorization: `Bearer ${token}` } : {}, session, preferenceNote: note });
      onSubmitted(body.message || 'Your slot-change request was submitted successfully.');
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return <>
    <dialog ref={ref} className="ed-dialog sc-window" aria-labelledby={titleId} onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); if (!busy) onClose(); }}>
      <header className="ed-head">
        <span className="ed-head-icon"><Icon name="swap" size={24}/></span>
        <div><span>Schedule review</span><h2 id={titleId}>Request a slot change</h2></div>
        <button type="button" className="frd-close" aria-label="Close request form" disabled={busy} onClick={onClose}><Icon name="close" size={20}/></button>
      </header>
      <form className="sc-form" onSubmit={event => { event.preventDefault(); if (info?.eligible && !busy) setConfirming(true); }}>
        <div className="sc-body">
          <SlotCard course={[session.courseCode, session.courseName].filter(Boolean).join(' · ')} type={session.type} group={session.groupNumber} slot={session}/>
          {blocked ? <p className="sc-blocked" role="status"><Icon name="alert" size={19}/>{blocked}</p> : <label className="sc-note">
            <span>Preference note <small>Optional</small></span>
            <textarea rows={4} maxLength={MAX_NOTE} disabled={busy} value={note} onChange={event => setNote(event.target.value)} placeholder="For example: I prefer another group or a different day."/>
            <small className="sc-count">{note.length}/{MAX_NOTE} characters</small>
          </label>}
        </div>
        <div className="sc-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={busy || !info?.eligible}>{busy ? 'Submitting…' : 'Submit request'}</button>
        </div>
      </form>
    </dialog>
    {confirming && <AccountStatusConfirmation message="Are you sure you want to submit this slot-change request?" dismissLabel="Close slot-change confirmation" onCancel={() => setConfirming(false)} onConfirm={send}/>}
    {error && <ErrorToast message={error} onDismiss={() => setError('')} dismissLabel="Dismiss slot-change error"/>}
  </>;
}

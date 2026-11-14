import { useRef, useState } from 'react';
import { slotPatch } from './UpdateOfferingPage.jsx';
import OfferingMeetingFields from './OfferingMeetingFields.jsx';
import { emptyMeeting, meetingBody } from './offeringUi.js';

export default function OfferingSlotForm({ slot, busy, error, onChange, onCancel, onRequestSave }) {
  const [draft, setDraft] = useState(() => slot ? { ...slot, parentGroup: slot.parentGroup ?? '' } : emptyMeeting());
  const [validation, setValidation] = useState('');
  const [attempted, setAttempted] = useState(false);
  const ref = useRef(null);
  function submit(event) {
    event.preventDefault(); if (busy) return;
    setAttempted(true);
    const invalid = ref.current.querySelector('input:invalid,select:invalid,textarea:invalid');
    if (invalid) { setValidation('Complete the required fields and check the highlighted values.'); invalid.focus(); return; }
    if (draft.startTime >= draft.endTime) { setValidation('The meeting must end after its start time.'); return; }
    const payload = slot ? slotPatch(slot, draft) : meetingBody(draft);
    if (!Object.keys(payload).length) { setValidation('There are no changes to save.'); return; }
    onRequestSave(payload);
  }
  return <form className={`offering-slot-form${attempted ? ' offering-attempted' : ''}`} ref={ref} noValidate onSubmit={submit}><fieldset className="catalogue-form-fields" disabled={busy}><legend className="header-sr-only">Meeting details</legend><OfferingMeetingFields existing={Boolean(slot)} meeting={draft} onChange={patch => { setDraft(current => ({ ...current, ...patch })); setValidation(''); onChange?.(); }}/></fieldset>
    {(validation || error) && <div className="notice error-notice offering-form-error" role="alert">{validation || error}</div>}<div className="catalogue-form-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button><button type="submit" className="primary-button" disabled={busy || Boolean(slot && !Object.keys(slotPatch(slot, draft)).length)}>{busy ? 'Saving…' : slot ? 'Save meeting' : 'Add meeting'}</button></div>
  </form>;
}

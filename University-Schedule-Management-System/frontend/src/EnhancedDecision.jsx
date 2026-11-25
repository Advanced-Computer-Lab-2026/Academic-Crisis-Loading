import { useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { FieldError } from './Enhanced.jsx';

/* Decision on a pending request, in the details of an enhanced list.
   approve / reject: [value, button label, question]. A response note is required to reject.
   onDecide(decision, note) resolves to { ok, message, problems }. */
export default function EnhancedDecision({ title = 'Your decision', noteLabel, placeholder, missingNote, approve, reject, onDecide }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(0); // counts the attempts, so the message shakes every time
  const [asking, setAsking] = useState(null);
  const [failure, setFailure] = useState(null);

  function ask(choice) {
    if (choice === reject && !note.trim()) { setMissing(count => count + 1); return; }
    setMissing(0);
    setAsking(choice);
  }
  async function decide(choice) {
    setAsking(null);
    setBusy(true);
    const result = await onDecide(choice[0], note.trim());
    setBusy(false);
    if (!result.ok) setFailure(result);
  }

  return <section className="admin-directory-info-section eh-decision">
    <h3>{title}</h3>
    <label className="form-field">
      <span>{noteLabel}</span>
      <textarea rows={3} maxLength={1000} value={note} placeholder={placeholder} disabled={busy} aria-invalid={missing > 0 || undefined} onChange={event => { setNote(event.target.value); setMissing(0); }}/>
      {missing > 0 && <FieldError key={missing}>{missingNote}</FieldError>}
    </label>
    <div className="eh-decision-actions">
      <button type="button" className="eh-approve" disabled={busy} onClick={() => ask(approve)}>{busy ? 'Please wait…' : approve[1]}</button>
      <button type="button" className="eh-reject" disabled={busy} onClick={() => ask(reject)}>{reject[1]}</button>
    </div>
    {asking && <AccountStatusConfirmation message={asking[2]} dismissLabel="Close decision confirmation" onCancel={() => setAsking(null)} onConfirm={() => decide(asking)}/>}
    {failure && <ErrorDialog message={failure.message} onClose={() => setFailure(null)}>{failure.problems?.length > 0 && <ul>{failure.problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}</ErrorDialog>}
  </section>;
}

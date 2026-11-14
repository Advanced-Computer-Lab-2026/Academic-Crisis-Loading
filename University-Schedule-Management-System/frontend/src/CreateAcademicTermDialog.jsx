import { useEffect, useId, useRef } from 'react';
import AcademicTermForm from './AcademicTermForm.jsx';

export default function CreateAcademicTermDialog({ busy, error, onRequestSave, onClose, onChange }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  function keepFocus(event) {
    if (event.defaultPrevented || event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')].filter(control => control.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  return <dialog ref={dialogRef} className="academic-term-create-dialog" aria-labelledby={titleId}
    onKeyDown={keepFocus} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="academic-term-dialog-header">
      <div><span className="academic-term-kicker">Academic Terms</span><h2 id={titleId}>Create new academic term</h2></div>
      <button type="button" className="academic-term-dialog-close" aria-label="Close create academic term" disabled={busy} onClick={onClose}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div className="academic-term-dialog-body"><AcademicTermForm busy={busy} error={error} onRequestSave={onRequestSave} onCancel={onClose} onChange={onChange}/></div>
  </dialog>;
}

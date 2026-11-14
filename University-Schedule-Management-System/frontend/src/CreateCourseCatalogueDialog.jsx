import { useEffect, useId, useRef } from 'react';
import CourseCatalogueForm from './CourseCatalogueForm.jsx';

export default function CreateCourseCatalogueDialog({ courses, busy, error, onChange, onClose, onRequestSave }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    return () => { dialog.close(); if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus(); };
  }, []);

  function keepFocus(event) {
    if (event.defaultPrevented || event.key !== 'Tab') return;
    const controls = [...ref.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')].filter(control => control.getClientRects().length);
    const first = controls[0]; const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  return <dialog ref={ref} className="catalogue-create-dialog" aria-labelledby={id} onKeyDown={keepFocus} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="catalogue-dialog-header"><div><span className="catalogue-kicker">Course Catalogues</span><h2 id={id}>Add a new course catalogue</h2></div>
      <button type="button" className="catalogue-dialog-close" aria-label="Close add course catalogue" disabled={busy} onClick={onClose}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </header>
    <div className="catalogue-dialog-body"><CourseCatalogueForm courses={courses} busy={busy} error={error} onChange={onChange} onCancel={onClose} onRequestSave={onRequestSave}/></div>
  </dialog>;
}

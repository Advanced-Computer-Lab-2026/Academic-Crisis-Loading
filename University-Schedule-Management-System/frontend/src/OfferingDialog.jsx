import { useEffect, useId, useRef } from 'react';

export default function OfferingDialog({ title, busy, onClose, children, variant = '' }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    (dialog.querySelector('input:not([readonly]):not(:disabled),select:not(:disabled)') || dialog.querySelector('button'))?.focus();
    return () => { dialog.close(); if (previous?.isConnected && !previous.disabled) previous.focus(); };
  }, []);
  function keepFocus(event) {
    if (event.defaultPrevented || event.key !== 'Tab' || event.target.closest('dialog') !== ref.current) return;
    const controls = [...ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')].filter(control => control.getClientRects().length);
    const first = controls[0]; const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  return <dialog ref={ref} className={`catalogue-create-dialog offering-create-dialog ${variant}`} aria-labelledby={id} onKeyDown={keepFocus} onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="catalogue-dialog-header"><div><span className="catalogue-kicker">Course Offerings</span><h2 id={id}>{title}</h2></div><button type="button" className="catalogue-dialog-close" aria-label="Close offering window" disabled={busy} onClick={onClose}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
    <div className="catalogue-dialog-body">{children}</div>
  </dialog>;
}

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import './error-dialog.css';

// Error window in the middle of the page. It has no timer: it stays until the user closes it.
export default function ErrorDialog({ message, children, title = 'Something went wrong', onClose, closeLabel = 'OK', showCloseIcon = false }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  function onKeyDown(event) {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    if (event.key === 'Tab') { event.preventDefault(); (event.target === closeRef.current && dialogRef.current.querySelector('.error-dialog-details') || closeRef.current)?.focus(); }
  }

  return createPortal(<dialog ref={dialogRef} role="alertdialog" className="error-dialog" aria-labelledby={titleId} aria-describedby={messageId}
    onKeyDown={onKeyDown} onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    {showCloseIcon && <button type="button" className="error-dialog-x" aria-label="Close" onClick={onClose}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>}
    <span className="error-dialog-icon" aria-hidden="true">
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 7v6M12 17h.01" /></svg>
    </span>
    <h2 id={titleId}>{title}</h2>
    <p id={messageId}>{message}</p>
    {children && <div className="error-dialog-details" tabIndex={0}>{children}</div>}
    <button ref={closeRef} type="button" className="error-dialog-close" onClick={onClose}>{closeLabel}</button>
  </dialog>, document.body);
}

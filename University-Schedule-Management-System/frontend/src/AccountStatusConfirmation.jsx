import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import './workspace-feedback.css';

export default function AccountStatusConfirmation({ isActive, onConfirm, onCancel, message, dismissLabel = 'Close account confirmation', className = '' }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus();
    };
  }, []);

  function keepFocusInDialog(event) {
    event.stopPropagation();
    if (event.key !== 'Tab') return;
    const buttons = event.currentTarget.querySelectorAll('button');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Rendered at the end of the page, like ErrorDialog: no page layout around it can move it off the centre.
  return createPortal(<dialog ref={dialogRef} className={`sign-out-dialog account-status-confirmation ${className}`} aria-labelledby={titleId}
    onKeyDown={keepFocusInDialog} onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}>
    <button type="button" className="sign-out-close" aria-label={dismissLabel} onClick={onCancel}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    </button>
    <h2 id={titleId}>{message || `Are you sure you want to ${isActive ? 'activate' : 'deactivate'} this account?`}</h2>
    <div className="sign-out-actions">
      <button ref={cancelRef} type="button" className="secondary-button" onClick={onCancel}>No</button>
      <button type="button" className="primary-button" onClick={onConfirm}>Yes</button>
    </div>
  </dialog>, document.body);
}

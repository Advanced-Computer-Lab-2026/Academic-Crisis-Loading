import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './workspace-feedback.css';

const ConfirmClearContext = createContext({ requiresConfirmation: true, notifyCleared: () => {} });

export function ClearActionProvider({ children }) {
  const [notice, setNotice] = useState(null);
  const noticeId = useRef(0);
  const notifyCleared = useCallback(message => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, message });
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const value = { requiresConfirmation: true, notifyCleared };

  return <ConfirmClearContext.Provider value={value}>
    {children}
    {notice && <LoginSuccessToast key={notice.id} message={notice.message} dismissLabel="Dismiss clear confirmation" onDismiss={dismissNotice} />}
  </ConfirmClearContext.Provider>;
}

export function useClearFeedback() {
  return useContext(ConfirmClearContext).notifyCleared;
}

function ClearConfirmation({ onConfirm, onCancel }) {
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
    if (event.key !== 'Tab') return;
    event.stopPropagation();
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

  return createPortal(
    <dialog
      ref={dialogRef}
      className="sign-out-dialog clear-confirmation-dialog"
      aria-labelledby={titleId}
      onKeyDown={keepFocusInDialog}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}
    >
      <button type="button" className="sign-out-close" aria-label="Close clear confirmation" onClick={onCancel}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </button>
      <h2 id={titleId}>Are you sure you want to clear?</h2>
      <div className="sign-out-actions">
        <button ref={cancelRef} type="button" className="secondary-button" onClick={onCancel}>No</button>
        <button type="button" className="primary-button" onClick={onConfirm}>Yes</button>
      </div>
    </dialog>, document.body
  );
}

export default function ClearButton({ onClear, children, className = '', ...props }) {
  const { requiresConfirmation, notifyCleared } = useContext(ConfirmClearContext);
  const [confirming, setConfirming] = useState(false);

  function clearNow() {
    onClear();
    notifyCleared('Filters cleared');
  }

  return <>
    <button {...props} className={`clear-action ${className}`} type="button" onClick={() => requiresConfirmation ? setConfirming(true) : clearNow()}>{children || 'Clear'}</button>
    {confirming && <ClearConfirmation
      onCancel={() => setConfirming(false)}
      onConfirm={() => { setConfirming(false); clearNow(); }}
    />}
  </>;
}

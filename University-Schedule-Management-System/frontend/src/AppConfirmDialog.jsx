import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './workspace-feedback.css';
import './app-confirm.css';

/*
 * The app's confirmation window: close X, a question, short details and the
 * actions on the right (same layout as the sign-out confirmation).
 * points: [{ text, tone?: 'good' | 'warn' | 'bad' }] shown as a short checklist.
 * secondary: optional extra action shown between Cancel and the main one.
 */
export default function AppConfirmDialog({ title, lead, points = [], note, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, secondary, busy: busyProp = false, hideCancel = false, onConfirm, onClose }) {
  const ref = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();
  const [ownBusy, setOwnBusy] = useState(false);
  const busy = busyProp || ownBusy;

  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    if (!dialog.open) dialog.showModal();
    cancelRef.current?.focus();
    return () => { if (dialog.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);

  const act = fn => async () => { setOwnBusy(true); try { await fn?.(); } finally { setOwnBusy(false); } };

  return createPortal(
    <dialog ref={ref} className="sign-out-dialog app-confirm" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!busy) onClose?.(); }}>
      {onClose && <button type="button" className="sign-out-close" aria-label="Close" disabled={busy} onClick={onClose}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
      </button>}
      <h2 id={titleId}>{title}</h2>
      {(lead || points.length > 0 || note) && <div className="app-confirm-body">
        {lead && <p className="app-confirm-lead">{lead}</p>}
        {points.length > 0 && <ul className="app-confirm-list">
          {points.map((point, i) => <li key={i} className={point.tone ? `is-${point.tone}` : undefined}>
            <span className="app-confirm-dot" aria-hidden="true">
              {point.tone === 'bad' || point.tone === 'warn'
                ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 7v6M12 17h.01" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
                : <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </span>
            <span>{point.text}</span>
          </li>)}
        </ul>}
        {note && <p className="app-confirm-note">{note}</p>}
      </div>}
      <div className="sign-out-actions">
        {!hideCancel && <button ref={cancelRef} type="button" className="secondary-button" onClick={onClose} disabled={busy}>{cancelLabel}</button>}
        {secondary && <button ref={hideCancel ? cancelRef : undefined} type="button" className="secondary-button" disabled={busy} onClick={act(secondary.onClick)}>{secondary.label}</button>}
        <button type="button" className={`primary-button${danger ? ' app-confirm-danger' : ''}`} disabled={busy} onClick={act(onConfirm)}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>, document.body);
}

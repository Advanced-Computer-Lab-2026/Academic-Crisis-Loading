import { useEffect, useLayoutEffect, useRef } from 'react';
import './workspace-feedback.css';

const DURATION = 5000;

export default function ErrorToast({ message, children, onDismiss, dismissLabel = 'Dismiss error', className = '' }) {
  const ref = useRef(null);
  const dismissRef = useRef(onDismiss);

  useEffect(() => { dismissRef.current = onDismiss; }, [onDismiss]);
  useEffect(() => {
    const timer = window.setTimeout(() => dismissRef.current?.(), DURATION);
    return () => window.clearTimeout(timer);
  }, [message]);

  useLayoutEffect(() => {
    const toast = ref.current;
    toast.showPopover?.();
    return () => { if (toast.hidePopover && toast.matches(':popover-open')) toast.hidePopover(); };
  }, [message, children]);

  return <div ref={ref} popover="manual" className={`feedback-error-toast ${className}`} role="alert" style={{ '--toast-duration': '5000ms' }}>
    <span className="feedback-error-icon" aria-hidden="true">!</span>
    <div className="feedback-error-content"><strong>{message}</strong>{children}</div>
    <button type="button" className="feedback-error-dismiss" aria-label={dismissLabel} onClick={onDismiss}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>
    <div className="feedback-error-progress" aria-hidden="true"><span /></div>
  </div>;
}

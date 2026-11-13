import { useEffect } from 'react';
import './workspace-feedback.css';

const DURATION = 5000;

export default function LoginSuccessToast({ onDismiss, message = "You've successfully logged in", dismissLabel = 'Dismiss login notification' }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, DURATION);
    return () => window.clearTimeout(timer);
  }, [onDismiss, message]);

  return (
    <div className="login-success-toast" style={{ '--toast-duration': `${DURATION}ms` }}>
      <span className="login-success-icon" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="m6 12 4 4 8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <p role="status">{message}</p>
      <button type="button" className="login-success-dismiss" onClick={onDismiss} aria-label={dismissLabel}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      </button>
      <div className="login-success-progress" aria-hidden="true"><span /></div>
    </div>
  );
}

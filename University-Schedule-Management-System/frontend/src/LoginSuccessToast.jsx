import { useEffect, useLayoutEffect, useRef } from 'react';
import './workspace-feedback.css';

const DURATION = 5000;

export default function LoginSuccessToast({ onDismiss, message = "You've successfully logged in", dismissLabel = 'Dismiss login notification', topLayer = false }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const toast = ref.current;
    if (!topLayer || !toast.showPopover) return;
    const dialog = toast.closest('dialog');
    const positionToast = () => {
      if (dialog && !dialog.open) return;
      if (dialog) {
        const bounds = dialog.getBoundingClientRect();
        toast.style.right = `${Math.max(16, document.documentElement.clientWidth - bounds.right + 16)}px`;
        toast.style.bottom = `${Math.max(16, window.innerHeight - bounds.bottom + 16)}px`;
        toast.style.maxWidth = `${Math.max(0, bounds.width - 32)}px`;
      }
      if (!toast.matches(':popover-open')) toast.showPopover();
    };
    const observer = dialog ? new ResizeObserver(positionToast) : null;
    observer?.observe(dialog);
    window.addEventListener('resize', positionToast);
    positionToast();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', positionToast);
      if (toast.matches(':popover-open')) toast.hidePopover();
      toast.style.removeProperty('right');
      toast.style.removeProperty('bottom');
      toast.style.removeProperty('max-width');
    };
  }, [topLayer, message]);

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, DURATION);
    return () => window.clearTimeout(timer);
  }, [onDismiss, message]);

  return (
    <div ref={ref} popover={topLayer ? 'manual' : undefined} className={`login-success-toast${topLayer ? ' is-top-layer' : ''}`} style={{ '--toast-duration': `${DURATION}ms` }}>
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

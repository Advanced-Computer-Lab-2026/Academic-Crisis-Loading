import { useState } from 'react';

/* =====================================================================
   Login UI kit – split-screen layout, icon inputs, password field.
   Used by App.jsx for both "Sign in" and "Reset password".
   ===================================================================== */

const paths = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="3" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l3 3M14 9l2 2" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 7.5C3.8 9.3 2 12 2 12s3.5 7 10 7c1.7 0 3.2-.4 4.5-1M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2" /></>,
  swap: <><path d="M7 7h12l-3-3M17 17H5l3 3" /></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="3" /><path d="M3 9h18M17 13h4v4h-4a2 2 0 0 1 0-4Z" /></>,
  shield: <><path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>,
};

export function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
  );
}

/* Input with a leading icon. `inputRef` is forwarded so existing focus logic keeps working. */
export function IconInput({ icon = 'mail', inputRef, ...props }) {
  return (
    <span className="input-wrap">
      <span className="input-icon"><Icon name={icon} size={18} /></span>
      <input ref={inputRef} {...props} />
    </span>
  );
}

/* Password input with show/hide and a Caps Lock hint. */
export function PasswordInput({ inputRef, ...props }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const track = (e) => setCaps(!!e.getModifierState?.('CapsLock'));
  return (
    <>
      <span className="input-wrap">
        <span className="input-icon"><Icon name="lock" size={18} /></span>
        <input ref={inputRef} {...props} type={show ? 'text' : 'password'} onKeyUp={track} onKeyDown={track} onBlur={() => setCaps(false)} />
        <button type="button" className="input-toggle" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
          onClick={() => setShow((s) => !s)}>
          <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
        </button>
      </span>
      {caps && <small className="caps-warn" role="status">Caps Lock is on</small>}
    </>
  );
}

const FEATURES = [
  ['calendar', 'Set your schedule preferences', 'Rank the slots you want before the advising deadline.'],
  ['swap', 'Request a slot change', 'Send a request and follow the decision from your advisor or coordinator.'],
  ['wallet', 'Extra hours and payments', 'See approved hours, what you owe and your wallet balance.'],
];

export function LoginShell({ children, toast }) {
  return (
    <div className="login-shell">
      {toast}
      <aside className="login-hero" aria-hidden="false">
        <div className="login-hero-inner">
          <div className="hero-brand"><span>US</span><div><b>University Schedule</b><small>Management System</small></div></div>

          <div className="hero-copy">
            <span className="hero-kicker">GERMAN UNIVERSITY IN CAIRO</span>
            <h2>Less clashing,<br />More planning.</h2>
            <p>Plan schedules, follow requests and stay on top of deadlines — whether you are a student, advisor, coordinator or administrator.</p>
          </div>

          <ul className="hero-features">
            {FEATURES.map(([icon, title, text]) => (
              <li key={title}>
                <span className="hero-feature-icon"><Icon name={icon} size={20} /></span>
                <div><b>{title}</b><small>{text}</small></div>
              </li>
            ))}
          </ul>
        </div>
        <span className="hero-orb hero-orb-a" /><span className="hero-orb hero-orb-b" />
      </aside>

      <main className="login-panel">
        <div className="login-box">
          <div className="logo login-logo-mobile"><span>US</span><div><b>University Schedule</b><small>Management System</small></div></div>
          {children}
          <p className="login-secure"><Icon name="shield" size={15} /> Secure sign-in · your session ends when you close the browser</p>
        </div>
        <footer className="login-footer">© {new Date().getFullYear()} University Schedule Management</footer>
      </main>
    </div>
  );
}

export default LoginShell;
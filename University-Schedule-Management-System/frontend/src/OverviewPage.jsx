import { useEffect, useState } from 'react';
import { roleNames } from './features.js';
import './workspace-feedback.css';

function ShortcutIcon({ title }) {
  let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
  if (/notification/i.test(title)) path = <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>;
  else if (/wallet|payment|financial|credit|extra.hours/i.test(title)) path = <><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M17 13h4v4h-4a2 2 0 0 1 0-4Z"/></>;
  else if (/schedule|calendar|slot|preference|term/i.test(title)) path = <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/></>;
  else if (/student|advisor|advising|account/i.test(title)) path = <><circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-4-5.65"/></>;
  else if (/course|offering|catalogue/i.test(title)) path = <><path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/></>;
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
}

export default function OverviewPage({ user, role, features, onNavigate, base, token }) {
  const [profileSummary, setProfileSummary] = useState(null);
  const [profileState, setProfileState] = useState('loading');

  useEffect(() => {
    const controller = new AbortController();
    setProfileSummary(null);
    setProfileState('loading');
    async function loadSummary() {
      try {
        const response = await fetch(`${base}/api/auth/profile`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal
        });
        if (!response.ok) throw new Error('Profile unavailable');
        const data = await response.json();
        if (controller.signal.aborted) return;
        setProfileSummary({ isActive: data.isActive, faculty: data.faculty });
        setProfileState('ready');
      } catch {
        if (!controller.signal.aborted) setProfileState('error');
      }
    }
    loadSummary();
    return () => controller.abort();
  }, [base, token]);

  const name = user.fullName || user.name || 'Your account';
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const accountType = roleNames[role] || 'University account';
  const isActive = profileSummary?.isActive ?? user.isActive;
  const missingDetail = profileState === 'loading' ? 'Loading…' : profileState === 'error' ? 'Unavailable' : 'Not provided';
  const accountStatus = isActive === true ? 'Active' : isActive === false ? 'Deactivated' : missingDetail;
  const faculty = profileSummary?.faculty ?? user.faculty;
  const hasSubmittedPlansPage = features.some(item => String(item.id) === '110');
  const seen = new Set();
  const shortcuts = features.filter(item => {
    const id = String(item.id);
    if (id === '4' || seen.has(id) || ['unavailable', 'indirect'].includes(item.status)) return false;
    // Prefer the existing graduation-plan page over its duplicate legacy listing.
    if (role === 'coordinator' && id === '103' && hasSubmittedPlansPage) return false;
    seen.add(id);
    return true;
  });

  return (
    <section className="overview-page" aria-labelledby="overview-title">
      <header className="overview-heading">
        <div className="eyebrow">YOUR WORKSPACE</div>
        <h1 id="overview-title">Welcome, {name}</h1>
        <p>Your profile and university services, in one place.</p>
      </header>

      <div className="overview-columns">
        <article className="overview-profile-card" aria-labelledby="overview-profile-title">
          <div className="overview-profile-banner">
            <span className="overview-avatar" aria-hidden="true">{initials}</span>
            <div className="overview-profile-identity">
              <span className="overview-profile-kicker">MY ACCOUNT</span>
              <h2 id="overview-profile-title" title={name}>{name}</h2>
              <span className="overview-role" title={accountType}>{accountType}</span>
            </div>
            <button type="button" className="overview-profile-link" onClick={() => onNavigate('profile')}>
              Go to profile
            </button>
          </div>
          <dl className="overview-profile-details" aria-busy={profileState === 'loading'}>
            <div><dt>Email address</dt><dd>{user.email || 'Not provided'}</dd></div>
            <div><dt>Account type</dt><dd>{accountType}</dd></div>
            {user.studentId && <div><dt>Student ID</dt><dd>{user.studentId}</dd></div>}
            <div><dt>Account status</dt><dd><span className={`overview-account-status${isActive === true ? ' active' : isActive === false ? ' inactive' : ''}`}>{accountStatus}</span></dd></div>
            <div><dt>Faculty</dt><dd>{faculty || missingDetail}</dd></div>
          </dl>
        </article>

        <section className="overview-services" aria-labelledby="overview-services-title">
          <header className="overview-services-heading">
            <div>
              <h2 id="overview-services-title">Service shortcuts</h2>
              <p>Quick access to the services available to you.</p>
            </div>
            <span className="overview-shortcut-count">{shortcuts.length}</span>
          </header>
          {shortcuts.length ? (
            <div className="overview-shortcuts-grid">
              {shortcuts.map(item => (
                <button type="button" className="overview-shortcut" key={String(item.id)} onClick={() => onNavigate(String(item.id))}>
                  <span className="overview-shortcut-icon"><ShortcutIcon title={item.title}/></span>
                  <span className="overview-shortcut-arrow" aria-hidden="true">↗</span>
                  <b>{item.title}</b>
                </button>
              ))}
            </div>
          ) : <p className="overview-services-empty">No services are available for this account.</p>}
        </section>
      </div>
    </section>
  );
}

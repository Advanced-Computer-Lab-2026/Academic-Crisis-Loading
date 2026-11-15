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


const CATEGORIES = [
  ['schedule', 'Schedule & requests', /schedule|calendar|slot|timetable|swap|preference|term|sync/i],
  ['courses', 'Courses & academics', /course|offering|catalogue|mandatory|exit exam|graduation|transcript|history|registered/i],
  ['people', 'People & accounts', /student|advisor|advising|account|profile|membership|assign/i],
  ['finance', 'Hours & payments', /wallet|payment|financial|credit|extra.hours|receipt/i],
  ['updates', 'Updates', /notification|pending|removal|request/i],
];
const categoryOf = (title) => (CATEGORIES.find(([, , re]) => re.test(title)) || ['other', 'More services'])[0];
const categoryLabel = (key) => (CATEGORIES.find(([k]) => k === key) || [key, 'More services'])[1];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function StatIcon({ d }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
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

  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const visible = q ? shortcuts.filter(item => item.title.toLowerCase().includes(q)) : shortcuts;
  const groups = [];
  visible.forEach(item => {
    const key = categoryOf(item.title);
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, label: categoryLabel(key), items: [] }; groups.push(g); }
    g.items.push(item);
  });
  const order = [...CATEGORIES.map(([k]) => k), 'other'];
  groups.sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key));
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const firstName = name.trim().split(/\s+/)[0];

  return (
    <section className="overview-page ws-home" aria-labelledby="overview-title">
      <header className="ws-hero">
        <div className="ws-hero-text">
          <span className="ws-hero-date">{today}</span>
          <h1 id="overview-title">{greeting()}, {firstName}</h1>
          <p>Here is your workspace. Pick a service below or search for what you need.</p>
          <div className="ws-hero-chips">
            <span className="ws-role-chip">{accountType}</span>
          </div>
        </div>
        <button type="button" className="ws-hero-profile" onClick={() => onNavigate('profile')} aria-label="Go to profile">
          <span className="ws-hero-avatar" aria-hidden="true">{initials}</span>
          <span><b>{name}</b><small>View profile ›</small></span>
        </button>
        <span className="ws-hero-orb ws-hero-orb-a" aria-hidden="true" /><span className="ws-hero-orb ws-hero-orb-b" aria-hidden="true" />
      </header>

      <div className="ws-stats" aria-busy={profileState === 'loading'}>
        <div className="ws-stat" data-tone="primary"><span className="ws-stat-icon"><StatIcon d={<><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>} /></span><div><small>Services available</small><b>{shortcuts.length}</b></div></div>
        <div className="ws-stat" data-tone="secondary"><span className="ws-stat-icon"><StatIcon d={<><path d="m3 9 9-5 9 5-9 5-9-5Z" /><path d="M7 11.5V16c0 1.5 2.2 3 5 3s5-1.5 5-3v-4.5" /></>} /></span><div><small>Faculty</small><b>{faculty || missingDetail}</b></div></div>
        <div className="ws-stat" data-tone="tertiary"><span className="ws-stat-icon"><StatIcon d={<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>} /></span><div><small>{user.studentId ? 'Student ID' : 'Account type'}</small><b>{user.studentId || accountType}</b></div></div>
        <div className="ws-stat" data-tone={isActive === false ? 'error' : 'success'}><span className="ws-stat-icon"><StatIcon d={<><path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>} /></span><div><small>Account status</small><b>{accountStatus}</b></div></div>
      </div>

      <section className="ws-services" aria-labelledby="overview-services-title">
        <header className="ws-services-head">
          <div><h2 id="overview-services-title">Service shortcuts</h2><p aria-live="polite">{q ? `Showing ${visible.length} of ${shortcuts.length} services` : `${shortcuts.length} services for your account`}</p></div>
          <div className="sbar ws-search">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="text" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search services" aria-label="Search services" autoComplete="off" />
            {query && <button type="button" className="ws-clear" onClick={() => setQuery('')}>Clear</button>}
          </div>
        </header>

        {groups.length ? groups.map(group => (
          <div className="ws-group" key={group.key} data-cat={group.key}>
            <h3><i aria-hidden="true" />{group.label}<em>{group.items.length}</em></h3>
            <div className="ws-grid">
              {group.items.map(item => (
                <button type="button" className="ws-card" key={String(item.id)} data-cat={group.key} onClick={() => onNavigate(String(item.id))}>
                  <span className="ws-card-icon"><ShortcutIcon title={item.title}/></span>
                  <b>{item.title}</b>
                  <span className="ws-card-arrow" aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          </div>
        )) : <p className="overview-services-empty ws-empty">{q ? 'No services match your search. Try a different word.' : 'No services are available for this account.'}</p>}
      </section>
    </section>
  );
}
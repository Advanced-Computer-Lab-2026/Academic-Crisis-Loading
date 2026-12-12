import { useEffect, useState } from 'react';
import './workspace-feedback.css';
import { pageAddress } from './hubs.js';

// Related pages are grouped under dropdowns (rule: merge sidebar pages). 'My Schedule' stays first in Schedule.
const GROUPS = [
  // Advisor sidebar, in display order. Every group is one link (flat): its pages are tabs inside the page it opens (see HUBS in hubs.js).
  { key: 'advisor-students', label: 'Advising students', icon: 'people', flat: true, roles: ['advisor'], anchor: ['50'], ids: ['50', '54', '55'], titles: { 50: 'Advising students', 54: 'Academic history', 55: 'Transcripts' } },
  { key: 'advisor-scheduling', label: 'Scheduling', icon: 'calplus', flat: true, roles: ['advisor'], anchor: ['schedule-planner'], absorb: ['123', '58'], ids: ['31', 'schedule-planner'], titles: { 'schedule-planner': 'Schedule builder', 31: 'Student schedules' } },
  { key: 'advisor-requests', label: 'Requests & plans', icon: 'inbox', flat: true, roles: ['advisor'], anchor: ['103'], ids: ['103', '84', '63', 'advisee-graduation-plans', '110'], titles: { 103: 'Submit a request', 84: 'Extra-hours requests', 63: 'Slot change requests', 'advisee-graduation-plans': 'Graduation plans', 110: 'Submitted plans' } },
  { key: 'advisor-bachelor', label: 'Bachelor project', icon: 'cap', roles: ['advisor'], anchor: ['60'], ids: ['60'], titles: { 60: 'Bachelor project' } },
  // Coordinator sidebar, in display order (the Dashboard, a plain page, comes first). Flat groups are one link: their pages
  // are tabs inside the page it opens (see HUBS in hubs.js). Student directory and Financial Records are the Administrator's
  // pages; Bachelor project and Requests & plans follow the Advisor's.
  { key: 'advisors-coord', label: 'Advisor management', icon: 'userbadge', flat: true, roles: ['coordinator'], anchor: ['11'], ids: ['11'], titles: { 11: 'Student assignments' } },
  { key: 'student-directory', label: 'Student directory', icon: 'people', flat: true, roles: ['coordinator'], anchor: ['6'], absorb: ['10'], ids: ['6', '54', '55'], titles: { 6: 'All students', 54: 'Academic history', 55: 'Transcripts' } },
  { key: 'advising-students', label: 'Scheduling', icon: 'calplus', flat: true, roles: ['coordinator'], anchor: ['64'], absorb: ['61', '58'], ids: ['31', '64', '28', '30', '123'], titles: { 31: 'Student schedules', 64: 'Schedule builder', 28: 'Schedule templates', 30: 'Group assignment', 123: 'Schedule activity history' } },
  { key: 'requests-coord', label: 'Requests & plans', icon: 'inbox', flat: true, roles: ['coordinator'], anchor: ['84'], ids: ['63', '65', '109', '84', 'extra-hours-request-history', '111'], titles: { 63: 'Slot change requests', 65: 'Course removal requests', 109: 'Exit-exam requests', 84: 'Extra-hours requests', 'extra-hours-request-history': 'Extra-hours request history', 111: 'Graduation plans' } },
  { key: 'coordinator-bachelor', label: 'Bachelor project', icon: 'cap', roles: ['coordinator'], anchor: ['60'], ids: ['60'], titles: { 60: 'Bachelor project' } },
  { key: 'financial-coord', label: 'Financial Records', icon: 'wallet', roles: ['coordinator'], anchor: ['98'], ids: ['98'], titles: { 98: 'Financial Records' } },
  { key: 'student-directory-admin', label: 'Student directory', icon: 'people', roles: ['administrator'], anchor: ['6'], absorb: ['31', '66', '123'], ids: ['6'], titles: { 6: 'Student directory' } },
  { key: 'accounts-admin', label: "Accounts' Management", icon: 'usershield', roles: ['administrator'], anchor: ['10'], ids: ['10'] },
  { key: 'schedule', label: 'Schedule', icon: 'calendar', ids: ['31', '34', '119', '33', '57', '63', '61', '60', '65', '123'] },
  { key: 'people', label: 'People', icon: 'people', ids: ['6', '50', '103', 'advisee-graduation-plans', '83', '11', '15', '13', '10', '66'] },
  { key: 'academics', label: 'Academics', icon: 'cap', ids: ['54', '55', '56', 'accepted-graduation-plan', 'my-exit-exam-requests', '110', '111', '109', '112'] },
  { key: 'finance', label: 'Finance', icon: 'wallet', excludeRoles: ['coordinator'], ids: ['89', '90', '84', 'extra-hours-request-history', '98'] },
  { key: 'courses-admin', label: 'Courses & terms', icon: 'book', roles: ['administrator'], anchor: ['16'], absorb: ['19', '23', '128'], ids: ['16'], titles: { 16: 'Courses & terms' } },
  { key: 'courses', label: 'Courses & terms', icon: 'book', roles: ['administrator'], ids: ['16', '19', '23', '128', 'clubs'], icons: { clubs: 'clubbadge' } },
  { key: 'clubs-student', label: 'Clubs & activities', icon: 'clubbadge', roles: ['normal-student', 'advising-student'], anchor: ['clubs'], ids: ['clubs'] },
  { key: 'exam-scheduling', label: 'Exam scheduling', icon: 'exam', roles: ['coordinator', 'administrator'], anchor: ['exam-scheduling'], ids: ['exam-scheduling'] },
  { key: 'study-insights-admin', label: 'Study Planner insights', icon: 'insights', roles: ['administrator'], anchor: ['study-planner-insights'], ids: ['study-planner-insights'] },
  { key: 'study-planner-student', label: 'Study Planner', icon: 'studyroom', roles: ['normal-student', 'advising-student'], anchor: ['study-planner'], ids: ['study-planner'] }
];

// Groups of the advising student that are one link: their pages are the tabs of the page it opens.
const FLAT_GROUPS = { schedule: { label: 'Scheduling', flat: true }, academics: { label: 'Academic records', flat: true }, finance: { label: 'Finance', flat: true } };

// Pages the advising student finds in another group than the other roles.
const EXTRA_IDS = { academics: ['90'] };

const hidden = (item, role) => {
  const id = String(item.id);
  return id === '4' || id === '5' || id === '49' || (role === 'advisor' && ['51', '52', '53'].includes(id)) || (role === 'coordinator' && ['advising-students', '66', '83'].includes(id)) || (role === 'advisor' && ['61', '66', 'extra-hours-request-history'].includes(id))
    // Payments are shown in Finance -> Extra Hours records; the separate payment-history page is not listed.
    || id === 'extra-hours-payment-history';
};

// The group a page was last opened from, so a page shared by two groups (weekly schedule) keeps the right tabs.
let lastGroupKey = '';

// Sidebar structure: plain items first, then the dropdown groups (a group with one page is shown as a plain item).
export function buildNav(features, role) {
  const visible = features.filter(item => !hidden(item, role)).map(item => ['normal-student', 'advising-student'].includes(role) && String(item.id) === '33' ? { ...item, title: 'My registered courses' } : item);
  const find = id => visible.find(f => String(f.id) === id);
  const claimed = new Set();
  const groups = [];
  for (const g of GROUPS) {
    if (g.roles && !g.roles.includes(role)) continue;
    if (g.excludeRoles?.includes(role)) continue;
    if (g.anchor && !g.anchor.some(find)) continue;
    if (role === 'normal-student' && g.key === 'schedule') {
      const schedule = find('31');
      if (schedule) {
        claimed.add('31');
        claimed.add('34');
        groups.push({ ...g, items: [{ ...schedule, title: 'Scheduling' }] });
      }
      continue;
    }
    const share = g.share || [];
    const items = (role === 'advising-student' && EXTRA_IDS[g.key] ? [...g.ids, ...EXTRA_IDS[g.key]] : g.ids)
      .filter(id => !(['normal-student', 'advising-student'].includes(role) && g.key === 'schedule' && id === '33'))
      .filter(id => share.includes(id) || !claimed.has(id))
      .map(find).filter(Boolean)
      .map(f => ({
        ...f,
        ...(g.titles?.[f.id] ? { title: g.titles[f.id] } : {}),
        ...(g.icons?.[f.id] ? { icon: g.icons[f.id] } : {})
      }));
    items.forEach(f => claimed.add(String(f.id)));
    (g.absorb || []).forEach(id => claimed.add(id));
    if (items.length) groups.push({ ...g, ...(role === 'advising-student' ? FLAT_GROUPS[g.key] : null), items });
  }
  const plain = visible.filter(f => !claimed.has(String(f.id)));
  return [
    ...plain.map(item => ({ type: 'item', item })),
    ...groups.map(g => (g.items.length === 1 && !g.flat ? { type: 'item', item: g.items[0], icon: g.icons?.[String(g.items[0].id)] || g.icon } : { type: 'group', ...g }))
  ];
}

const PATHS = {
  home: <path d="m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2" /></>,
  swap: <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-4-5.65" /></>,
  cap: <path d="m2 9 10-5 10 5-10 5ZM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" />,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="3" /><path d="M3 9h18M17 13h4v4h-4a2 2 0 0 1 0-4Z" /></>,
  book: <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  doc: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  calplus: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M12 14v5M9.5 16.5h5" /></>,
  layers: <path d="m12 3 9 5-9 5-9-5ZM3 13l9 5 9-5" />,
  slot: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M9.5 14.5h5l-1.6-1.6M14.5 17.5h-5l1.6 1.6" /></>,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  plusdoc: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M12 12v6M9 15h6" /></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  history: <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />,
  chart: <path d="M4 20h16M7 20v-6M12 20V6M17 20v-9" />,
  inbox: <path d="m3 13 3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 13h5l1 3h6l1-3h5" />,
  userbadge: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1a6.5 6.5 0 0 1 13 0v1M16 11l2 2 4-4" /></>,
  usershield: <><circle cx="9.5" cy="7.5" r="3.8" /><path d="M2.5 20.5a7 7 0 0 1 8.6-6.8" /><path d="m17.2 12.2 4.3 1.6v3c0 2.6-1.8 4.3-4.3 5.2-2.5-.9-4.3-2.6-4.3-5.2v-3Z" /></>,
  coins: <><circle cx="9" cy="9" r="6" /><path d="M15.5 9.8A6 6 0 1 1 9.8 15.5M9 6.5v5M7.2 8.2h3.6" /></>,
  grid: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 9h18M9 9v12" /></>,
  folder: <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  video: <><rect x="3" y="6" width="13" height="12" rx="3" /><path d="m16 10 5-3v10l-5-3" /></>,
  print: <path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7Z" />,
  insights: <><path d="M3 20h18" /><rect x="5" y="11" width="3.2" height="6" rx="1" /><rect x="10.4" y="7" width="3.2" height="10" rx="1" /><rect x="15.8" y="13" width="3.2" height="4" rx="1" /><path d="m17.5 3 .7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7Z" /></>,
  clubbadge: <><circle cx="12" cy="9" r="6" /><path d="m8.5 14-1.5 7 5-2.5 5 2.5-1.5-7" /><path d="m12 6.2.8 1.7 1.8.3-1.3 1.3.3 1.8-1.6-.9-1.6.9.3-1.8-1.3-1.3 1.8-.3Z" /></>,
  exam: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h5" /><path d="m13.5 17 1.8 1.8 3.2-3.6" /></>,
  studyroom: <><path d="M2.5 8.5c2.6-.9 5.1-.6 7.5 1v10.5c-2.4-1.6-4.9-1.9-7.5-1Z" /><path d="M10 9.5c1.3-.9 2.6-1.3 4-1.4M10 20c2.4-1.6 4.9-1.9 7.5-1v-3" /><circle cx="17.5" cy="7.5" r="4.5" /><path d="M17.5 5.6v1.9l1.3.9" /></>
};

// First matching rule wins, so the specific words come before the general ones.
const ICON_RULES = [
  [/club/, 'clubbadge'], [/swap/, 'swap'], [/notification/, 'bell'], [/profile/, 'user'],
  [/meeting/, 'video'],
  [/swap/, 'swap'], [/notification/, 'bell'], [/profile/, 'user'],
  [/slot/, 'slot'], [/mandatory/, 'flag'], [/bachelor|project/, 'plusdoc'], [/preference/, 'sliders'],
  [/build/, 'calplus'], [/pending/, 'clock'], [/summary/, 'chart'], [/activity|history/, 'history'],
  [/transcript/, 'doc'], [/graduation|exit/, 'cap'], [/print|save|processed/, 'print'],
  [/wallet|payment|financial/, 'wallet'], [/extra|credit/, 'coins'], [/template/, 'grid'],
  [/advisor requests/, 'inbox'], [/advisor|membership/, 'userbadge'],
  [/course|catalogue|offering|import/, 'book'], [/schedule|timetable|calendar|term/, 'calendar'],
  [/account/, 'usershield'],
  [/student|assign|directory|advis/, 'people'], [/search|filter/, 'search'], [/request/, 'inbox']
];

export function NavIcon({ name, title = '' }) {
  const t = title.toLowerCase();
  const key = name || ICON_RULES.find(([re]) => re.test(t))?.[1] || 'doc';
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[key] || PATHS.doc}
    </svg>
  );
}

const sameId = (active, item) => active === String(item.id) || (active === 'profile' && item.id === 4);

// Tabs shown at the top of a page so the other pages of its group are one click away (same links as the sidebar).
export function GroupTabs({ features, active, onNavigate, role }) {
  const matches = buildNav(features, role).filter(e => e.type === 'group' && e.items.some(i => sameId(active, i)));
  const group = matches.find(g => g.key === lastGroupKey) || matches[0];
  if (!group) return null;
  return (
    <nav className="group-tabs" aria-label={group.label}>
      <style>{`.group-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.group-tabs button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-size:.85rem;color:var(--md-on-surface-v);background:var(--md-surface-ch);transition:background .15s}
.group-tabs button:hover,.group-tabs button:focus-visible{background:var(--md-primary-c)}
.group-tabs button[aria-current="page"]{background:var(--md-primary-c);color:var(--md-on-primary-c);font-weight:600}`}</style>
      {group.items.map(item => (
        <button type="button" key={String(item.id)} aria-current={sameId(active, item) ? 'page' : undefined} onClick={() => { lastGroupKey = group.key; onNavigate(String(item.id)); }}>
          <NavIcon name={item.icon} title={item.title} />{item.title}
        </button>
      ))}
    </nav>
  );
}

export default function WorkspaceSidebar({ features, active, onNavigate, role, isOpen, isPinnedExpanded = false }) {
  const [openKey, setOpenKey] = useState(undefined); // undefined = follow the active page; '' = all closed; otherwise the one open group
  const [query, setQuery] = useState('');
  // Accordion: moving to another page closes whatever was opened by hand, so only the active page's group stays open.
  useEffect(() => { setOpenKey(undefined); }, [active]);
  const nav = buildNav(features, role);

  function featureLink(item, icon, extraClass = '', groupKey = '', hint = '') {
    const chosen = sameId(active, item) || (String(item.id).startsWith('hub:') && String(active).startsWith(`${item.id}:`));
    return (
      <button type="button" key={String(item.id)} className={`side-link ${extraClass} ${chosen ? 'chosen' : ''}`}
        onClick={() => { lastGroupKey = groupKey; setQuery(''); onNavigate(String(item.id)); }} aria-label={item.title} aria-current={chosen ? 'page' : undefined} title={item.title}>
        <span className="nav-icon" aria-hidden="true"><NavIcon name={icon} title={item.title} /></span>
        <span className="sidebar-label">{item.title}{hint ? <small className="sidebar-result-group">{hint}</small> : null}</span>
      </button>
    );
  }

  // Search: every page in the menu, including the ones inside dropdown groups.
  const q = query.trim().toLowerCase();
  const results = [];
  if (q) {
    const seen = new Set();
    const add = (item, icon, groupKey, groupLabel) => {
      const id = String(item.id);
      if (seen.has(id)) return;
      if (!(item.title.toLowerCase().includes(q) || (groupLabel && groupLabel.toLowerCase().includes(q)))) return;
      seen.add(id);
      results.push({ item, icon, groupKey, groupLabel });
    };
    if ('overview'.includes(q)) results.push({ item: { id: 'home', title: 'Overview' }, icon: 'home', groupKey: '', groupLabel: '' });
    nav.forEach(e => {
      if (e.type === 'item') add(e.item, e.icon, '', '');
      else e.items.forEach(i => add(e.flat ? { ...i, id: pageAddress(role, e.key, i.id).split('@')[0] } : i, i.icon, e.key, e.label));
    });
  }
  const openResult = r => { lastGroupKey = r.groupKey; setQuery(''); onNavigate(String(r.item.id)); };

  return (
    // Opened and closed by the menu button in the top bar.
    <aside id="workspace-sidebar" className={`sidebar workspace-sidebar compact-search-sidebar${isPinnedExpanded ? '' : ' is-collapsed'} hover-expand-rail${isOpen ? '' : ' is-hidden'}`}>
      <div className="sidebar-search" role="search">
        <span className="nav-icon" aria-hidden="true"><NavIcon name="search" /></span>
        <input type="text" value={query} placeholder="Search menu" aria-label="Search menu" autoComplete="off"
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); }
            else if (e.key === 'Enter' && results[0]) openResult(results[0]);
          }} />
      </div>

      <nav id="workspace-navigation" aria-label="Workspace">
        {q ? (
          results.length
            ? results.map(r => (r.item.id === 'home'
              ? <button type="button" key="home" className="side-link" onClick={() => openResult(r)} aria-label="Overview" title="Overview">
                  <span className="nav-icon" aria-hidden="true"><NavIcon name="home" /></span><span className="sidebar-label">Overview</span>
                </button>
              : featureLink(r.item, r.icon, '', r.groupKey, r.groupLabel)))
            : <p className="sidebar-empty" role="status">No pages match “{query.trim()}”.</p>
        ) : <>
        <button type="button" className={`side-link ${active === 'home' ? 'chosen' : ''}`} onClick={() => onNavigate('home')}
          aria-label="Overview" aria-current={active === 'home' ? 'page' : undefined} title="Overview">
          <span className="nav-icon" aria-hidden="true"><NavIcon name="home" /></span>
          <span className="sidebar-label">Overview</span>
        </button>

        {nav.map(entry => {
          if (entry.type === 'item') return featureLink(entry.item, entry.icon);
          // A group whose pages are only the tabs of its own page.
          if (entry.flat) return featureLink({ id: `hub:${entry.key}`, title: entry.label }, entry.icon, '', entry.key);
          const onGroupPage = active === `hub:${entry.key}` || String(active).startsWith(`hub:${entry.key}:`);
          const containsActive = onGroupPage || entry.items.some(i => sameId(active, i)) && (entry.key === lastGroupKey || !nav.some(e => e.type === 'group' && e.key === lastGroupKey && e.items.some(i => sameId(active, i))));
          const open = openKey === undefined ? containsActive : openKey === entry.key;
          const menuId = `nav-group-${entry.key}`;
          return (
            <div className="scheduling-nav-group" key={entry.key}>
              <button type="button" className={`side-link scheduling-toggle ${containsActive ? 'chosen' : ''}`}
                onClick={() => { if (onGroupPage) { setOpenKey(open ? '' : entry.key); return; } lastGroupKey = entry.key; onNavigate(`hub:${entry.key}`); }} aria-label={entry.label} aria-expanded={open} aria-controls={menuId} title={entry.label}>
                <span className="nav-icon" aria-hidden="true"><NavIcon name={entry.icon} /></span>
                <span className="sidebar-label">{entry.label}</span>
                <svg className="scheduling-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <div id={menuId} className="scheduling-submenu" hidden={!open}>
                {entry.items.map(child => featureLink(child, child.icon, 'scheduling-sub-link', entry.key))}
              </div>
            </div>
          );
        })}
        </>}
      </nav>
    </aside>
  );
}
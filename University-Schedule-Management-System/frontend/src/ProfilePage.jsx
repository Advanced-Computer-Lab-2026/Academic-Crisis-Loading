import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {normalizeRole, roleNames} from './features.js';
import './workspace-feedback.css';

const PROFILE_GROUPS = [
  {id: 'account', title: 'Account details', description: 'Your identity and contact information.', keys: ['name', 'fullName', 'email', 'studentId', 'role', 'isActive', 'phoneNumber']},
  {id: 'university', title: 'University information', description: 'Your faculty, department and academic details.', keys: ['faculty', 'department', 'major', 'gpa', 'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus', 'completedHours']},
  {id: 'advising', title: 'Advising & scheduling', description: 'Your advising and schedule information.', keys: ['isAdvisingAdvisor', 'assignedAdvisorName', 'assignedAdvisorEmail', 'scheduleStatus', 'workflowStatus', 'blockingStep']},
  {id: 'additional', title: 'Additional information', description: 'Other details associated with your account.'},
];
const GROUPED_KEYS = new Set(PROFILE_GROUPS.flatMap(group => group.keys || []));

function ProfileSectionIcon({ section }) {
  let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
  if (section === 'account') path = <><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>;
  else if (section === 'university') path = <><path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/></>;
  else if (section === 'advising') path = <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18m-13 5 3 3 5-5"/></>;
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
}

const HIDDEN = new Set([
  'password', 'resetOtp', 'resetOtpExpires', '__v', 'schedule',
  'academicHistory', 'completedCourses', 'currentCourses', 'remainingCourses',
  'schedulingPreferences', 'advisorHistory', 'advisor', 'probationWarning',
  'standardCreditHours', 'restrictedCoursePairs', 'createdAt', 'updatedAt', 'calendarConnections'
]);

const LABELS = {
  name: 'Name',
  fullName: 'Full name',
  email: 'GUC email',
  studentId: 'Student ID',
  role: 'Role',
  isActive: 'Account status',
  isAdvisingAdvisor: 'In advising system',
  faculty: 'Faculty',
  department: 'Department',
  phoneNumber: 'Phone number',
  major: 'Major',
  gpa: 'GPA',
  currentSemester: 'Current semester',
  studentType: 'Student type',
  academicStanding: 'Academic standing',
  enrollmentStatus: 'Enrollment status',
  completedHours: 'Completed hours',
  assignedAdvisor: 'Assigned advisor',
  assignedAdvisorName: 'Assigned advisor',
  assignedAdvisorEmail: 'Assigned advisor email',
  workflowStatus: 'Workflow status',
  blockingStep: 'Blocking step',
  scheduleStatus: 'Schedule status'
};

const PRIORITY = [
  'name', 'fullName', 'email', 'studentId', 'role', 'isActive',
  'isAdvisingAdvisor', 'faculty', 'department', 'phoneNumber', 'major', 'gpa',
  'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus',
  'completedHours', 'assignedAdvisorName', 'assignedAdvisorEmail',
  'scheduleStatus', 'workflowStatus', 'blockingStep'
];

function titleCase(value) {
  return String(value)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function readable(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value instanceof Date || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value))) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
    }
  }
  if (Array.isArray(value)) return value.length ? value.map(readable).join(', ') : '—';
  if (typeof value === 'object') {
    const name = value.name || value.fullName;
    if (name || value.email) return [name, value.email].filter(Boolean).join(' · ');
    return Object.entries(value)
      .filter(([key]) => !HIDDEN.has(key) && key !== '_id' && key !== 'id')
      .map(([key, item]) => `${titleCase(key)}: ${readable(item)}`)
      .join(' · ') || '—';
  }
  return String(value);
}

function isStudentProfile(profile) {
  const role = normalizeRole(profile?.role);
  return role === 'normal-student' || role === 'advising-student';
}

function isAdvisingStudentProfile(profile) {
  return normalizeRole(profile?.role) === 'advising-student' || profile?.studentType === 'advising';
}

function preparedProfile(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  const prepared = {...profile};
  const advisor = profile.assignedAdvisor;

  if (isAdvisingStudentProfile(prepared)) {
    prepared.assignedAdvisorName = advisor?.fullName || advisor?.name || profile.assignedAdvisorName || (advisor ? 'Name unavailable' : 'No advisor assigned');
    prepared.assignedAdvisorEmail = advisor?.email || profile.assignedAdvisorEmail || 'Not provided';
  }

  delete prepared.assignedAdvisor;
  delete prepared.advisor;

  if (isStudentProfile(prepared) && !prepared.scheduleStatus) {
    prepared.scheduleStatus = prepared.workflowStatus || (isAdvisingStudentProfile(prepared) ? 'Not Started' : 'Schedule Assigned');
  }
  if (normalizeRole(prepared.role) === 'normal-student' && !prepared.studyGroup) prepared.studyGroup = 'Not assigned';

  return prepared;
}

function shouldShowField(profile, key) {
  if (HIDDEN.has(key) || key === '_id' || key === 'id') return false;
  if (key === 'faculty' && normalizeRole(profile?.role) === 'advisor') return false;
  if (key === 'isAdvisingAdvisor') return normalizeRole(profile?.role) === 'advisor';
  if (key === 'assignedAdvisorName' || key === 'assignedAdvisorEmail') return isAdvisingStudentProfile(profile);
  if (key === 'scheduleStatus') return isStudentProfile(profile);
  return true;
}

function profileFields(profile) {
  if (!profile || typeof profile !== 'object') return [];
  const displayProfile = preparedProfile(profile);
  const seen = new Set();
  const keys = [
    ...PRIORITY.filter((key) => displayProfile[key] !== undefined && displayProfile[key] !== null && displayProfile[key] !== ''),
    ...Object.keys(displayProfile).filter((key) => !PRIORITY.includes(key) && shouldShowField(displayProfile, key))
  ];
  return keys.filter((key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return shouldShowField(displayProfile, key);
  }).map((key) => {
    let value = displayProfile[key];
    if (key === 'role') value = roleNames[normalizeRole(value)] || value;
    if (key === 'isActive') value = value ? 'Active' : 'Deactivated';
    if (key === 'isAdvisingAdvisor') value = value ? 'Yes' : 'No';
    return {key, label: LABELS[key] || titleCase(key), value: readable(value)};
  });
}

function initials(name) {
  return (name || '?').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}


// Shown on the binder cover already (or repeating what it says), so not listed again inside.
const ON_COVER = ['name', 'role', 'isActive', 'studentId', 'studentType'];
// Sticker-style number badges on the cover.
const COVER_STATS = ['gpa', 'completedHours'];

// An open binder: Personal on the left page, Academic on the right.
// Your advisor lives with the people details; schedule and study group live with the academics.
// Fields with nothing to show are left out, so each role only sees what applies.
function binderPages(fields, name, showAdditional) {
  const shown = fields.filter(field => !ON_COVER.includes(field.key) && !COVER_STATS.includes(field.key) && !/reason/i.test(field.key) && !(field.key === 'fullName' && field.value === name));
  const group = id => PROFILE_GROUPS.find(item => item.id === id).keys;
  const leftKeys = [...group('account'), 'assignedAdvisorName', 'assignedAdvisorEmail'];
  const left = shown.filter(field => leftKeys.includes(field.key));
  const right = shown.filter(field => !leftKeys.includes(field.key) && (GROUPED_KEYS.has(field.key) || field.key === 'studyGroup'));
  const extras = showAdditional ? shown.filter(field => !GROUPED_KEYS.has(field.key) && field.key !== 'studyGroup') : [];
  // Anything we don't know about goes on whichever page is shorter, so the pages stay level.
  (left.length <= right.length ? left : right).push(...extras);
  return [
    {id: 'personal', title: 'Personal', icon: 'account', fields: left},
    {id: 'academic', title: 'Academic', icon: 'university', fields: right}
  ].filter(page => page.fields.length);
}

// Counts up to a number, keeping its decimals. Anything that isn't a number is shown as it is.
function CountUp({value}) {
  const target = Number(value);
  const decimals = String(value).split('.')[1]?.length || 0;
  const animate = Number.isFinite(target) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(animate ? 0 : target);
  useEffect(() => {
    if (!animate) { setShown(target); return undefined; }
    let frame;
    const start = performance.now();
    const step = now => {
      const progress = Math.max(0, Math.min(1, (now - start) / 900));
      setShown(target * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [animate, target]);
  if (!Number.isFinite(target)) return value;
  return <><span aria-hidden="true">{shown.toFixed(decimals)}</span><span className="pb-sr">{value}</span></>;
}

function BackButton({onBack, plain}) {
  if (!onBack) return null;
  return <button type="button" className={`pb-back${plain ? ' is-plain' : ''}`} onClick={onBack} aria-label="Back to dashboard" title="Back to dashboard">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
  </button>;
}

function BinderSpread({pages, rowCount}) {
  if (!pages.length) return <p className="pb-empty">No additional account details are available.</p>;
  let order = 0;
  return <div className={`pb-spread${pages.length === 1 ? ' is-single' : ''}`} style={{'--n': rowCount}}>
    <span className="pb-spine" aria-hidden="true">
      <span className="pb-rings">{[0, 1, 2, 3].map(index => <i key={index} style={{'--i': index}}/>)}</span>
    </span>
    {pages.map((page, pageIndex) => <section key={page.id} className={`pb-page is-${page.id}${pageIndex === 0 && pages.length > 1 ? ' is-left' : ''}${pageIndex === 1 ? ' is-right' : ''}`} aria-labelledby={`pb-h-${page.id}`}>
      <h2 className="pb-mark" id={`pb-h-${page.id}`}><ProfileSectionIcon section={page.icon}/><span>{page.title}</span></h2>
      <dl className="pb-rows">
        {page.fields.map(field => <div key={field.key} style={{'--i': order++}}>
          <dt>{field.label}</dt><dd>{field.value}</dd>
        </div>)}
      </dl>
      <span className="pb-folio" aria-hidden="true">{pageIndex + 1}</span>
    </section>)}
  </div>;
}

// How much room is left under the binder (footer, page padding), so the whole page can fit the screen.
function spaceBelow(el) {
  let below = 0;
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    below += parseFloat(getComputedStyle(node).marginBottom) || 0;
    for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      const style = getComputedStyle(sibling);
      if (style.display === 'none' || style.position === 'fixed' || style.position === 'absolute') continue;
      below += sibling.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    }
    const parent = node.parentElement;
    if (!parent) break;
    const parentStyle = getComputedStyle(parent);
    below += (parseFloat(parentStyle.paddingBottom) || 0) + (parseFloat(parentStyle.borderBottomWidth) || 0);
  }
  return Math.min(below, 200);
}

// Sizes the binder so the whole page fits the window exactly, with no scrolling.
// It only stretches the rows a little on very tall screens, and on small screens it keeps its natural height.
function fitBinder(el) {
  if (!el) return;
  el.style.removeProperty('--pb-h');
  if (!window.matchMedia('(min-width: 761px)').matches) return;
  const natural = el.offsetHeight;
  const top = el.getBoundingClientRect().top + window.scrollY;
  const available = window.innerHeight - top - spaceBelow(el);
  const rows = Number(el.dataset.rows) || 8;
  // A little breathing room for the binder's shadow and stacked-page edge.
  const height = Math.min(available, natural + rows * 26) - 16;
  if (height <= natural) return;
  el.style.setProperty('--pb-h', `${Math.floor(height)}px`);
  // Trust the browser over the estimate: if the page still scrolls, take the difference off.
  const root = document.scrollingElement || document.documentElement;
  const overflow = root.scrollHeight - root.clientHeight;
  if (overflow > 0) {
    const fitted = Math.floor(height - overflow);
    if (fitted > natural) el.style.setProperty('--pb-h', `${fitted}px`);
    else el.style.removeProperty('--pb-h');
  }
}

const BINDER_CSS = `
.pb { --rule: rgb(140 128 190 / .26); position: relative; display: flex; flex-direction: column; box-sizing: border-box; width: 100%; height: var(--pb-h, auto); margin: 0; padding: 12px 18px 18px 30px; border-radius: 18px 26px 26px 18px; background: linear-gradient(135deg, #422c86, #6b48c4); box-shadow: 0 24px 50px rgb(67 42 130 / .28), inset 12px 0 0 rgb(0 0 0 / .14); animation: pb-in .6s cubic-bezier(.2, .7, .2, 1) backwards; }
.pb.is-single { padding-left: 46px; }
.pb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.profile-page .pb-back { display: grid; place-items: center; flex: none; box-sizing: border-box; width: 38px; height: 38px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / .16); color: #fff; cursor: pointer; transition: background .2s ease, transform .2s ease; }
.profile-page .pb-back:hover { background: rgb(255 255 255 / .3); transform: translateX(-2px); }
.profile-page .pb-back:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.profile-page .pb-back.is-plain { margin-bottom: 14px; background: var(--md-primary-c, #eee7ff); color: var(--md-on-primary-c, #3b2778); }
.pb-cover { display: flex; align-items: center; gap: 14px; padding: 2px 4px 16px 6px; color: #fff; }
.pb-avatar { display: grid; place-items: center; flex: none; width: 64px; height: 64px; border: 2px solid rgb(255 255 255 / .45); border-radius: 50%; background: rgb(255 255 255 / .16); font: 800 1.3rem Manrope, sans-serif; }
.pb-label { flex: 1; min-width: 0; }
.profile-page .pb .pb-label h1 { margin: 0 0 8px; color: #fff; font: 800 1.7rem/1.2 Manrope, sans-serif; overflow-wrap: anywhere; }
.pb-badges { display: flex; flex-wrap: wrap; gap: 7px; }
.pb-badges span { padding: 5px 12px; border-radius: 99px; background: rgb(255 255 255 / .16); font-size: .76rem; font-weight: 700; }
.pb-badges .is-active { background: #e6f6ec; color: #22663f; }
.pb-badges .is-inactive { background: #fdecec; color: #9b3535; }
.pb-stats { display: flex; flex: none; gap: 12px; margin: 0; }
.pb-stats > div { display: flex; flex-direction: column-reverse; align-items: center; min-width: 84px; padding: 9px 18px 10px; border-radius: 14px; background: #ffe680; color: #2b2147; box-shadow: 0 3px 0 rgb(0 0 0 / .2); transform: rotate(-2.5deg); animation: pb-pop .5s calc(.3s + var(--i) * .12s) cubic-bezier(.3, 1.5, .5, 1) backwards; }
.pb-stats > div:nth-child(2) { background: #b3d8ff; transform: rotate(2deg); }
.pb-stats dt { font-size: .7rem; font-weight: 700; }
.pb-stats dd { margin: 0; font: 800 1.6rem/1.15 Manrope, sans-serif; font-variant-numeric: tabular-nums; }
.pb .profile-refresh { flex: none; align-self: flex-start; min-height: 40px; padding: 9px; }

.pb-spread { position: relative; display: grid; flex: 1; min-height: 0; grid-template-columns: 1fr 1fr; perspective: 1800px; border-radius: 14px; box-shadow: 5px 5px 0 -1px #d9d1f0, 9px 9px 0 -3px #b9acdf; }
.pb-spread.is-single { grid-template-columns: 1fr; }
.pb-page { position: relative; display: flex; flex-direction: column; min-width: 0; padding: 24px 40px 42px; background: var(--t-card, #fff); }
.pb-page.is-left { padding-right: 52px; border-radius: 14px 0 0 14px; background: linear-gradient(to left, rgb(60 40 120 / .16), transparent 64px), var(--t-card, #fff); transform-origin: right center; animation: pb-open-left .7s cubic-bezier(.2, .7, .2, 1) backwards; }
.pb-page.is-right { padding-left: 52px; border-radius: 0 14px 14px 0; background: linear-gradient(to right, rgb(60 40 120 / .16), transparent 64px), var(--t-card, #fff); transform-origin: left center; animation: pb-open-right .7s cubic-bezier(.2, .7, .2, 1) backwards; }
.pb-spread.is-single .pb-page { padding-left: 52px; border-radius: 14px; }

.pb-spine { position: absolute; z-index: 2; top: 0; bottom: 0; left: 50%; width: 0; pointer-events: none; }
.pb-spine::before { content: ""; position: absolute; top: 0; bottom: 0; left: -4px; width: 8px; background: linear-gradient(90deg, #b9b3cc, #f4f1fa 50%, #b9b3cc); opacity: .8; }
.pb-rings { position: absolute; top: 30px; bottom: 30px; left: 0; display: flex; flex-direction: column; justify-content: space-between; transform: translateX(-50%); }
.pb-rings i { width: 46px; height: 15px; border-radius: 99px; background: linear-gradient(#fff, #b9b3cc 55%, #8d85a8); box-shadow: 0 3px 5px rgb(0 0 0 / .3); animation: pb-ring .45s calc(.25s + var(--i) * .08s) cubic-bezier(.3, 1.5, .5, 1) backwards; }
.pb-spread.is-single .pb-spine { left: 0; }
.pb-spread.is-single .pb-spine::before { content: none; }
.pb-spread.is-single .pb-rings { transform: translateX(-62%); }

.pb-mark { display: flex; align-items: center; gap: 9px; width: fit-content; max-width: 100%; box-sizing: border-box; margin: 0 0 12px -12px; padding: 7px 22px 7px 13px; border-radius: .5em .95em .5em .8em; background: var(--hl, #ffe680); color: #2b2147; font: 800 1.3rem/1.3 Manrope, sans-serif; transform: rotate(-1deg); transform-origin: left center; animation: pb-mark-in .6s .35s ease-out backwards; }
.pb-page.is-academic { --hl: #b3d8ff; }
.pb-mark svg { flex: none; width: 24px; height: 24px; }
.pb-rows { flex: 1; min-height: 0; margin: 0; display: grid; grid-template-rows: repeat(var(--n, 8), minmax(52px, 1fr)); background-image: repeating-linear-gradient(to bottom, transparent 0, transparent calc(100% / var(--n, 8) - 1px), var(--rule) calc(100% / var(--n, 8) - 1px), var(--rule) calc(100% / var(--n, 8))); }
.pb-rows > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 20px; box-sizing: border-box; padding: 4px 2px; animation: pb-line .4s calc(.2s + var(--i) * .05s) ease backwards; }
.pb-rows dt { color: var(--md-on-surface-v, #6a657c); font-size: .92rem; }
.pb-rows dd { margin: 0 0 0 auto; min-width: 0; color: var(--md-on-surface, #211b35); font-size: 1.06rem; font-weight: 700; text-align: right; overflow-wrap: anywhere; white-space: pre-line; }
.pb-folio { position: absolute; bottom: 14px; color: var(--md-on-surface-v, #6a657c); font: 700 .76rem Manrope, sans-serif; opacity: .7; }
.pb-page.is-left .pb-folio { left: 40px; }
.pb-page.is-right .pb-folio, .pb-spread.is-single .pb-folio { right: 40px; }
.pb-empty { margin: 0; padding: 40px 24px; border-radius: 14px; background: var(--t-card, #fff); color: var(--md-on-surface-v, #6a657c); text-align: center; }
.pb > .notice { margin: 0 0 12px; }
@keyframes pb-in { from { opacity: 0; transform: translateY(26px) scale(.97); } }
@keyframes pb-ring { from { opacity: 0; transform: scaleX(.4); } }
@keyframes pb-open-left { from { opacity: 0; transform: rotateY(32deg); } }
@keyframes pb-open-right { from { opacity: 0; transform: rotateY(-32deg); } }
@keyframes pb-line { from { opacity: 0; transform: translateX(14px); } }
@keyframes pb-pop { from { opacity: 0; transform: scale(.8) rotate(0); } }
@keyframes pb-mark-in { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@media (max-width: 760px) {
  .pb, .pb.is-single { padding-left: 38px; }
  .pb-spread { grid-template-columns: 1fr; }
  .pb-spine { left: 0; }
  .pb-spine::before { content: none; }
  .pb-rings { transform: translateX(-62%); }
  .pb-rings i { width: 34px; }
  .pb-page, .pb-page.is-left, .pb-page.is-right, .pb-spread.is-single .pb-page { padding: 22px 18px 40px 34px; border-radius: 0; background: var(--t-card, #fff); animation: none; }
  .pb-page.is-left { border-radius: 14px 14px 0 0; }
  .pb-page.is-right { border-radius: 0 0 14px 14px; border-top: 1px dashed var(--rule); }
  .pb-spread.is-single .pb-page { border-radius: 14px; }
  .pb-page.is-left .pb-folio, .pb-page.is-right .pb-folio, .pb-spread.is-single .pb-folio { right: 18px; left: auto; }
  .pb-cover { flex-wrap: wrap; gap: 12px; }
  .pb-avatar { width: 50px; height: 50px; font-size: 1.05rem; }
  .pb-stats { order: 4; flex-basis: 100%; }
}
@media (prefers-reduced-motion: reduce) { .pb, .pb * { animation: none !important; transition: none !important; } }
`;

export default function ProfilePage({base, token, user, onBackToDashboard}) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const binder = useRef(null);

  const loadProfile = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/auth/profile`, {
        headers: token ? {Authorization: `Bearer ${token}`} : {}
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load your profile.');
      setProfile(data);
    } catch (err) {
      if (!background) setProfile(null);
      setError(err.message || 'We couldn’t load your profile.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, reload]);

  const display = profile || user || {};
  const name = display.name || display.fullName || 'Your profile';
  const fields = profileFields(profile);
  const profileRole = roleNames[normalizeRole(display.role || user?.role)] || 'University account';
  const statusField = fields.find(field => field.key === 'isActive');
  const isNormalStudent = normalizeRole(display.role || user?.role) === 'normal-student';
  const isStaff = ['administrator', 'coordinator', 'advisor'].includes(normalizeRole(display.role || user?.role));
  const pages = binderPages(fields, name, !(isNormalStudent || isStaff));
  const stats = COVER_STATS.map(key => fields.find(field => field.key === key)).filter(Boolean);
  const studentId = fields.find(field => field.key === 'studentId')?.value;
  const rowCount = Math.max(1, ...pages.map(page => page.fields.length));

  // Fit the binder to the window now, whenever the window changes, and again once the fonts have loaded.
  useLayoutEffect(() => {
    if (loading || !binder.current) return undefined;
    const fit = () => fitBinder(binder.current);
    fit();
    window.addEventListener('resize', fit);
    document.fonts?.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [loading, profile, error, rowCount]);

  return (
    <section className="profile-page" data-enhanced aria-label="My profile">
      <style>{BINDER_CSS}</style>

      {loading ? (
        <>
          <BackButton onBack={onBackToDashboard} plain/>
          <div className="profile-feedback profile-loading" role="status">
            <span className="transcript-spinner" />
            Loading your profile…
          </div>
        </>
      ) : error && !profile ? (
        <>
          <BackButton onBack={onBackToDashboard} plain/>
          <div className="notice error-notice profile-error-card" role="alert">
            <span className="notice-icon">!</span>
            <div>
              <b>We couldn’t load your profile</b>
              <p>{error}</p>
              <button type="button" className="quiet-button" onClick={() => setReload((value) => value + 1)}>
                Try again
              </button>
            </div>
          </div>
        </>
      ) : (
        <article className={`pb${pages.length === 1 ? ' is-single' : ''}`} ref={binder} data-rows={rowCount}>
          <header className="pb-cover">
            <BackButton onBack={onBackToDashboard}/>
            <span className="pb-avatar" aria-hidden="true">{initials(name)}</span>
            <div className="pb-label">
              <h1 id="full-profile-title">{name}</h1>
              <div className="pb-badges">
                <span>{profileRole}</span>
                {studentId && <span>ID {studentId}</span>}
                {statusField && <span className={statusField.value === 'Active' ? 'is-active' : 'is-inactive'}>{statusField.value}</span>}
              </div>
            </div>
            {stats.length > 0 && <dl className="pb-stats">
              {stats.map((field, index) => <div key={field.key} style={{'--i': index}}>
                <dt>{field.label}</dt><dd><CountUp value={field.value}/></dd>
              </div>)}
            </dl>}
            <button type="button" className="profile-refresh" disabled={refreshing} aria-label={refreshing ? 'Refreshing profile' : 'Refresh profile'} title={refreshing ? 'Refreshing profile' : 'Refresh profile'} onClick={() => loadProfile(true)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 1-2.3-5.65L20 7"/><path d="M20 3v4h-4"/></svg>
            </button>
          </header>
          {error && <p className="notice error-notice" role="alert">{error}</p>}
          <BinderSpread pages={pages} rowCount={rowCount}/>
        </article>
      )}
    </section>
  );
}
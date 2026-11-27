// import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
// import {normalizeRole, roleNames} from './features.js';
// import './workspace-feedback.css';

// const PROFILE_GROUPS = [
//   {id: 'account', title: 'Account details', description: 'Your identity and contact information.', keys: ['name', 'fullName', 'email', 'studentId', 'role', 'isActive', 'phoneNumber']},
//   {id: 'university', title: 'University information', description: 'Your faculty, department and academic details.', keys: ['faculty', 'department', 'major', 'gpa', 'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus', 'completedHours']},
//   {id: 'advising', title: 'Advising & scheduling', description: 'Your advising and schedule information.', keys: ['isAdvisingAdvisor', 'assignedAdvisorName', 'assignedAdvisorEmail', 'scheduleStatus', 'workflowStatus', 'blockingStep']},
//   {id: 'additional', title: 'Additional information', description: 'Other details associated with your account.'},
// ];
// const GROUPED_KEYS = new Set(PROFILE_GROUPS.flatMap(group => group.keys || []));

// function ProfileSectionIcon({ section }) {
//   let path = <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></>;
//   if (section === 'account') path = <><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>;
//   else if (section === 'university') path = <><path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1ZM12 5v15"/></>;
//   else if (section === 'advising') path = <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18m-13 5 3 3 5-5"/></>;
//   return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
// }

// const HIDDEN = new Set([
//   'password', 'resetOtp', 'resetOtpExpires', '__v', 'schedule',
//   'academicHistory', 'completedCourses', 'currentCourses', 'remainingCourses',
//   'schedulingPreferences', 'advisorHistory', 'advisor', 'probationWarning',
//   'standardCreditHours', 'restrictedCoursePairs', 'createdAt', 'updatedAt', 'calendarConnections'
// ]);

// const LABELS = {
//   name: 'Name',
//   fullName: 'Full name',
//   email: 'GUC email',
//   studentId: 'Student ID',
//   role: 'Role',
//   isActive: 'Account status',
//   isAdvisingAdvisor: 'In advising system',
//   faculty: 'Faculty',
//   department: 'Department',
//   phoneNumber: 'Phone number',
//   major: 'Major',
//   gpa: 'GPA',
//   currentSemester: 'Current semester',
//   studentType: 'Student type',
//   academicStanding: 'Academic standing',
//   enrollmentStatus: 'Enrollment status',
//   completedHours: 'Completed hours',
//   assignedAdvisor: 'Assigned advisor',
//   assignedAdvisorName: 'Assigned advisor',
//   assignedAdvisorEmail: 'Assigned advisor email',
//   workflowStatus: 'Workflow status',
//   blockingStep: 'Blocking step',
//   scheduleStatus: 'Schedule status'
// };

// const PRIORITY = [
//   'name', 'fullName', 'email', 'studentId', 'role', 'isActive',
//   'isAdvisingAdvisor', 'faculty', 'department', 'phoneNumber', 'major', 'gpa',
//   'currentSemester', 'studentType', 'academicStanding', 'enrollmentStatus',
//   'completedHours', 'assignedAdvisorName', 'assignedAdvisorEmail',
//   'scheduleStatus', 'workflowStatus', 'blockingStep'
// ];

// function titleCase(value) {
//   return String(value)
//     .replace(/([a-z])([A-Z])/g, '$1 $2')
//     .replace(/[_-]+/g, ' ')
//     .replace(/\b\w/g, (c) => c.toUpperCase());
// }

// function readable(value) {
//   if (value === null || value === undefined || value === '') return '—';
//   if (typeof value === 'boolean') return value ? 'Yes' : 'No';
//   if (value instanceof Date || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value))) {
//     const date = new Date(value);
//     if (!Number.isNaN(date.getTime())) {
//       return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
//     }
//   }
//   if (Array.isArray(value)) return value.length ? value.map(readable).join(', ') : '—';
//   if (typeof value === 'object') {
//     const name = value.name || value.fullName;
//     if (name || value.email) return [name, value.email].filter(Boolean).join(' · ');
//     return Object.entries(value)
//       .filter(([key]) => !HIDDEN.has(key) && key !== '_id' && key !== 'id')
//       .map(([key, item]) => `${titleCase(key)}: ${readable(item)}`)
//       .join(' · ') || '—';
//   }
//   return String(value);
// }

// function isStudentProfile(profile) {
//   const role = normalizeRole(profile?.role);
//   return role === 'normal-student' || role === 'advising-student';
// }

// function isAdvisingStudentProfile(profile) {
//   return normalizeRole(profile?.role) === 'advising-student' || profile?.studentType === 'advising';
// }

// function preparedProfile(profile) {
//   if (!profile || typeof profile !== 'object') return profile;
//   const prepared = {...profile};
//   const advisor = profile.assignedAdvisor;

//   if (isAdvisingStudentProfile(prepared)) {
//     prepared.assignedAdvisorName = advisor?.fullName || advisor?.name || profile.assignedAdvisorName || (advisor ? 'Name unavailable' : 'No advisor assigned');
//     prepared.assignedAdvisorEmail = advisor?.email || profile.assignedAdvisorEmail || 'Not provided';
//   }

//   delete prepared.assignedAdvisor;
//   delete prepared.advisor;

//   if (isStudentProfile(prepared) && !prepared.scheduleStatus) {
//     prepared.scheduleStatus = prepared.workflowStatus || (isAdvisingStudentProfile(prepared) ? 'Not Started' : 'Schedule Assigned');
//   }
//   if (normalizeRole(prepared.role) === 'normal-student' && !prepared.studyGroup) prepared.studyGroup = 'Not assigned';

//   return prepared;
// }

// function shouldShowField(profile, key) {
//   if (HIDDEN.has(key) || key === '_id' || key === 'id' || /updated/i.test(key)) return false;
//   if (key === 'faculty' && normalizeRole(profile?.role) === 'advisor') return false;
//   if (key === 'isAdvisingAdvisor') return normalizeRole(profile?.role) === 'advisor';
//   if (key === 'assignedAdvisorName' || key === 'assignedAdvisorEmail') return isAdvisingStudentProfile(profile);
//   if (key === 'scheduleStatus') return isStudentProfile(profile);
//   return true;
// }

// function profileFields(profile) {
//   if (!profile || typeof profile !== 'object') return [];
//   const displayProfile = preparedProfile(profile);
//   const seen = new Set();
//   const keys = [
//     ...PRIORITY.filter((key) => displayProfile[key] !== undefined && displayProfile[key] !== null && displayProfile[key] !== ''),
//     ...Object.keys(displayProfile).filter((key) => !PRIORITY.includes(key) && shouldShowField(displayProfile, key))
//   ];
//   return keys.filter((key) => {
//     if (seen.has(key)) return false;
//     seen.add(key);
//     return shouldShowField(displayProfile, key);
//   }).map((key) => {
//     let value = displayProfile[key];
//     if (key === 'role') value = roleNames[normalizeRole(value)] || value;
//     if (key === 'isActive') value = value ? 'Active' : 'Deactivated';
//     if (key === 'isAdvisingAdvisor') value = value ? 'Yes' : 'No';
//     return {key, label: LABELS[key] || titleCase(key), value: readable(value)};
//   });
// }

// function initials(name) {
//   return (name || '?').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
// }

// // Shown on the name tag already (or repeating what it says), so not listed again on the notes.
// const ON_COVER = ['name', 'role', 'isActive', 'studentId', 'studentType'];
// // These two get a sticky note of their own.
// const COVER_STATS = ['gpa', 'completedHours'];

// // Cute pins for every role: the name tag gets the "charm", Personal gets the first pin.
// const ROLE_THEMES = {
//   'normal-student': {charm: '🎒', pins: ['⭐', '📚']},
//   'advising-student': {charm: '🎓', pins: ['💡', '🧭']},
//   advisor: {charm: '🧭', pins: ['☕', '💡']},
//   coordinator: {charm: '🚩', pins: ['🎯', '🗂️']},
//   administrator: {charm: '👑', pins: ['🔑', '🏆']}
// };
// const DEFAULT_THEME = {charm: '📌', pins: ['⭐', '🍀']};

// // Every note has its own colour, tilt, sway and kind of paper.
// //   classic = plain sticky note held by a push-pin
// //   index   = ruled index card held by a push-pin
// //   tape    = sticky note held by a strip of washi tape
// // Whatever holds the note (pin or tape) is also the handle you drag it by.
// const NOTE_LOOKS = {
//   name: {kind: 'classic', '--c': '#ffd6e0', '--pin': '#e8554e', '--tilt': '-.6deg', '--amp': '.7deg', '--dur': '7.4s', '--delay': '-1.2s'},
//   gpa: {kind: 'index', '--c': '#fffdf5', '--pin': '#3fa66b', '--tilt': '2deg', '--amp': '1.2deg', '--dur': '6.6s', '--delay': '-.8s'},
//   completedHours: {kind: 'tape', '--c': '#c9ecd9', '--pin': '#3fa66b', '--tilt': '-2.2deg', '--amp': '1.3deg', '--dur': '7s', '--delay': '-3s'},
//   personal: {kind: 'classic', '--c': '#ffe680', '--pin': '#3f8fe0', '--tilt': '-1.3deg', '--amp': '1.1deg', '--dur': '6.2s', '--delay': '0s'},
//   academic: {kind: 'tape', '--c': '#bfe0ff', '--pin': '#ec6fa9', '--tilt': '1.2deg', '--amp': '1.1deg', '--dur': '6.8s', '--delay': '-2.4s'}
// };

// // Two sticky notes: Personal on the left, Academic on the right.
// // Your advisor lives with the people details; schedule and study group live with the academics.
// // Fields with nothing to show are left out, so each role only sees what applies.
// function binderPages(fields, name, showAdditional) {
//   const shown = fields.filter(field => !ON_COVER.includes(field.key) && !COVER_STATS.includes(field.key) && !/reason|updated/i.test(field.key) && !(field.key === 'fullName' && field.value === name));
//   const group = id => PROFILE_GROUPS.find(item => item.id === id).keys;
//   const leftKeys = [...group('account'), 'assignedAdvisorName', 'assignedAdvisorEmail'];
//   const left = shown.filter(field => leftKeys.includes(field.key));
//   const right = shown.filter(field => !leftKeys.includes(field.key) && (GROUPED_KEYS.has(field.key) || field.key === 'studyGroup'));
//   const extras = showAdditional ? shown.filter(field => !GROUPED_KEYS.has(field.key) && field.key !== 'studyGroup') : [];
//   // Anything we don't know about goes on whichever note is shorter, so the board stays level.
//   (left.length <= right.length ? left : right).push(...extras);
//   return [
//     {id: 'personal', title: 'Personal', icon: 'account', fields: left},
//     {id: 'academic', title: 'Academic', icon: 'university', fields: right}
//   ].filter(page => page.fields.length);
// }

// // Counts up to a number, keeping its decimals. Anything that isn't a number is shown as it is.
// function CountUp({value}) {
//   const target = Number(value);
//   const decimals = String(value).split('.')[1]?.length || 0;
//   const animate = Number.isFinite(target) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
//   const [shown, setShown] = useState(animate ? 0 : target);
//   useEffect(() => {
//     if (!animate) { setShown(target); return undefined; }
//     let frame;
//     const start = performance.now();
//     const step = now => {
//       const progress = Math.max(0, Math.min(1, (now - start) / 900));
//       setShown(target * (1 - (1 - progress) ** 3));
//       if (progress < 1) frame = requestAnimationFrame(step);
//     };
//     frame = requestAnimationFrame(step);
//     return () => cancelAnimationFrame(frame);
//   }, [animate, target]);
//   if (!Number.isFinite(target)) return value;
//   return <><span aria-hidden="true">{shown.toFixed(decimals)}</span><span className="pb-sr">{value}</span></>;
// }

// function BackButton({onBack, plain}) {
//   if (!onBack) return null;
//   return <button type="button" className={`pb-back${plain ? ' is-plain' : ''}`} onClick={onBack} aria-label="Back to dashboard" title="Back to dashboard">
//     <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
//   </button>;
// }

// // ---- Moving notes around ---------------------------------------------------
// // Each note remembers how far it has been moved from its starting spot ({x, y} in px).
// const LAYOUT_KEY = 'profile-board-layout-v1';
// const HINT_KEY = 'profile-board-hint-dismissed';

// function loadOffsets() {
//   try {
//     const saved = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || '{}');
//     return saved && typeof saved === 'object' ? saved : {};
//   } catch {
//     return {};
//   }
// }

// function clampTo(value, a, b) {
//   return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
// }

// // A sticky note. Grab its pin (or tape) to move it anywhere on the cork board.
// // Arrow keys move it too when the pin is focused (hold Shift for bigger steps).
// function Sticky({id, index, look, emoji, layout, className = '', children}) {
//   const ref = useRef(null);
//   const drag = useRef(null);
//   const [dragging, setDragging] = useState(false);
//   const {kind = 'classic', ...vars} = look;
//   const offset = layout.offsets[id] || {x: 0, y: 0};

//   // How far this note can still move in each direction while staying on the cork.
//   const limits = () => {
//     const cork = ref.current?.closest('.pb-cork');
//     if (!cork) return null;
//     const c = cork.getBoundingClientRect();
//     const r = ref.current.getBoundingClientRect();
//     return {
//       minX: offset.x + c.left - r.left, maxX: offset.x + c.right - r.right,
//       minY: offset.y + c.top - r.top, maxY: offset.y + c.bottom - r.bottom
//     };
//   };

//   const onPointerDown = event => {
//     if (event.button > 0) return;
//     const lim = limits();
//     if (!lim) return;
//     event.preventDefault();
//     event.currentTarget.setPointerCapture(event.pointerId);
//     drag.current = {x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y, lim};
//     setDragging(true);
//     layout.raise(id);
//   };
//   const onPointerMove = event => {
//     const d = drag.current;
//     if (!d) return;
//     layout.move(id, {
//       x: clampTo(d.ox + event.clientX - d.x, d.lim.minX, d.lim.maxX),
//       y: clampTo(d.oy + event.clientY - d.y, d.lim.minY, d.lim.maxY)
//     });
//   };
//   const endDrag = () => {
//     drag.current = null;
//     setDragging(false);
//   };
//   const onKeyDown = event => {
//     const step = event.shiftKey ? 40 : 12;
//     const move = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
//     if (!move) return;
//     event.preventDefault();
//     const lim = limits();
//     if (!lim) return;
//     layout.raise(id);
//     layout.move(id, {x: clampTo(offset.x + move[0], lim.minX, lim.maxX), y: clampTo(offset.y + move[1], lim.minY, lim.maxY)});
//   };

//   const handleProps = {
//     role: 'button', tabIndex: 0, title: 'Drag to move',
//     'aria-label': 'Move note. Drag, or use the arrow keys.',
//     onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onKeyDown
//   };

//   return <div ref={ref}
//     className={`pb-note is-${id} kind-${kind}${dragging ? ' is-dragging' : ''} ${className}`}
//     style={{...vars, '--i': index, translate: `${offset.x}px ${offset.y}px`, zIndex: layout.top === id ? 6 : undefined}}>
//     {kind === 'tape'
//       ? <span className="pb-tape" {...handleProps}/>
//       : <span className="pb-pin" {...handleProps}><b aria-hidden="true">{emoji}</b></span>}
//     {children}
//   </div>;
// }

// function StatNote({field, index, layout, emoji}) {
//   return <Sticky id={field.key} index={index} look={NOTE_LOOKS[field.key]} emoji={emoji} layout={layout} className="is-stat">
//     <div className="pb-paper pb-stat">
//       <i>{field.label}</i>
//       <b><CountUp value={field.value}/></b>
//     </div>
//   </Sticky>;
// }

// function BoardSections({pages, theme, layout}) {
//   if (!pages.length) return <p className="pb-empty">No additional account details are available.</p>;
//   let order = 0;
//   return <div className={`pb-sections${pages.length === 1 ? ' is-single' : ''}`}>
//     {pages.map((page, pageIndex) => <Sticky key={page.id} id={page.id} index={pageIndex + 1} look={NOTE_LOOKS[page.id] || NOTE_LOOKS.academic} emoji={theme.pins[pageIndex % theme.pins.length]} layout={layout}>
//       <section className="pb-paper" aria-labelledby={`pb-h-${page.id}`}>
//         <h2 className="pb-mark" id={`pb-h-${page.id}`}><ProfileSectionIcon section={page.icon}/><span>{page.title}</span></h2>
//         <dl className="pb-rows">
//           {page.fields.map(field => <div key={field.key} style={{'--r': order++}}>
//             <dt>{field.label}</dt><dd>{field.value}</dd>
//           </div>)}
//         </dl>
//       </section>
//     </Sticky>)}
//   </div>;
// }

// // How much room is left under the board (footer, page padding), so the whole page can fit the screen.
// function spaceBelow(el) {
//   let below = 0;
//   for (let node = el; node && node !== document.body; node = node.parentElement) {
//     below += parseFloat(getComputedStyle(node).marginBottom) || 0;
//     for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
//       const style = getComputedStyle(sibling);
//       if (style.display === 'none' || style.position === 'fixed' || style.position === 'absolute') continue;
//       below += sibling.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
//     }
//     const parent = node.parentElement;
//     if (!parent) break;
//     const parentStyle = getComputedStyle(parent);
//     below += (parseFloat(parentStyle.paddingBottom) || 0) + (parseFloat(parentStyle.borderBottomWidth) || 0);
//   }
//   return Math.min(below, 200);
// }

// // Sizes the board so the whole page fits the window exactly, with no scrolling.
// // On small screens it keeps its natural height instead.
// function fitBinder(el) {
//   if (!el) return;
//   el.style.removeProperty('--pb-h');
//   if (!window.matchMedia('(min-width: 761px)').matches) return;
//   const natural = el.offsetHeight;
//   const top = el.getBoundingClientRect().top + window.scrollY;
//   // A little breathing room for the board's shadow.
//   const height = Math.floor(window.innerHeight - top - spaceBelow(el) - 12);
//   if (height <= natural) return;
//   el.style.setProperty('--pb-h', `${height}px`);
//   // Trust the browser over the estimate: if the page still scrolls, take the difference off.
//   const root = document.scrollingElement || document.documentElement;
//   const overflow = root.scrollHeight - root.clientHeight;
//   if (overflow > 0) {
//     const fitted = Math.floor(height - overflow);
//     if (fitted > natural) el.style.setProperty('--pb-h', `${fitted}px`);
//     else el.style.removeProperty('--pb-h');
//   }
// }

// const BOARD_CSS = `
// .pb { position: relative; display: flex; flex-direction: column; box-sizing: border-box; width: 100%; height: var(--pb-h, auto); margin: 0; padding: 14px; border-radius: 10px; background: repeating-linear-gradient(90deg, rgb(0 0 0 / .05) 0 2px, transparent 2px 9px), linear-gradient(145deg, #b57f49, #8a5a2b 48%, #a8733f); box-shadow: 0 22px 44px rgb(60 35 10 / .32), inset 0 2px 0 rgb(255 255 255 / .25), inset 0 -3px 0 rgb(0 0 0 / .25); animation: pb-in .5s ease backwards; }
// .pb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
// .profile-page .pb-back { display: grid; place-items: center; flex: none; box-sizing: border-box; width: 38px; height: 38px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / .16); color: #fff; cursor: pointer; transition: background .2s ease, transform .2s ease; }
// .profile-page .pb-back:hover { background: rgb(255 255 255 / .3); transform: translateX(-2px); }
// .profile-page .pb-back:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
// .profile-page .pb-back.is-plain { margin-bottom: 14px; background: var(--md-primary-c, #eee7ff); color: var(--md-on-primary-c, #3b2778); }
// .profile-page .pb .pb-back { align-self: flex-start; margin-top: 6px; background: rgb(255 250 240 / .7); color: #4b2e12; box-shadow: 0 3px 5px rgb(60 30 0 / .3); }
// .profile-page .pb .pb-back:hover { background: #fffaf0; transform: translateX(-2px); }
// .profile-page .pb .pb-back:focus-visible { outline-color: #4b2e12; }

// /* The cork itself */
// .pb-cork { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; box-sizing: border-box; padding: 10px 28px 34px; border-radius: 4px; background-color: #d2a06a; background-image: radial-gradient(circle at 20% 12%, rgb(255 235 190 / .38), transparent 55%), radial-gradient(rgb(110 64 26 / .38) 1px, transparent 1.6px), radial-gradient(rgb(255 228 175 / .45) 1px, transparent 1.7px), radial-gradient(rgb(90 50 18 / .28) 1.6px, transparent 2.2px); background-size: auto, 9px 9px, 14px 14px, 21px 21px; background-position: 0 0, 0 0, 4px 6px, 8px 3px; box-shadow: inset 0 3px 10px rgb(60 30 5 / .45), inset 0 0 0 1px rgb(60 30 5 / .3); }
// .pb-cork > .notice { margin: 0 0 10px; }
// .profile-page .pb-reset { position: absolute; right: 14px; bottom: 8px; z-index: 7; min-height: 0; padding: 4px 12px; border: 0; border-radius: 99px; background: rgb(255 250 240 / .75); color: #4b2e12; font: 500 .76rem Manrope, sans-serif; cursor: pointer; box-shadow: 0 2px 4px rgb(60 30 0 / .25); }
// .profile-page .pb-reset:hover { background: #fffaf0; }
// .profile-page .pb-reset:focus-visible { outline: 2px solid #4b2e12; outline-offset: 2px; }

// /* Tip about moving the notes: small pop-up on the right */
// .pb-hint { position: absolute; top: 14px; right: 16px; z-index: 8; display: flex; flex-direction: column; gap: 4px; width: 210px; box-sizing: border-box; margin: 0; padding: 12px 34px 12px 14px; border-radius: 12px; background: #fffaf0; color: #4b2e12; font: 400 .8rem/1.4 Manrope, sans-serif; box-shadow: 0 10px 22px rgb(60 30 0 / .35), 0 1px 2px rgb(0 0 0 / .2); animation: pb-slide .45s 1.2s cubic-bezier(.3, 1.3, .5, 1) backwards; }
// .pb-hint b { font-weight: 600; font-size: .84rem; }
// .profile-page .pb-hint button { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 22px; height: 22px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: rgb(75 46 18 / .1); color: #4b2e12; font-size: .95rem; line-height: 1; cursor: pointer; }
// .profile-page .pb-hint button:hover { background: rgb(75 46 18 / .2); }
// .profile-page .pb-hint button:focus-visible { outline: 2px solid #4b2e12; outline-offset: 2px; }

// /* Top row: name tag + the two number notes */
// .pb-top { display: flex; align-items: center; gap: 18px; padding: 16px 4px 22px; }
// .pb-note.is-name { flex: 0 1 560px; min-width: 0; }
// .pb-note.is-name .pb-paper { flex-direction: row; align-items: center; gap: 14px; padding: 16px 22px 14px; }
// .pb-avatar { display: grid; place-items: center; flex: none; width: 54px; height: 54px; border: 2px dashed rgb(60 40 80 / .3); border-radius: 50%; background: rgb(255 255 255 / .55); color: #3a2f56; font: 600 1.1rem Manrope, sans-serif; }
// .pb-label { flex: 1; min-width: 0; }
// .profile-page .pb .pb-label h1 { margin: 0 0 6px; color: #3a2f56; font: 600 1.35rem/1.2 Manrope, sans-serif; overflow-wrap: anywhere; }
// .pb-badges { display: flex; flex-wrap: wrap; gap: 6px; }
// .pb-badges span { padding: 3px 10px; border-radius: 99px; background: rgb(43 33 71 / .08); color: #3a2f56; font-size: .74rem; font-weight: 500; }
// .pb-badges .is-active { background: #cdeedb; color: #1c5a37; }
// .pb-badges .is-inactive { background: #fbd9d9; color: #8f2f2f; }

// /* GPA and completed hours: small notes of their own */
// .pb-note.is-stat { flex: none; }
// .pb-stat { align-items: center; justify-content: center; min-width: 112px; padding: 20px 20px 14px; text-align: center; }
// .pb-stat i { color: rgb(52 38 63 / .62); font-size: .78rem; font-style: normal; font-weight: 400; }
// .pb-stat b { color: #3a2f56; font: 600 1.7rem/1.2 Manrope, sans-serif; font-variant-numeric: tabular-nums; }

// /* Personal and Academic: one sticky note each, full of data */
// .pb-sections { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 34px; padding-top: 12px; }
// .pb-sections.is-single { grid-template-columns: minmax(0, 640px); justify-content: center; }
// .pb-sections > .pb-note { align-self: start; height: 100%; max-height: calc(100px + var(--n, 7) * 76px); min-height: 0; }
// .pb-sections .pb-paper { padding: 26px 30px 20px; }
// .pb-mark { display: flex; align-items: center; gap: 9px; width: fit-content; max-width: 100%; box-sizing: border-box; margin: 0 0 6px -8px; padding: 6px 20px 6px 12px; border-radius: .5em .95em .5em .8em; background: var(--hl); color: #3a2f56; font: 600 1.2rem/1.3 Manrope, sans-serif; transform: rotate(-1deg); transform-origin: left center; animation: pb-mark-in .6s calc(.4s + var(--i, 1) * .1s) ease-out backwards; }
// .pb-note.is-personal { --hl: rgb(255 150 80 / .4); }
// .pb-note.is-academic { --hl: rgb(80 150 255 / .32); }
// .pb-mark svg { flex: none; width: 22px; height: 22px; }
// .pb-rows { flex: 1; margin: 0; display: grid; grid-template-rows: repeat(var(--n, 7), minmax(38px, 1fr)); }
// .pb-rows > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 18px; box-sizing: border-box; padding: 3px 2px; border-bottom: 1.5px dashed rgb(60 38 20 / .2); animation: pb-line .4s calc(.5s + var(--r, 0) * .05s) ease backwards; }
// .pb-rows > div:last-child { border-bottom: 0; }
// .pb-rows dt { color: rgb(52 38 63 / .6); font-size: .84rem; font-weight: 400; }
// .pb-rows dd { margin: 0 0 0 auto; min-width: 0; color: #3a2f56; font-size: .98rem; font-weight: 500; text-align: right; overflow-wrap: anywhere; white-space: pre-line; }

// /* A sticky note: the wrapper is what gets moved, the paper floats and sways from the pin */
// .pb-note { position: relative; transition: translate .3s ease; animation: pb-drop .55s calc(.1s + var(--i, 0) * .12s) cubic-bezier(.3, 1.4, .5, 1) backwards; }
// .pb-note.is-dragging { transition: none; }
// .pb-paper { position: relative; box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; border-radius: 3px 3px 10px 3px; background: linear-gradient(to bottom, rgb(255 255 255 / .4), rgb(255 255 255 / 0) 30%), var(--c, #ffe680); box-shadow: 0 10px 14px -7px rgb(55 28 0 / .55), 0 1px 2px rgb(0 0 0 / .2); color: #34263f; transform-origin: 50% 4px; transform: rotate(var(--tilt, 0deg)); animation: pb-sway var(--dur, 6s) ease-in-out var(--delay, 0s) infinite; transition: box-shadow .2s ease; }
// .pb-paper::after { content: ""; position: absolute; right: 0; bottom: 0; width: 30px; height: 30px; border-radius: 0 0 10px 0; background: linear-gradient(135deg, transparent 50%, rgb(0 0 0 / .11) 50%); pointer-events: none; }
// /* Picked up: the note stops swaying and lifts off the board */
// .pb-note.is-dragging .pb-paper { animation-play-state: paused; box-shadow: 0 22px 26px -10px rgb(55 28 0 / .6), 0 2px 4px rgb(0 0 0 / .2); }

// /* Kinds of paper */
// .kind-index .pb-paper { border-radius: 2px; background: linear-gradient(#e58080, #e58080) 0 30px / 100% 1.5px no-repeat, repeating-linear-gradient(to bottom, transparent 0 21px, rgb(90 140 200 / .28) 21px 22px) 0 31px / 100% 100% no-repeat, var(--c, #fffdf5); }
// .kind-index .pb-paper::after { display: none; }
// .kind-index .pb-stat { padding-top: 24px; }
// .kind-tape .pb-paper { border-radius: 2px 2px 14px 2px; }

// /* Cute pins */
// .pb-pin { position: absolute; z-index: 3; top: -13px; left: 50%; display: grid; place-items: center; width: 32px; height: 32px; margin-left: -16px; border-radius: 50%; background: radial-gradient(circle at 32% 26%, rgb(255 255 255 / .85) 0 10%, transparent 11%), radial-gradient(circle at 62% 72%, rgb(0 0 0 / .3), transparent 65%), var(--pin, #e8554e); box-shadow: 0 5px 6px rgb(40 20 0 / .4), inset 0 -2px 3px rgb(0 0 0 / .22); animation: pb-pin-in .4s calc(.4s + var(--i, 0) * .12s) cubic-bezier(.3, 1.7, .5, 1) backwards; }
// .pb-pin b { font: 400 16px/1 "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; pointer-events: none; }
// /* Washi tape */
// .pb-tape { position: absolute; z-index: 3; top: -11px; left: 50%; width: 76px; height: 24px; margin-left: -38px; background: repeating-linear-gradient(45deg, rgb(255 255 255 / .6) 0 6px, rgb(255 255 255 / .38) 6px 12px); box-shadow: 0 1px 3px rgb(0 0 0 / .22); transform: rotate(-3deg); animation: pb-pin-in .4s calc(.4s + var(--i, 0) * .12s) cubic-bezier(.3, 1.7, .5, 1) backwards; }
// .pb-pin, .pb-tape { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
// .pb-note.is-dragging .pb-pin, .pb-note.is-dragging .pb-tape { cursor: grabbing; }
// .pb-pin:focus-visible, .pb-tape:focus-visible { outline: 2px solid #4b2e12; outline-offset: 3px; }
// .pb-empty { margin: 0; padding: 40px 24px; border-radius: 14px; background: var(--t-card, #fff); color: var(--md-on-surface-v, #6a657c); text-align: center; }

// @keyframes pb-in { from { opacity: 0; } }
// @keyframes pb-sway { 0%, 100% { transform: rotate(calc(var(--tilt, 0deg) - var(--amp, 1deg))) translateY(0); } 50% { transform: rotate(calc(var(--tilt, 0deg) + var(--amp, 1deg))) translateY(-4px); } }
// @keyframes pb-drop { from { opacity: 0; transform: translateY(-26px) scale(.9); } }
// @keyframes pb-pin-in { from { opacity: 0; transform: translateY(-14px) scale(.4); } }
// @keyframes pb-line { from { opacity: 0; transform: translateX(12px); } }
// @keyframes pb-slide { from { opacity: 0; transform: translateX(28px); } }
// @keyframes pb-mark-in { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
// @media (max-width: 760px) {
//   .pb { height: auto; padding: 10px; }
//   .pb-cork { padding: 8px 12px 34px; }
//   .pb-hint { position: relative; top: auto; right: auto; width: auto; margin-top: 18px; }
//   .profile-page .pb-reset { bottom: 4px; }
//   .pb-top { flex-wrap: wrap; gap: 18px; padding-bottom: 18px; }
//   .pb-note.is-name { flex-basis: calc(100% - 56px); }
//   .pb-note.is-name .pb-paper { flex-wrap: wrap; }
//   .pb-sections, .pb-sections.is-single { grid-template-columns: 1fr; grid-template-rows: none; gap: 34px; }
//   .pb-sections > .pb-note { height: auto; max-height: none; }
//   .pb-sections .pb-paper { padding: 24px 20px 18px; }
//   .pb-rows { grid-template-rows: none; grid-auto-rows: minmax(40px, auto); }
// }
// @media (prefers-reduced-motion: reduce) { .pb, .pb * { animation: none !important; transition: none !important; } }
// `;

// export default function ProfilePage({base, token, user, onBackToDashboard}) {
//   const [profile, setProfile] = useState(null);
//   const [loading, setLoading] = useState(true);
//   const [error, setError] = useState('');
//   const [reload, setReload] = useState(0);
//   const [offsets, setOffsets] = useState(loadOffsets);
//   const [topNote, setTopNote] = useState('');
//   const [showHint, setShowHint] = useState(() => {
//     try { return window.localStorage.getItem(HINT_KEY) !== '1'; } catch { return true; }
//   });
//   const binder = useRef(null);

//   const dismissHint = () => {
//     setShowHint(false);
//     try { window.localStorage.setItem(HINT_KEY, '1'); } catch { /* storage unavailable: tip will just show again next visit */ }
//   };

//   // Remember where the notes were left.
//   useEffect(() => {
//     try { window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(offsets)); } catch { /* storage unavailable: layout just won't persist */ }
//   }, [offsets]);

//   const layout = {
//     offsets,
//     top: topNote,
//     raise: setTopNote,
//     move: useCallback((id, position) => setOffsets(current => ({...current, [id]: position})), []),
//   };
//   const resetLayout = () => { setOffsets({}); setTopNote(''); };

//   const loadProfile = useCallback(async () => {
//     setLoading(true);
//     setError('');
//     try {
//       const response = await fetch(`${base.replace(/\/$/, '')}/api/auth/profile`, {
//         headers: token ? {Authorization: `Bearer ${token}`} : {}
//       });
//       const data = await response.json();
//       if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load your profile.');
//       setProfile(data);
//     } catch (err) {
//       setProfile(null);
//       setError(err.message || 'We couldn’t load your profile.');
//     } finally {
//       setLoading(false);
//     }
//   }, [base, token]);

//   useEffect(() => {
//     loadProfile();
//   }, [loadProfile, reload]);

//   const display = profile || user || {};
//   const name = display.name || display.fullName || 'Your profile';
//   const fields = profileFields(profile);
//   const roleKey = normalizeRole(display.role || user?.role);
//   const profileRole = roleNames[roleKey] || 'University account';
//   const theme = ROLE_THEMES[roleKey] || DEFAULT_THEME;
//   const statusField = fields.find(field => field.key === 'isActive');
//   const isNormalStudent = roleKey === 'normal-student';
//   const isStaff = ['administrator', 'coordinator', 'advisor'].includes(roleKey);
//   const pages = binderPages(fields, name, !(isNormalStudent || isStaff));
//   const stats = COVER_STATS.map(key => fields.find(field => field.key === key)).filter(Boolean);
//   const studentId = fields.find(field => field.key === 'studentId')?.value;
//   const rowCount = Math.max(1, ...pages.map(page => page.fields.length));
//   const moved = Object.values(offsets).some(o => o && (o.x || o.y));

//   // Fit the board to the window now, whenever the window changes, and again once the fonts have loaded.
//   useLayoutEffect(() => {
//     if (loading || !binder.current) return undefined;
//     const fit = () => fitBinder(binder.current);
//     fit();
//     window.addEventListener('resize', fit);
//     document.fonts?.ready.then(fit);
//     return () => window.removeEventListener('resize', fit);
//   }, [loading, profile, error, rowCount, showHint]);

//   return (
//     <section className="profile-page" data-enhanced aria-label="My profile">
//       <style>{BOARD_CSS}</style>

//       {loading ? (
//         <>
//           <BackButton onBack={onBackToDashboard} plain/>
//           <div className="profile-feedback profile-loading" role="status">
//             <span className="transcript-spinner" />
//             Loading your profile…
//           </div>
//         </>
//       ) : error && !profile ? (
//         <>
//           <BackButton onBack={onBackToDashboard} plain/>
//           <div className="notice error-notice profile-error-card" role="alert">
//             <span className="notice-icon">!</span>
//             <div>
//               <b>We couldn’t load your profile</b>
//               <p>{error}</p>
//               <button type="button" className="quiet-button" onClick={() => setReload((value) => value + 1)}>
//                 Try again
//               </button>
//             </div>
//           </div>
//         </>
//       ) : (
//         <article className="pb" ref={binder}>
//           <div className="pb-cork">
//             <header className="pb-top">
//               <BackButton onBack={onBackToDashboard}/>
//               <Sticky id="name" index={0} look={NOTE_LOOKS.name} emoji={theme.charm} layout={layout}>
//                 <div className="pb-paper">
//                   <span className="pb-avatar" aria-hidden="true">{initials(name)}</span>
//                   <div className="pb-label">
//                     <h1 id="full-profile-title">{name}</h1>
//                     <div className="pb-badges">
//                       <span>{profileRole}</span>
//                       {studentId && <span>ID {studentId}</span>}
//                       {statusField && <span className={statusField.value === 'Active' ? 'is-active' : 'is-inactive'}>{statusField.value}</span>}
//                     </div>
//                   </div>
//                 </div>
//               </Sticky>
//               {stats.map((field, i) => <StatNote key={field.key} field={field} index={i + 1} layout={layout} emoji={i ? '✅' : '⭐'}/>)}
//             </header>
//             {error && <p className="notice error-notice" role="alert">{error}</p>}
//             <BoardSections pages={pages} theme={theme} layout={layout}/>
//             {showHint && <aside className="pb-hint" role="note">
//               <button type="button" onClick={dismissHint} aria-label="Dismiss tip" title="Dismiss">×</button>
//               <b><span aria-hidden="true">💡</span> Tip</b>
//               <span>Drag the notes by their pins or tape to arrange the board your way.</span>
//             </aside>}
//             {moved && <button type="button" className="pb-reset" onClick={resetLayout}>Reset layout</button>}
//           </div>
//         </article>
//       )}
//     </section>
//   );
// }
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
  if (HIDDEN.has(key) || key === '_id' || key === 'id' || /updated/i.test(key)) return false;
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

// Shown on the name tag already (or repeating what it says), so not listed again on the notes.
const ON_COVER = ['name', 'role', 'isActive', 'studentId', 'studentType'];
// These two get a sticky note of their own.
const COVER_STATS = ['gpa', 'completedHours'];

// Cute pins for every role: the name tag gets the "charm", Personal gets the first pin.
const ROLE_THEMES = {
  'normal-student': {charm: '🎒', pins: ['⭐', '📚']},
  'advising-student': {charm: '🎓', pins: ['💡', '🧭']},
  advisor: {charm: '🧭', pins: ['☕', '💡']},
  coordinator: {charm: '🚩', pins: ['🎯', '🗂️']},
  administrator: {charm: '👑', pins: ['🔑', '🏆']}
};
const DEFAULT_THEME = {charm: '📌', pins: ['⭐', '🍀']};

// Every note has its own colour, tilt, sway and kind of paper.
//   classic = plain sticky note held by a push-pin
//   index   = ruled index card held by a push-pin
//   tape    = sticky note held by a strip of washi tape
// Whatever holds the note (pin or tape) is also the handle you drag it by.
const NOTE_LOOKS = {
  name: {kind: 'classic', '--c': '#ffd6e0', '--pin': '#e8554e', '--tilt': '-.6deg', '--amp': '.7deg', '--dur': '7.4s', '--delay': '-1.2s'},
  gpa: {kind: 'index', '--c': '#fffdf5', '--pin': '#3fa66b', '--tilt': '2deg', '--amp': '1.2deg', '--dur': '6.6s', '--delay': '-.8s'},
  completedHours: {kind: 'tape', '--c': '#c9ecd9', '--pin': '#3fa66b', '--tilt': '-2.2deg', '--amp': '1.3deg', '--dur': '7s', '--delay': '-3s'},
  personal: {kind: 'classic', '--c': '#ffe680', '--pin': '#3f8fe0', '--tilt': '-1.3deg', '--amp': '1.1deg', '--dur': '6.2s', '--delay': '0s'},
  academic: {kind: 'tape', '--c': '#bfe0ff', '--pin': '#ec6fa9', '--tilt': '1.2deg', '--amp': '1.1deg', '--dur': '6.8s', '--delay': '-2.4s'}
};

// Two sticky notes: Personal on the left, Academic on the right.
// Your advisor lives with the people details; schedule and study group live with the academics.
// Fields with nothing to show are left out, so each role only sees what applies.
function binderPages(fields, name, showAdditional) {
  const shown = fields.filter(field => !ON_COVER.includes(field.key) && !COVER_STATS.includes(field.key) && !/reason|updated/i.test(field.key) && !(field.key === 'fullName' && field.value === name));
  const group = id => PROFILE_GROUPS.find(item => item.id === id).keys;
  const leftKeys = [...group('account'), 'assignedAdvisorName', 'assignedAdvisorEmail'];
  const left = shown.filter(field => leftKeys.includes(field.key));
  const right = shown.filter(field => !leftKeys.includes(field.key) && (GROUPED_KEYS.has(field.key) || field.key === 'studyGroup'));
  const extras = showAdditional ? shown.filter(field => !GROUPED_KEYS.has(field.key) && field.key !== 'studyGroup') : [];
  // Anything we don't know about goes on whichever note is shorter, so the board stays level.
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
  return <button type="button" className={`pb-back${plain ? ' is-plain' : ''}`} onClick={onBack} aria-label="Back to previous section" title="Back to previous section">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
  </button>;
}

// ---- Moving notes around ---------------------------------------------------
// Each note remembers how far it has been moved from its starting spot ({x, y} in px).
const LAYOUT_KEY = 'profile-board-layout-v1';
const HINT_KEY = 'profile-board-hint-dismissed';
const NOTE_SIZE_KEY = 'profile-board-note-sizes-v1';

function loadOffsets() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

function loadNoteSizes() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(NOTE_SIZE_KEY) || '{}');
    if (!saved || typeof saved !== 'object') return {};
    return Object.fromEntries(['name', 'gpa', 'completedHours', 'personal', 'academic']
      .filter(id => {
        const size = saved[id];
        const minHeight = id === 'gpa' || id === 'completedHours' ? 72 : id === 'name' ? 90 : 180;
        const minWidth = id === 'gpa' || id === 'completedHours' ? 112 : 240;
        return size && Number.isFinite(size.height) && size.height >= minHeight
          && Number.isFinite(size.width) && size.width >= minWidth;
      })
      .map(id => [id, saved[id]]));
  } catch {
    return {};
  }
}

function clampTo(value, a, b) {
  return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
}

function NoteResizeHandle({id, title, noteRef, size, layout}) {
  const drag = useRef(null);
  const isStat = id === 'gpa' || id === 'completedHours';
  const minHeight = isStat ? 72 : id === 'name' ? 90 : 180;
  const minWidth = isStat ? 112 : 240;
  const limits = () => {
    const note = noteRef.current;
    const cork = note?.closest('.pb-cork');
    if (!note || !cork) return {width: Math.max(minWidth, window.innerWidth - 40), height: Math.max(minHeight, window.innerHeight - 160)};
    const noteRect = note.getBoundingClientRect();
    const corkRect = cork.getBoundingClientRect();
    const otherNote = [...note.parentElement.children].find(child => child !== note && child.classList.contains('pb-note'));
    let maxWidth = corkRect.right - noteRect.left - 20;
    if (otherNote) {
      const otherRect = otherNote.getBoundingClientRect();
      const overlapsVertically = noteRect.top < otherRect.bottom && noteRect.bottom > otherRect.top;
      if (overlapsVertically && otherRect.left > noteRect.left) maxWidth = Math.min(maxWidth, otherRect.left - noteRect.left - 20);
    }
    return {
      width: Math.max(minWidth, noteRect.width, Math.floor(maxWidth)),
      height: Math.max(minHeight, noteRect.height, Math.floor(corkRect.bottom - noteRect.top - 24)),
    };
  };
  const currentSize = () => {
    const rect = noteRef.current?.getBoundingClientRect();
    return {
      width: size?.width || rect?.width || minWidth,
      height: size?.height || rect?.height || minHeight,
    };
  };
  const onPointerDown = event => {
    if (event.button > 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {x: event.clientX, y: event.clientY, ...currentSize(), max: limits()};
    layout.raise(id);
  };
  const onPointerMove = event => {
    if (!drag.current) return;
    layout.resize(id, {
      width: clampTo(drag.current.width + event.clientX - drag.current.x, minWidth, drag.current.max.width),
      height: clampTo(drag.current.height + event.clientY - drag.current.y, minHeight, drag.current.max.height),
    });
  };
  const endResize = () => { drag.current = null; };
  const onKeyDown = event => {
    const step = event.shiftKey ? 60 : 20;
    const size = currentSize();
    const delta = event.key === 'ArrowDown' ? {height: step} : event.key === 'ArrowUp' ? {height: -step}
      : event.key === 'ArrowRight' ? {width: step} : event.key === 'ArrowLeft' ? {width: -step} : null;
    if (!delta) return;
    event.preventDefault();
    const max = limits();
    layout.resize(id, {
      width: clampTo(size.width + (delta.width || 0), minWidth, max.width),
      height: clampTo(size.height + (delta.height || 0), minHeight, max.height),
    });
  };
  const current = currentSize();
  return <button type="button" className="pb-resize"
    aria-label={`Resize ${title} note. Current size ${Math.round(current.width)} by ${Math.round(current.height)} pixels.`}
    title="Drag to resize; use arrow keys to adjust"
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endResize}
    onPointerCancel={endResize} onLostPointerCapture={endResize} onKeyDown={onKeyDown}/>;
}

// A sticky note. Grab its pin (or tape) to move it anywhere on the cork board.
// Arrow keys move it too when the pin is focused (hold Shift for bigger steps).
function Sticky({id, index, look, emoji, layout, className = '', resizable = false, resizeTitle, children}) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [dragging, setDragging] = useState(false);
  const {kind = 'classic', ...vars} = look;
  const offset = layout.offsets[id] || {x: 0, y: 0};
  const size = resizable ? layout.sizes[id] : null;

  // How far this note can still move in each direction while staying on the cork.
  const limits = () => {
    const cork = ref.current?.closest('.pb-cork');
    if (!cork) return null;
    const c = cork.getBoundingClientRect();
    const r = ref.current.getBoundingClientRect();
    return {
      minX: offset.x + c.left - r.left, maxX: offset.x + c.right - r.right,
      minY: offset.y + c.top - r.top, maxY: offset.y + c.bottom - r.bottom
    };
  };

  const onPointerDown = event => {
    if (event.button > 0) return;
    const lim = limits();
    if (!lim) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y, lim};
    setDragging(true);
    layout.raise(id);
  };
  const onPointerMove = event => {
    const d = drag.current;
    if (!d) return;
    layout.move(id, {
      x: clampTo(d.ox + event.clientX - d.x, d.lim.minX, d.lim.maxX),
      y: clampTo(d.oy + event.clientY - d.y, d.lim.minY, d.lim.maxY)
    });
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = event => {
    const step = event.shiftKey ? 40 : 12;
    const move = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[event.key];
    if (!move) return;
    event.preventDefault();
    const lim = limits();
    if (!lim) return;
    layout.raise(id);
    layout.move(id, {x: clampTo(offset.x + move[0], lim.minX, lim.maxX), y: clampTo(offset.y + move[1], lim.minY, lim.maxY)});
  };

  const handleProps = {
    role: 'button', tabIndex: 0, title: 'Drag to move',
    'aria-label': 'Move note. Drag, or use the arrow keys.',
    onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag, onKeyDown
  };

  return <div ref={ref}
    className={`pb-note is-${id} kind-${kind}${dragging ? ' is-dragging' : ''}${size ? ' is-resized' : ''} ${className}`}
    style={{...vars, '--i': index, ...(size ? {height: `${size.height}px`, width: `${size.width}px`} : {}), translate: `${offset.x}px ${offset.y}px`, zIndex: layout.top === id ? 6 : undefined}}>
    {kind === 'tape'
      ? <span className="pb-tape" {...handleProps}/>
      : <span className="pb-pin" {...handleProps}><b aria-hidden="true">{emoji}</b></span>}
    {children}
    {resizable && <NoteResizeHandle id={id} title={resizeTitle || id} noteRef={ref} size={size} layout={layout}/>}
  </div>;
}

function StatNote({field, index, layout, emoji}) {
  return <Sticky id={field.key} index={index} look={NOTE_LOOKS[field.key]} emoji={emoji} layout={layout} className="is-stat" resizable resizeTitle={field.label}>
    <div className="pb-paper pb-stat">
      <i>{field.label}</i>
      <b><CountUp value={field.value}/></b>
    </div>
  </Sticky>;
}

function BoardSections({pages, theme, layout}) {
  if (!pages.length) return <p className="pb-empty">No additional account details are available.</p>;
  let order = 0;
  return <div className={`pb-sections${pages.length === 1 ? ' is-single' : ''}`}>
    {pages.map((page, pageIndex) => <Sticky key={page.id} id={page.id} index={pageIndex + 1} look={NOTE_LOOKS[page.id] || NOTE_LOOKS.academic} emoji={theme.pins[pageIndex % theme.pins.length]} layout={layout} resizable resizeTitle={page.title}>
      <section className="pb-paper" aria-labelledby={`pb-h-${page.id}`}>
        <h2 className="pb-mark" id={`pb-h-${page.id}`}><ProfileSectionIcon section={page.icon}/><span>{page.title}</span></h2>
        <dl className="pb-rows">
          {page.fields.map(field => <div key={field.key} style={{'--r': order++}}>
            <dt>{field.label}</dt><dd>{field.value}</dd>
          </div>)}
        </dl>
      </section>
    </Sticky>)}
  </div>;
}

// How much room is left under the board (footer, page padding), so the whole page can fit the screen.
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

// Sizes the board so the whole page fits the window exactly, with no scrolling.
// On small screens it keeps its natural height instead.
function fitBinder(el) {
  if (!el) return;
  el.style.removeProperty('--pb-h');
  if (!window.matchMedia('(min-width: 761px)').matches) return;
  const natural = el.offsetHeight;
  const top = el.getBoundingClientRect().top + window.scrollY;
  // A little breathing room for the board's shadow.
  const height = Math.floor(window.innerHeight - top - spaceBelow(el) - 12);
  if (height <= natural) return;
  el.style.setProperty('--pb-h', `${height}px`);
  // Trust the browser over the estimate: if the page still scrolls, take the difference off.
  const root = document.scrollingElement || document.documentElement;
  const overflow = root.scrollHeight - root.clientHeight;
  if (overflow > 0) {
    const fitted = Math.floor(height - overflow);
    if (fitted > natural) el.style.setProperty('--pb-h', `${fitted}px`);
    else el.style.removeProperty('--pb-h');
  }
}

const BOARD_CSS = `
.pb { position: relative; display: flex; flex-direction: column; box-sizing: border-box; width: 100%; height: var(--pb-h, auto); margin: 0; padding: 14px; border-radius: 10px; background: repeating-linear-gradient(90deg, rgb(0 0 0 / .05) 0 2px, transparent 2px 9px), linear-gradient(145deg, #b57f49, #8a5a2b 48%, #a8733f); box-shadow: 0 22px 44px rgb(60 35 10 / .32), inset 0 2px 0 rgb(255 255 255 / .25), inset 0 -3px 0 rgb(0 0 0 / .25); animation: pb-in .5s ease backwards; font-family: var(--md-font-family, inherit); }
.pb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.profile-page .pb-back { display: grid; place-items: center; flex: none; box-sizing: border-box; width: 38px; height: 38px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / .16); color: #fff; cursor: pointer; transition: background .2s ease, transform .2s ease; }
.profile-page .pb-back:hover { background: rgb(255 255 255 / .3); transform: translateX(-2px); }
.profile-page .pb-back:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.profile-page .pb-back.is-plain { margin-bottom: 14px; background: var(--md-primary-c, #eee7ff); color: var(--md-on-primary-c, #3b2778); }
.profile-page .pb .pb-back { align-self: flex-start; margin-top: 6px; background: rgb(255 250 240 / .7); color: #4b2e12; box-shadow: 0 3px 5px rgb(60 30 0 / .3); }
.profile-page .pb .pb-back:hover { background: #fffaf0; transform: translateX(-2px); }
.profile-page .pb .pb-back:focus-visible { outline-color: #4b2e12; }

/* The cork itself */
.pb-cork { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; box-sizing: border-box; padding: 10px 28px 34px; border-radius: 4px; background-color: #d2a06a; background-image: radial-gradient(circle at 20% 12%, rgb(255 235 190 / .38), transparent 55%), radial-gradient(rgb(110 64 26 / .38) 1px, transparent 1.6px), radial-gradient(rgb(255 228 175 / .45) 1px, transparent 1.7px), radial-gradient(rgb(90 50 18 / .28) 1.6px, transparent 2.2px); background-size: auto, 9px 9px, 14px 14px, 21px 21px; background-position: 0 0, 0 0, 4px 6px, 8px 3px; box-shadow: inset 0 3px 10px rgb(60 30 5 / .45), inset 0 0 0 1px rgb(60 30 5 / .3); }
.pb-cork > .notice { margin: 0 0 10px; }
.profile-page .pb-reset { position: absolute; right: 14px; bottom: 8px; z-index: 7; min-height: 0; padding: 4px 12px; border: 0; border-radius: 99px; background: rgb(255 250 240 / .75); color: #4b2e12; font: 500 .76rem var(--md-font-family, sans-serif); cursor: pointer; box-shadow: 0 2px 4px rgb(60 30 0 / .25); }
.profile-page .pb-reset:hover { background: #fffaf0; }
.profile-page .pb-reset:focus-visible { outline: 2px solid #4b2e12; outline-offset: 2px; }

/* Tip about moving the notes: small pop-up on the right */
.pb-hint { position: absolute; top: 14px; right: 16px; z-index: 8; display: flex; flex-direction: column; gap: 4px; width: 210px; box-sizing: border-box; margin: 0; padding: 12px 34px 12px 14px; border-radius: 12px; background: #fffaf0; color: #4b2e12; font: 400 .8rem/1.4 var(--md-font-family, sans-serif); box-shadow: 0 10px 22px rgb(60 30 0 / .35), 0 1px 2px rgb(0 0 0 / .2); animation: pb-slide .45s 1.2s cubic-bezier(.3, 1.3, .5, 1) backwards; }
.pb-hint b { font-weight: 600; font-size: .84rem; }
.profile-page .pb-hint button { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 22px; height: 22px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: rgb(75 46 18 / .1); color: #4b2e12; font-size: .95rem; line-height: 1; cursor: pointer; }
.profile-page .pb-hint button:hover { background: rgb(75 46 18 / .2); }
.profile-page .pb-hint button:focus-visible { outline: 2px solid #4b2e12; outline-offset: 2px; }

/* Top row: name tag + the two number notes */
.pb-top { display: flex; align-items: center; gap: 18px; padding: 16px 4px 22px; }
.pb-top > .pb-note.is-resized { flex: none; max-width: none; }
.pb-note.is-name { flex: 0 1 560px; min-width: 0; }
.pb-note.is-name .pb-paper { flex-direction: row; align-items: center; gap: 14px; padding: 16px 22px 14px; }
.pb-avatar { display: grid; place-items: center; flex: none; width: 54px; height: 54px; border: 2px dashed rgb(60 40 80 / .3); border-radius: 50%; background: rgb(255 255 255 / .55); color: #3a2f56; font: 600 1.1rem var(--md-font-family, sans-serif); }
.pb-label { flex: 1; min-width: 0; }
.profile-page .pb .pb-label h1 { margin: 0 0 6px; color: #3a2f56; font: 600 1.35rem/1.2 var(--md-font-family, sans-serif); overflow-wrap: anywhere; }
.pb-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.pb-badges span { padding: 3px 10px; border-radius: 99px; background: rgb(43 33 71 / .08); color: #3a2f56; font-size: .74rem; font-weight: 500; }
.pb-badges .is-active { background: #cdeedb; color: #1c5a37; }
.pb-badges .is-inactive { background: #fbd9d9; color: #8f2f2f; }

/* GPA and completed hours: small notes of their own */
.pb-note.is-stat { flex: none; }
.pb-stat { align-items: center; justify-content: center; min-width: 112px; padding: 20px 20px 14px; text-align: center; }
.pb-stat i { color: rgb(52 38 63 / .62); font-size: .78rem; font-style: normal; font-weight: 400; }
.pb-stat b { color: #3a2f56; font: 600 1.7rem/1.2 var(--md-font-family, sans-serif); font-variant-numeric: tabular-nums; }

/* Personal and Academic: one sticky note each, full of data */
.pb-sections { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 34px; padding-top: 12px; }
.pb-sections.is-single { grid-template-columns: minmax(0, 640px); justify-content: center; }
.pb-sections > .pb-note { align-self: start; height: 100%; max-height: calc(100px + var(--n, 7) * 76px); min-height: 0; }
.pb-sections > .pb-note.is-resized { max-height: none; max-width: none; }
.pb-note.is-resized .pb-paper { height: 100%; min-height: 0; overflow: auto; }
.pb-sections .pb-paper { padding: 26px 30px 38px; }
.pb-resize { position: absolute; z-index: 4; right: 5px; bottom: 5px; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: rgb(255 255 255 / .42); color: rgb(52 38 63 / .68); cursor: nwse-resize; touch-action: none; }
.pb-resize::before { content: ""; width: 9px; height: 9px; border-right: 2px solid currentColor; border-bottom: 2px solid currentColor; }
.pb-resize:hover, .pb-resize:focus-visible { background: rgb(255 255 255 / .76); color: #34263f; outline: 2px solid rgb(58 47 86 / .65); outline-offset: 1px; }
.pb-mark { display: flex; align-items: center; gap: 9px; width: fit-content; max-width: 100%; box-sizing: border-box; margin: 0 0 6px -8px; padding: 6px 20px 6px 12px; border-radius: .5em .95em .5em .8em; background: var(--hl); color: #3a2f56; font: 600 1.2rem/1.3 var(--md-font-family, sans-serif); transform: rotate(-1deg); transform-origin: left center; animation: pb-mark-in .6s calc(.4s + var(--i, 1) * .1s) ease-out backwards; }
.pb-note.is-personal { --hl: rgb(255 150 80 / .4); }
.pb-note.is-academic { --hl: rgb(80 150 255 / .32); }
.pb-mark svg { flex: none; width: 22px; height: 22px; }
.pb-rows { flex: 1; margin: 0; display: grid; grid-template-rows: repeat(var(--n, 7), minmax(38px, 1fr)); }
.pb-rows > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 18px; box-sizing: border-box; padding: 3px 2px; border-bottom: 1.5px dashed rgb(60 38 20 / .2); animation: pb-line .4s calc(.5s + var(--r, 0) * .05s) ease backwards; }
.pb-rows > div:last-child { border-bottom: 0; }
.pb-rows dt { color: rgb(52 38 63 / .6); font-size: .84rem; font-weight: 400; }
.pb-rows dd { margin: 0 0 0 auto; min-width: 0; color: #3a2f56; font-size: .98rem; font-weight: 500; text-align: right; overflow-wrap: anywhere; white-space: pre-line; }

/* A sticky note: the wrapper is what gets moved, the paper floats and sways from the pin */
.pb-note { position: relative; transition: translate .3s ease; animation: pb-drop .55s calc(.1s + var(--i, 0) * .12s) cubic-bezier(.3, 1.4, .5, 1) backwards; }
.pb-note.is-dragging { transition: none; }
.pb-paper { position: relative; box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; border-radius: 3px 3px 10px 3px; background: linear-gradient(to bottom, rgb(255 255 255 / .4), rgb(255 255 255 / 0) 30%), var(--c, #ffe680); box-shadow: 0 10px 14px -7px rgb(55 28 0 / .55), 0 1px 2px rgb(0 0 0 / .2); color: #34263f; transform-origin: 50% 4px; transform: rotate(var(--tilt, 0deg)); animation: pb-sway var(--dur, 6s) ease-in-out var(--delay, 0s) infinite; transition: box-shadow .2s ease; }
.pb-paper::after { content: ""; position: absolute; right: 0; bottom: 0; width: 30px; height: 30px; border-radius: 0 0 10px 0; background: linear-gradient(135deg, transparent 50%, rgb(0 0 0 / .11) 50%); pointer-events: none; }
/* Picked up: the note stops swaying and lifts off the board */
.pb-note.is-dragging .pb-paper { animation-play-state: paused; box-shadow: 0 22px 26px -10px rgb(55 28 0 / .6), 0 2px 4px rgb(0 0 0 / .2); }

/* Kinds of paper */
.kind-index .pb-paper { border-radius: 2px; background: linear-gradient(#e58080, #e58080) 0 30px / 100% 1.5px no-repeat, repeating-linear-gradient(to bottom, transparent 0 21px, rgb(90 140 200 / .28) 21px 22px) 0 31px / 100% 100% no-repeat, var(--c, #fffdf5); }
.kind-index .pb-paper::after { display: none; }
.kind-index .pb-stat { padding-top: 24px; }
.kind-tape .pb-paper { border-radius: 2px 2px 14px 2px; }

/* Cute pins */
.pb-pin { position: absolute; z-index: 3; top: -13px; left: 50%; display: grid; place-items: center; width: 32px; height: 32px; margin-left: -16px; border-radius: 50%; background: radial-gradient(circle at 32% 26%, rgb(255 255 255 / .85) 0 10%, transparent 11%), radial-gradient(circle at 62% 72%, rgb(0 0 0 / .3), transparent 65%), var(--pin, #e8554e); box-shadow: 0 5px 6px rgb(40 20 0 / .4), inset 0 -2px 3px rgb(0 0 0 / .22); animation: pb-pin-in .4s calc(.4s + var(--i, 0) * .12s) cubic-bezier(.3, 1.7, .5, 1) backwards; }
.pb-pin b { font: 400 16px/1 "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; pointer-events: none; }
/* Washi tape */
.pb-tape { position: absolute; z-index: 3; top: -11px; left: 50%; width: 76px; height: 24px; margin-left: -38px; background: repeating-linear-gradient(45deg, rgb(255 255 255 / .6) 0 6px, rgb(255 255 255 / .38) 6px 12px); box-shadow: 0 1px 3px rgb(0 0 0 / .22); transform: rotate(-3deg); animation: pb-pin-in .4s calc(.4s + var(--i, 0) * .12s) cubic-bezier(.3, 1.7, .5, 1) backwards; }
.pb-pin, .pb-tape { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
.pb-note.is-dragging .pb-pin, .pb-note.is-dragging .pb-tape { cursor: grabbing; }
.pb-pin:focus-visible, .pb-tape:focus-visible { outline: 2px solid #4b2e12; outline-offset: 3px; }
.pb-empty { margin: 0; padding: 40px 24px; border-radius: 14px; background: var(--t-card, #fff); color: var(--md-on-surface-v, #6a657c); text-align: center; }

@keyframes pb-in { from { opacity: 0; } }
@keyframes pb-sway { 0%, 100% { transform: rotate(calc(var(--tilt, 0deg) - var(--amp, 1deg))) translateY(0); } 50% { transform: rotate(calc(var(--tilt, 0deg) + var(--amp, 1deg))) translateY(-4px); } }
@keyframes pb-drop { from { opacity: 0; transform: translateY(-26px) scale(.9); } }
@keyframes pb-pin-in { from { opacity: 0; transform: translateY(-14px) scale(.4); } }
@keyframes pb-line { from { opacity: 0; transform: translateX(12px); } }
@keyframes pb-slide { from { opacity: 0; transform: translateX(28px); } }
@keyframes pb-mark-in { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@media (max-width: 760px) {
  .pb { height: auto; padding: 10px; }
  .pb-cork { padding: 8px 12px 34px; }
  .pb-hint { position: relative; top: auto; right: auto; width: auto; margin-top: 18px; }
  .profile-page .pb-reset { bottom: 4px; }
  .pb-top { flex-wrap: wrap; gap: 18px; padding-bottom: 18px; }
  .pb-note.is-name { flex-basis: calc(100% - 56px); }
  .pb-note.is-name .pb-paper { flex-wrap: wrap; }
  .pb-top > .pb-note.is-resized { max-width: 100%; }
  .pb-sections, .pb-sections.is-single { grid-template-columns: 1fr; grid-template-rows: none; gap: 34px; }
  .pb-sections > .pb-note { height: auto; max-height: none; }
  .pb-sections > .pb-note.is-resized { max-width: 100%; }
  .pb-sections .pb-paper { padding: 24px 20px 36px; }
  .pb-rows { grid-template-rows: none; grid-auto-rows: minmax(40px, auto); }
}
@media (prefers-reduced-motion: reduce) { .pb, .pb * { animation: none !important; transition: none !important; } }
`;

export default function ProfilePage({base, token, user, onBackToDashboard}) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [offsets, setOffsets] = useState(loadOffsets);
  const [noteSizes, setNoteSizes] = useState(loadNoteSizes);
  const [topNote, setTopNote] = useState('');
  const [showHint, setShowHint] = useState(() => {
    try { return window.localStorage.getItem(HINT_KEY) !== '1'; } catch { return true; }
  });
  const binder = useRef(null);

  const dismissHint = () => {
    setShowHint(false);
    try { window.localStorage.setItem(HINT_KEY, '1'); } catch { /* storage unavailable: tip will just show again next visit */ }
  };

  // Remember where the notes were left.
  useEffect(() => {
    try { window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(offsets)); } catch { /* storage unavailable: layout just won't persist */ }
  }, [offsets]);

  useEffect(() => {
    try { window.localStorage.setItem(NOTE_SIZE_KEY, JSON.stringify(noteSizes)); } catch { /* storage unavailable: note sizes just won't persist */ }
  }, [noteSizes]);

  const layout = {
    offsets,
    sizes: noteSizes,
    top: topNote,
    raise: setTopNote,
    move: useCallback((id, position) => setOffsets(current => ({...current, [id]: position})), []),
    resize: useCallback((id, height) => setNoteSizes(current => ({...current, [id]: height})), []),
  };
  const resetLayout = () => { setOffsets({}); setNoteSizes({}); setTopNote(''); };

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/auth/profile`, {
        headers: token ? {Authorization: `Bearer ${token}`} : {}
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || data.error || 'We couldn’t load your profile.');
      setProfile(data);
    } catch (err) {
      setProfile(null);
      setError(err.message || 'We couldn’t load your profile.');
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, reload]);

  const display = profile || user || {};
  const name = display.name || display.fullName || 'Your profile';
  const fields = profileFields(profile);
  const roleKey = normalizeRole(display.role || user?.role);
  const profileRole = roleNames[roleKey] || 'University account';
  const theme = ROLE_THEMES[roleKey] || DEFAULT_THEME;
  const statusField = fields.find(field => field.key === 'isActive');
  const isNormalStudent = roleKey === 'normal-student';
  const isStaff = ['administrator', 'coordinator', 'advisor'].includes(roleKey);
  const pages = binderPages(fields, name, !(isNormalStudent || isStaff));
  const stats = COVER_STATS.map(key => fields.find(field => field.key === key)).filter(Boolean);
  const studentId = fields.find(field => field.key === 'studentId')?.value;
  const rowCount = Math.max(1, ...pages.map(page => page.fields.length));
  const moved = Object.values(offsets).some(o => o && (o.x || o.y)) || Object.keys(noteSizes).length > 0;

  // Fit the board to the window now, whenever the window changes, and again once the fonts have loaded.
  useLayoutEffect(() => {
    if (loading || !binder.current) return undefined;
    const fit = () => fitBinder(binder.current);
    fit();
    window.addEventListener('resize', fit);
    document.fonts?.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [loading, profile, error, rowCount, showHint]);

  return (
    <section className="profile-page" data-enhanced aria-label="My profile">
      <style>{BOARD_CSS}</style>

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
        <article className="pb" ref={binder}>
          <div className="pb-cork">
            <header className="pb-top">
              <BackButton onBack={onBackToDashboard}/>
              <Sticky id="name" index={0} look={NOTE_LOOKS.name} emoji={theme.charm} layout={layout} resizable resizeTitle="Name">
                <div className="pb-paper">
                  <span className="pb-avatar" aria-hidden="true">{initials(name)}</span>
                  <div className="pb-label">
                    <h1 id="full-profile-title">{name}</h1>
                    <div className="pb-badges">
                      <span>{profileRole}</span>
                      {studentId && <span>ID {studentId}</span>}
                      {statusField && <span className={statusField.value === 'Active' ? 'is-active' : 'is-inactive'}>{statusField.value}</span>}
                    </div>
                  </div>
                </div>
              </Sticky>
              {stats.map((field, i) => <StatNote key={field.key} field={field} index={i + 1} layout={layout} emoji={i ? '✅' : '⭐'}/>)}
            </header>
            {error && <p className="notice error-notice" role="alert">{error}</p>}
            <BoardSections pages={pages} theme={theme} layout={layout}/>
            {showHint && <aside className="pb-hint" role="note">
              <button type="button" onClick={dismissHint} aria-label="Dismiss tip" title="Dismiss">×</button>
              <b><span aria-hidden="true">💡</span> Tip</b>
              <span>Drag the pins or tape to move notes, or resize any note from its bottom-right corner.</span>
            </aside>}
            {moved && <button type="button" className="pb-reset" onClick={resetLayout}>Reset layout</button>}
          </div>
        </article>
      )}
    </section>
  );
}
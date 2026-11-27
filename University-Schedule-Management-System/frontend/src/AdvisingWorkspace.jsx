import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FieldError } from './Enhanced.jsx';
import './advising-workspace.css';

// Workspace of one advising student (enhanced layout of AdvisingScheduleBuilderPage.jsx):
//   workspace  — the student, credit hours, the courses with their groups, a week preview and the student's preferences
//   add drawer — mandatory and other eligible courses, several at once
//   groups     — choose the lecture / tutorial / lab group of one course, with a preview of the week
//   check      — the checks of the schedule and the step that moves it on (ready / process / reopen)
// Every request goes through ctx (the page's API, confirmation and notice handling), so nothing is done differently.

const API = '/api/advising-schedules';
const enc = encodeURIComponent;
const TYPES = ['lecture', 'tutorial', 'lab'];
const TYPE_LABEL = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };
const TYPE_SHORT = { lecture: 'L', tutorial: 'T', lab: 'Lab' };
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const SLOTS = [['1st', '8:15–9:45', 495], ['2nd', '10:00–11:30', 600], ['3rd', '11:45–1:15', 705], ['4th', '1:45–3:15', 825], ['5th', '3:45–5:15', 945]];
const cap = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const phaseOf = (status) => (/process/i.test(status || '') ? 'processed' : /ready/i.test(status || '') ? 'ready' : 'draft');
const prefixOf = (code) => (/^[A-Za-z]+/.exec(String(code || ''))?.[0] || String(code || '')).toUpperCase();
const dayIndex = (day) => DAYS.findIndex((d) => d.slice(0, 3).toLowerCase() === String(day || '').slice(0, 3).toLowerCase());
// Which of the five daily slots a meeting starts in (12-hour times after noon are read as afternoon).
const slotIndex = (time) => {
  const m = /(\d{1,2}):(\d{2})/.exec(String(time || ''));
  if (!m) return -1;
  let minutes = Number(m[1]) * 60 + Number(m[2]);
  if (Number(m[1]) < 8) minutes += 12 * 60;
  let best = 0;
  SLOTS.forEach(([, , start], i) => { if (Math.abs(start - minutes) < Math.abs(SLOTS[best][2] - minutes)) best = i; });
  return best;
};
const whenText = (meeting) => {
  const slot = slotIndex(meeting.startTime);
  return `${String(meeting.day || '').slice(0, 3)} ${slot >= 0 ? SLOTS[slot][0] : meeting.startTime}`;
};
const listText = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] || '');
const dateText = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

const Svg = ({ children, size = 18, width = 1.9 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const I = {
  back: <Svg><path d="m15 18-6-6 6-6" /></Svg>,
  plus: <Svg size={16} width={2.2}><path d="M12 5v14M5 12h14" /></Svg>,
  check: <Svg size={15} width={2.2}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>,
  cross: <Svg size={15} width={2.2}><path d="m6 6 12 12M18 6 6 18" /></Svg>,
  trash: <Svg size={16}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>,
  search: <Svg size={16}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>,
  save: <Svg size={16}><path d="M5 4h11l3 3v13H5Z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></Svg>,
  reopen: <Svg size={16}><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" /></Svg>,
  arrow: <Svg size={16}><path d="M5 12h14m-6-6 6 6-6 6" /></Svg>
};

// ---------- week grid ----------
// items: [{ day, startTime, label, tone: 'mandatory' | 'other' | 'preview' }]
function WeekGrid({ items, compact = false }) {
  const cells = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      const d = dayIndex(item.day); const s = slotIndex(item.startTime);
      if (d < 0 || s < 0) return;
      const key = `${d}-${s}`;
      map.set(key, [...(map.get(key) || []), item]);
    });
    return map;
  }, [items]);
  return (
    <div className={`aw-week${compact ? ' is-compact' : ''}`} role="table" aria-label="Week preview">
      <div className="aw-week-row is-head" role="row">
        <span role="columnheader" />
        {SLOTS.map(([name, time]) => <span key={name} role="columnheader"><b>{name}</b>{!compact && <small>{time}</small>}</span>)}
      </div>
      {DAYS.map((day, d) => (
        <div className="aw-week-row" role="row" key={day}>
          <span className="aw-week-day" role="rowheader">{day.slice(0, compact ? 3 : 3)}</span>
          {SLOTS.map(([name], s) => {
            const here = cells.get(`${d}-${s}`) || [];
            const clash = here.filter((x) => x.tone !== 'preview').length > 1 || (here.length > 1 && here.some((x) => x.tone === 'preview'));
            return <span role="cell" key={name} className={`aw-week-cell${here.length ? ` is-${here[here.length - 1].tone}` : ''}${clash ? ' is-clash' : ''}`} title={here.map((x) => x.title || x.label).join('\n')}>
              {here.map((x, i) => <b key={i}>{x.label}</b>)}
            </span>;
          })}
        </div>
      ))}
    </div>
  );
}
// The assigned meetings of every course in the schedule, as week items.
const weekItems = (courses, skip) => courses.flatMap((c) => Object.entries(c.meetings || {})
  .filter(([type]) => !(skip && skip.code === c.courseCode && skip.type === type))
  .flatMap(([type, meetings]) => meetings.map((m) => ({ ...m, tone: c.isMandatory ? 'mandatory' : 'other', label: compactLabel(c.courseCode, type), title: `${c.courseCode} ${TYPE_LABEL[type]} · ${m.day} ${m.startTime}–${m.endTime}` }))));
function compactLabel(code, type) { return `${prefixOf(code)} ${TYPE_SHORT[type] || ''}`.trim(); }
const countClashes = (items) => {
  const seen = new Map();
  items.forEach((x) => { const key = `${dayIndex(x.day)}-${slotIndex(x.startTime)}`; seen.set(key, (seen.get(key) || 0) + 1); });
  return [...seen.values()].filter((n) => n > 1).length;
};

// ---------- workspace ----------
function CreditBar({ hours }) {
  if (!hours) return null;
  const total = Number(hours.totalAllowedHours) || 0;
  const selected = Number(hours.selectedHours) || 0;
  const mandatory = Math.min(Number(hours.mandatoryHours) || 0, selected);
  const other = Math.max(0, selected - mandatory);
  const over = Math.max(0, Number(hours.overLimitBy) || 0);
  const remaining = Math.max(0, total - selected);
  const scale = Math.max(total, selected, 1);
  const w = (v) => `${(v / scale) * 100}%`;
  const extra = Number(hours.extraHoursApproved) || 0;
  const extraNote = hours.probation ? 'Extra hours: not allowed on probation' : extra ? `Extra hours: ${extra} approved` : 'Extra hours: none approved';
  return (
    <section className="aw-card aw-credit" aria-labelledby="aw-credit-title">
      <div className="aw-credit-head">
        <h3 id="aw-credit-title">Credit hours <span>· {selected} of {total} used</span></h3>
        <small>{extraNote}</small>
      </div>
      <div className="aw-credit-bar" role="img" aria-label={`${selected} of ${total} credit hours used: ${mandatory} mandatory, ${other} other${over ? `, ${over} over the limit` : `, ${remaining} remaining`}`}>
        {mandatory > 0 && <i className="is-mandatory" style={{ width: w(mandatory) }} />}
        {other - over > 0 && <i className="is-other" style={{ width: w(other - over) }} />}
        {over > 0 && <i className="is-over" style={{ width: w(over) }} />}
      </div>
      <ul className="aw-credit-legend">
        <li><i className="is-mandatory" />Mandatory <b>{mandatory} h</b></li>
        <li><i className="is-other" />Extra <b>{other} h</b></li>
        {over > 0 ? <li><i className="is-over" />Over the limit <b>{over} h</b></li> : <li><i className="is-free" />Remaining <b>{remaining} h</b></li>}
      </ul>
      {!over && hours.mandatoryConsumesAllHours && !hours.probation && <p className="aw-note">Mandatory courses use all allowed hours. Other courses need approved extra hours.</p>}
    </section>
  );
}

function CourseRow({ course, editable, busy, onGroups, onRemove }) {
  const missing = course.requiredTypes.filter((t) => course.groups[t] == null);
  return (
    <li className={`aw-course${missing.length && editable ? ' is-todo' : ''}`}>
      <div className="aw-course-name">
        <b>{course.courseCode} · {course.courseName}</b>
        <small>{course.creditHours} h{course.isMandatory ? ' · Mandatory' : ''}</small>
      </div>
      <ul className="aw-chips" aria-label="Groups">
        {course.requiredTypes.map((t) => {
          const g = course.groups[t];
          const m = course.meetings?.[t]?.[0];
          return g == null
            ? <li key={t} className="is-missing">{TYPE_LABEL[t]} · choose a group</li>
            : <li key={t} className="is-done">{TYPE_LABEL[t]} G{g}{m ? ` · ${whenText(m)}` : ''}</li>;
        })}
        {!course.requiredTypes.length && <li className="is-none">No groups needed</li>}
      </ul>
      <div className="aw-course-actions">
        {missing.length > 0 && editable
          ? <button type="button" className="aw-btn is-primary" onClick={() => onGroups(course.courseCode, missing[0])}>Choose {TYPE_LABEL[missing[0]].toLowerCase()}</button>
          : course.requiredTypes.length > 0 && <button type="button" className="aw-link" onClick={() => onGroups(course.courseCode, course.requiredTypes[0])}>{editable ? 'Edit groups' : 'View groups'}</button>}
        {editable && !course.isMandatory && <button type="button" className="aw-icon is-danger" disabled={busy} aria-label={`Remove ${course.courseCode} from this schedule`} title="Remove from schedule" onClick={() => onRemove(course)}>{I.trash}</button>}
      </div>
    </li>
  );
}

function PreferencesCard({ prefs, lines }) {
  const p = prefs.preferences;
  const preferenceCount = lines.filter(([label]) => label !== 'Note').reduce((total, [, items]) => total + items.length, 0);
  return (
    <details className="aw-preferences-disclosure">
      <summary><b>Scheduling preferences</b><span className="asb-summary-end"><span className="assignment-indicator">{preferenceCount}</span><span className="asb-chevron" aria-hidden="true" /></span></summary>
      {prefs.hasSubmitted && p && <small className="aw-preferences-updated">Updated {new Date(p.updatedAt || p.submittedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small>}
      {!prefs.hasSubmitted || !lines.length ? <p className="aw-note">No preferences submitted. You can still build the schedule.</p> : <>
        <ol className="aw-prefs">{lines.filter(([label]) => label !== 'Note').map(([label, items]) => <li key={label}><b>{label}:</b> {items.join('; ')}</li>)}</ol>
        {lines.find(([label]) => label === 'Note') && <p className="aw-quote">“{lines.find(([label]) => label === 'Note')[1][0]}”</p>}
      </>}
    </details>
  );
}

// ---------- add courses ----------
const WHY = [[/prereq/i, 'Missing a prerequisite'], [/offer|publish/i, 'No published offering this term'], [/passed|completed|already/i, 'Already passed'], [/major/i, 'Outside the student’s major']];
function AddDrawer({ ctx, draft, student, tick, renderPreview, renderRequests, onClose }) {
  const [mandatory, setMandatory] = useState(null);
  const [requests, setRequests] = useState(null);
  const [eligible, setEligible] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [picked, setPicked] = useState([]); // course codes
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    let off = false;
    Promise.all([ctx.api('GET', `${API}/students/${ctx.id}/mandatory-courses`), ctx.api('GET', `${API}/students/${ctx.id}/eligible-courses`)])
      .then(([m, e]) => { if (off) return; setMandatory(m.mandatoryCourses); setRequests({ ...m.requests, removalEligibility: m.removalEligibility }); setEligible(e); })
      .catch((e) => !off && setError(e.message));
    return () => { off = true; };
  }, [ctx.api, ctx.id, tick]);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape' && !preview && !document.querySelector('dialog[open]')) onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose, preview]);

  const inSchedule = draft.courses.filter((c) => !c.isMandatory);
  const types = eligible ? [...new Set(eligible.courses.map((c) => c.courseType).filter(Boolean))] : [];
  const shown = eligible ? eligible.courses.filter((c) => (!kind || c.courseType === kind) && (!query.trim() || `${c.code} ${c.name}`.toLowerCase().includes(query.trim().toLowerCase()))) : [];
  const hoursOf = (code) => Number((mandatory || []).find((m) => m.code === code)?.creditHours ?? eligible?.courses.find((c) => c.code === code)?.creditHours ?? 0);
  const pickedHours = picked.reduce((sum, code) => sum + hoursOf(code), 0);
  const left = Number(draft.creditHours?.remainingHours ?? 0);
  const toggle = (code) => setPicked((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]));
  const mandatoryDone = (mandatory || []).filter((m) => m.selected).length;
  const why = eligible ? WHY.map(([re, label]) => [label, eligible.notEligible.filter((c) => c.reasons.some((r) => re.test(r))).length]).filter(([, n]) => n) : [];

  const add = () => {
    const m = picked.filter((code) => (mandatory || []).some((x) => x.code === code));
    const o = picked.filter((code) => !m.includes(code));
    ctx.confirm(`Are you sure you want to add ${plural(picked.length, 'course')} to this schedule?`, async () => {
      const done = await ctx.run(async () => {
        let res = null;
        if (m.length) res = await ctx.api('POST', `${API}/students/${ctx.id}/mandatory-courses`, { courseCodes: m });
        for (const code of o) res = await ctx.api('POST', `${API}/students/${ctx.id}/courses`, { courseCode: code });
        return res;
      }, `${plural(picked.length, 'course')} added.`);
      if (done) { setPicked([]); onClose(); }
    });
  };

  return createPortal(
    <div className="aw-drawer-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="aw-drawer eh" role="dialog" aria-modal="true" aria-labelledby="aw-drawer-title">
        <header className="aw-drawer-head">
          <div><h2 id="aw-drawer-title">Add courses</h2><p>{student.fullName} · <b>{left} h</b> left of {draft.creditHours?.totalAllowedHours ?? '—'}</p></div>
          <button type="button" className="aw-icon" aria-label="Close" onClick={onClose}>{I.cross}</button>
        </header>
        <div className="aw-drawer-body">
          {error && <p className="aw-error" role="alert">{error}</p>}
          {!error && (!mandatory || !eligible) && <p className="aw-note">Loading courses…</p>}
          {mandatory && eligible && <>
            <div className="aw-drawer-section">
              <div className="aw-label is-mandatory"><span>Mandatory · {mandatoryDone} of {mandatory.length} added</span></div>
              {!mandatory.length ? <p className="aw-note">This student has no mandatory courses.</p> : <ul className="aw-pick">
                {mandatory.map((m) => (
                  <li key={m.courseId} className={m.selected ? 'is-added' : !m.offeredInTerm ? 'is-blocked' : picked.includes(m.code) ? 'is-picked' : ''}>
                    {m.selected ? <span className="aw-pick-mark">{I.check}</span>
                      : <input type="checkbox" aria-label={`Add ${m.code}`} disabled={!m.offeredInTerm || ctx.busy} checked={picked.includes(m.code)} onChange={() => toggle(m.code)} />}
                    <span className="aw-pick-name"><span><b>{m.code}</b> · {m.name}</span><small>{m.selected ? 'Already in this schedule' : !m.offeredInTerm ? 'Not offered this term' : cap(m.reason)}</small></span>
                    <span className="aw-pick-side">{cap(m.reason)} · {m.creditHours} h</span>
                    {!m.selected && !m.offeredInTerm && <div className="aw-pick-requests">{renderRequests(m.code, requests)}</div>}
                  </li>
                ))}
              </ul>}
            </div>

            <div className="aw-drawer-section">
              <div className="aw-label"><span>Other eligible courses · {eligible.count}</span></div>
              {eligible.unselectedMandatory.length > 0 && <p className="aw-warn">Add the mandatory courses first: {eligible.unselectedMandatory.join(', ')}.</p>}
              {eligible.publishedOfferingCount === 0 && <p className="aw-warn">No course offerings are published for {eligible.term} {eligible.academicYear}, so nothing can be added.</p>}
              <label className="aw-search">{I.search}<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by code or name" aria-label="Search eligible courses" /></label>
              {types.length > 1 && <div className="aw-filters" role="group" aria-label="Course type">
                {[['', 'All'], ...types.map((t) => [t, cap(t)])].map(([value, label]) => <button type="button" key={label} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>)}
              </div>}
              <ul className="aw-pick">
                {shown.map((c) => (
                  <li key={c.id} className={picked.includes(c.code) ? 'is-picked' : ''}>
                    <input type="checkbox" aria-label={`Add ${c.code}`} disabled={ctx.busy} checked={picked.includes(c.code)} onChange={() => toggle(c.code)} />
                    <span className="aw-pick-name"><span><b>{c.code}</b> · {c.name}</span><small>{cap(c.courseType)} · <button type="button" className="aw-link is-small" onClick={() => setPreview(c)}>See groups</button></small></span>
                    <span className="aw-pick-side">{c.creditHours} h</span>
                  </li>
                ))}
                {inSchedule.filter((c) => !query.trim() || `${c.courseCode} ${c.courseName}`.toLowerCase().includes(query.trim().toLowerCase())).map((c) => (
                  <li key={c.courseId} className="is-added">
                    <span className="aw-pick-mark">{I.check}</span>
                    <span className="aw-pick-name"><span><b>{c.courseCode}</b> · {c.courseName}</span><small>Already in this schedule</small></span>
                    <span className="aw-pick-side">{c.creditHours} h</span>
                  </li>
                ))}
                {!shown.length && <li className="aw-pick-empty">No eligible courses match.</li>}
              </ul>
            </div>

            {eligible.notEligible.length > 0 && <details className="aw-why">
              <summary>Why aren’t {eligible.notEligible.length} other courses listed?</summary>
              {why.length > 0 && <div className="aw-why-grid">{why.map(([label, n]) => <div key={label}><b>{n}</b><small>{label}</small></div>)}</div>}
              <ul>{eligible.notEligible.map((c) => <li key={c.code}><b>{c.code}</b> {c.name}<small>{c.reasons.join('; ')}</small></li>)}</ul>
            </details>}
          </>}
        </div>
        <footer className="aw-drawer-foot">
          <span><b>{picked.length} selected</b> · {pickedHours} h → {left - pickedHours} h will be left</span>
          <button type="button" className="aw-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="aw-btn is-primary" disabled={!picked.length || ctx.busy} onClick={add}>Add {plural(picked.length, 'course')}</button>
        </footer>
      </section>
      {preview && renderPreview(preview, () => setPreview(null))}
    </div>,
    document.body
  );
}

// ---------- choose groups ----------
function GroupsView({ ctx, draft, course, initialType, tick, onBack }) {
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState(initialType);
  const [pick, setPick] = useState(null);
  const base = `${API}/students/${ctx.id}/courses/${enc(course.courseCode)}/slots`;
  useEffect(() => {
    let off = false;
    setError('');
    ctx.api('GET', base).then((d) => !off && setSlots(d)).catch((e) => !off && setError(e.message));
    return () => { off = true; };
  }, [ctx.api, base, tick]);
  useEffect(() => { setPick(slots?.assigned?.[type] ?? null); }, [slots, type]);

  const types = slots ? TYPES.filter((t) => slots.requiredTypes.includes(t) || slots.groups[t]?.length) : course.requiredTypes;
  const groups = slots ? [...(slots.groups[type] || [])].sort((a, b) =>
    (b.assigned - a.assigned) || ((a.full ? 2 : a.clashes.length ? 1 : 0) - (b.full ? 2 : b.clashes.length ? 1 : 0)) || (b.remainingCapacity - a.remainingCapacity)) : [];
  const assigned = slots?.assigned?.[type] ?? null;
  const chosen = groups.find((g) => g.groupNumber === pick);
  const items = [
    ...weekItems(draft.courses, { code: course.courseCode, type }),
    ...(chosen ? chosen.meetings.map((m) => ({ ...m, tone: 'preview', label: `${prefixOf(course.courseCode)} ${TYPE_SHORT[type]}${chosen.groupNumber}`, title: `Preview: group ${chosen.groupNumber}` })) : [])
  ];
  const assign = () => ctx.confirm(`Are you sure you want to ${assigned == null ? 'assign' : 'change'} the ${type} slot to group ${pick}?`, () =>
    ctx.run(() => ctx.api(assigned == null ? 'PUT' : 'PATCH', base, { [`${type}Group`]: pick }), `${TYPE_LABEL[type]} group ${pick} ${assigned == null ? 'assigned' : 'changed'}.`));
  const remove = () => ctx.confirm(`Are you sure you want to remove the ${type} slot?`, () => ctx.run(() => ctx.api('DELETE', `${base}/${type}`), `${TYPE_LABEL[type]} slot removed.`));

  return (
    <div className="aw-view">
      <header className="aw-view-head">
        <button type="button" className="aw-icon" aria-label="Back to the schedule" title="Back to the schedule" onClick={onBack}>{I.back}</button>
        <div><h2>{course.courseCode} · {course.courseName}</h2><p>{course.creditHours} h · {course.requiredTypes.length ? `Needs a ${listText(course.requiredTypes)} group` : 'Needs no groups'}</p></div>
      </header>
      <div className="aw-type-tabs" role="tablist" aria-label="Group type">
        {TYPES.map((t) => {
          const offered = types.includes(t);
          const g = course.groups[t];
          return <button type="button" role="tab" key={t} disabled={!offered} aria-selected={type === t} className={`${g != null ? 'is-done' : offered ? 'is-todo' : ''}${type === t ? ' is-active' : ''}`} onClick={() => setType(t)}>
            {g != null ? <>{I.check} {TYPE_LABEL[t]} · G{g}{course.meetings?.[t]?.[0] ? ` ${whenText(course.meetings[t][0])}` : ''}</> : offered ? <><i />{TYPE_LABEL[t]} · choose one</> : <>{TYPE_LABEL[t]} · not offered</>}
          </button>;
        })}
      </div>
      {error && <p className="aw-error" role="alert">{error}</p>}
      {!slots && !error && <p className="aw-note">Loading groups…</p>}
      {slots && <div className="aw-groups-layout">
        <div className="aw-groups">
          <div className="aw-groups-caption"><span>{plural(groups.length, `${type} group`)}</span><span>Seats left</span></div>
          {!groups.length && <p className="aw-note">No {type} groups are published for this course.</p>}
          {groups.map((g) => {
            const off = !ctx.editable || ctx.busy || (g.full && !g.assigned);
            const first = g.meetings[0];
            return <label key={g.groupNumber} className={`aw-group${pick === g.groupNumber ? ' is-picked' : ''}${off && !g.assigned ? ' is-off' : ''}`} title={g.clashes.join('\n')}>
              <input type="radio" name={`aw-group-${type}`} checked={pick === g.groupNumber} disabled={off} onChange={() => setPick(g.groupNumber)} />
              <span className="aw-group-body">
                <b>{TYPE_SHORT[type]}{String(g.groupNumber).padStart(2, '0')}{first ? ` · ${first.day}, ${SLOTS[slotIndex(first.startTime)]?.[0] || ''} slot` : ''}</b>
                {g.meetings.map((m) => <small key={m.slotId}>{m.day.slice(0, 3)} {m.startTime}–{m.endTime} · Room {m.room}</small>)}
                {g.assigned ? <em className="is-ok">Currently assigned</em>
                  : g.full ? <em className="is-bad">Full</em>
                  : g.clashes.length ? <em className="is-bad">Clashes with {g.clashes.join(', ')}</em>
                  : <em className="is-ok">No clash with the schedule</em>}
              </span>
              <span className={`aw-group-seats${g.full ? ' is-full' : g.remainingCapacity <= 3 ? ' is-low' : ''}`}><b>{g.remainingCapacity}</b><small>left</small></span>
            </label>;
          })}
          {ctx.editable && (
            <div className="aw-groups-actions">
              {assigned != null && <button type="button" className="aw-btn" disabled={ctx.busy} onClick={remove}>Remove {type} group</button>}
              <button type="button" className="aw-btn is-primary" disabled={ctx.busy || pick == null || pick === assigned} onClick={assign}>{pick == null ? 'Choose a group' : pick === assigned ? `Group ${pick} is assigned` : `Assign group ${pick}`}</button>
            </div>
          )}
        </div>
        <section className="aw-card aw-week-card">
          <div className="aw-side-head"><h3>{chosen ? `Week with ${TYPE_SHORT[type]}${String(chosen.groupNumber).padStart(2, '0')}` : 'Week'}</h3><small>Dashed — the group you’re previewing</small></div>
          <WeekGrid items={items} />
          <ul className="aw-week-legend"><li><i className="is-mandatory" />Mandatory</li><li><i className="is-other" />Other courses</li><li><i className="is-preview" />Preview</li></ul>
        </section>
      </div>}
    </div>
  );
}

// ---------- check and send ----------
const CHECKS = [
  ['Mandatory courses included', ['MISSING_MANDATORY_COURSE', 'EMPTY_SCHEDULE']],
  ['Every lecture, tutorial and lab group chosen', ['MISSING_SLOT']],
  ['Prerequisites met', ['PREREQUISITE_NOT_MET']],
  ['All offerings published', ['UNPUBLISHED_OFFERING']],
  ['No timetable clashes', ['TIMETABLE_CLASH']],
  ['Seats available in every group', ['CAPACITY_EXCEEDED']],
  ['Within credit-hour allowance', ['CREDIT_HOURS_EXCEEDED']]
];
const STEPS = [['draft', 'Draft', 'Only advisors can see it'], ['ready', 'Ready for student review', 'The student sees it read-only'], ['processed', 'Processed', 'Final. The student can download it']];

function CheckView({ ctx, draft, student, tick, labels, renderRequests, onBack }) {
  const [state, setState] = useState({ result: null, error: '' });
  const [reason, setReason] = useState('');
  const [attempts, setAttempts] = useState(0);
  useEffect(() => {
    let off = false;
    ctx.api('GET', `${API}/students/${ctx.id}/validation`).then((d) => !off && setState({ result: d, error: '' })).catch((e) => !off && setState({ result: null, error: e.message }));
    return () => { off = true; };
  }, [ctx.api, ctx.id, tick]);
  const phase = phaseOf(draft.status);
  const at = STEPS.findIndex(([key]) => key === phase);
  const post = (path, body, ok) => ctx.run(() => ctx.api('POST', `${API}/students/${ctx.id}/${path}`, body), ok);
  const issues = state.result?.issues || [];
  const groupsTotal = draft.courses.reduce((n, c) => n + c.requiredTypes.length, 0);
  const groupsDone = draft.courses.reduce((n, c) => n + c.requiredTypes.filter((t) => c.groups[t] != null).length, 0);
  const slotCount = draft.courses.reduce((n, c) => n + Object.values(c.meetings || {}).reduce((m, list) => m + list.length, 0), 0);
  const detail = [
    `${draft.courses.filter((c) => c.isMandatory).length} mandatory`, `${groupsDone} of ${groupsTotal}`, plural(draft.courses.length, 'course'),
    `${draft.term} ${draft.academicYear}`, plural(slotCount, 'slot'), '', `${draft.creditHours?.selectedHours ?? 0} of ${draft.creditHours?.totalAllowedHours ?? 0} h`
  ];
  const known = CHECKS.flatMap(([, codes]) => codes);
  const others = issues.filter((i) => !known.includes(i.code) && i.severity === 'blocking');
  // Non-blocking notes, e.g. a mandatory course that only runs in another season.
  const notes = issues.filter((i) => !known.includes(i.code) && i.severity !== 'blocking');
  const failing = CHECKS.filter(([, codes]) => issues.some((i) => codes.includes(i.code))).length + (others.length ? 1 : 0);
  const lastReopen = (draft.history || []).find((h) => /reopen/i.test(h.action));

  const issueList = (list) => <ul className="aw-check-issues">{list.map((issue, i) => <li key={i}>
    <span>{issue.message}</span>{issue.hint && <small>{issue.hint}</small>}
    {issue.code === 'UNPUBLISHED_OFFERING' && issue.courseCode && renderRequests(issue.courseCode, state.result.requests, !!issue.mandatory)}
  </li>)}</ul>;

  return (
    <div className="aw-view">
      <header className="aw-view-head">
        <button type="button" className="aw-icon" aria-label="Back to the schedule" title="Back to the schedule" onClick={onBack}>{I.back}</button>
        <div><h2>Check and send</h2><p>{student.fullName} · {draft.term} {draft.academicYear}</p></div>
      </header>

      <section className="aw-card aw-stepper">
        <ol>
          {STEPS.map(([key, label, hint], i) => <li key={key} className={i < at ? 'is-done' : i === at ? 'is-current' : ''} aria-current={i === at ? 'step' : undefined}>
            <i /><b>{i + 1} · {label}{i === at ? ' — you are here' : ''}</b><small>{hint}</small>
          </li>)}
        </ol>
        {draft.reopenReason && phase === 'draft' && <div className="aw-reopened">
          <span>{I.reopen}</span>
          <p><b>Reopened{lastReopen ? ` from Processed (version ${lastReopen.version})` : ''}{lastReopen?.byName ? ` by ${lastReopen.byName}` : ''}{lastReopen?.at ? ` · ${dateText(lastReopen.at)}` : ''}</b>Reason: {draft.reopenReason}</p>
        </div>}
      </section>

      <div className="aw-check-layout">
        <section className="aw-card aw-checks" aria-labelledby="aw-checks-title">
          {state.error && <p className="aw-error" role="alert">{state.error}</p>}
          {!state.result && !state.error && <p className="aw-note aw-pad">Checking the schedule…</p>}
          {state.result && <>
            <div className={`aw-checks-head ${failing ? 'is-bad' : 'is-ok'}`}>
              <span>{failing ? '!' : I.check}</span>
              <div><b id="aw-checks-title">{failing ? `${failing} of ${CHECKS.length} checks need attention` : `All ${CHECKS.length} checks pass`}</b><small>Checked just now · re-runs on every change</small></div>
            </div>
            <ul className="aw-check-list">
              {CHECKS.map(([label, codes], i) => {
                const mine = issues.filter((x) => codes.includes(x.code));
                return <li key={label} className={mine.length ? 'is-bad' : 'is-ok'}>
                  <div className="aw-check-row"><span>{mine.length ? I.cross : I.check}</span><b>{label}</b><small>{mine.length ? plural(mine.length, 'problem') : detail[i]}</small></div>
                  {mine.length > 0 && issueList(mine)}
                </li>;
              })}
              {others.length > 0 && <li className="is-bad"><div className="aw-check-row"><span>{I.cross}</span><b>Other problems</b><small>{plural(others.length, 'problem')}</small></div>{issueList(others)}</li>}
              {notes.length > 0 && <li className="is-ok"><div className="aw-check-row"><span>{I.check}</span><b>For information</b><small>{plural(notes.length, 'note')} · not blocking</small></div>{issueList(notes)}</li>}
            </ul>
          </>}
        </section>

        <aside className="aw-check-side">
          <section className="aw-card aw-next">
            <h3>{phase === 'processed' ? 'Reopen' : 'What next?'}</h3>
            {phase === 'draft' && <>
              <button type="button" className="aw-option is-main" disabled={ctx.busy}
                onClick={() => ctx.confirm('Are you sure you want to mark this schedule Ready for Student Review?', () => post('ready', undefined, 'Schedule marked Ready for Student Review.'))}>
                <b>Send to student for review</b><small>{student.fullName.split(' ')[0]} sees it read-only and can ask for slot changes. You process it after.</small>
              </button>
              <button type="button" className="aw-option" disabled={ctx.busy}
                onClick={() => ctx.confirm('Are you sure you want to process this schedule?', () => post('process', undefined, 'Schedule processed.'))}>
                <b>Process now</b><small>Skips review. Final schedule, no more change requests.</small>
              </button>
            </>}
            {phase === 'ready' && <button type="button" className="aw-option is-main" disabled={ctx.busy}
              onClick={() => ctx.confirm('Are you sure you want to process this schedule?', () => post('process', undefined, 'Schedule processed.'))}>
              <b>Process schedule</b><small>Makes it final. The student can then view and download it.</small>
            </button>}
            {phase === 'ready' && <form className="aw-reopen" onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length < 3) { setAttempts((n) => n + 1); return; }
              ctx.confirm('Send this schedule back to draft? It is hidden from the student until it is ready for review again.', async () => { const res = await post('return-to-draft', { reason: reason.trim() }, 'Schedule sent back to draft.'); if (res) { setReason(''); setAttempts(0); } });
            }}>
              <p className="aw-note">A schedule that is Ready for review can't be edited. To change it, send it back to draft.</p>
              <label className="form-field"><span>What needs to change?</span>
                <textarea rows={2} value={reason} aria-invalid={attempts > 0 && reason.trim().length < 3 || undefined} onChange={(e) => setReason(e.target.value)} placeholder="e.g. remove a course that breaks the bachelor-project limit" />
                {attempts > 0 && reason.trim().length < 3 && <FieldError key={attempts}>{reason.trim() ? 'Please enter a reason of at least 3 characters.' : 'This field is required'}</FieldError>}
              </label>
              <button type="submit" className="aw-btn" disabled={ctx.busy}>Back to draft</button>
            </form>}
            {phase === 'processed' && <form className="aw-reopen" onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length < 3) { setAttempts((n) => n + 1); return; }
              ctx.confirm('Are you sure you want to reopen this schedule as a draft?', async () => { const res = await post('reopen', { reason: reason.trim() }, 'Schedule reopened as a draft.'); if (res) { setReason(''); setAttempts(0); } });
            }}>
              <p className="aw-note">Processed {dateText(draft.processedAt)}. Reopening returns it to Draft and hides it from the student.</p>
              <label className="form-field"><span>Reason for reopening</span>
                <textarea rows={3} value={reason} aria-invalid={attempts > 0 && reason.trim().length < 3 || undefined} onChange={(e) => setReason(e.target.value)} placeholder="Why does this schedule need to change?" />
                {attempts > 0 && reason.trim().length < 3 && <FieldError key={attempts}>{reason.trim() ? 'Please enter a reason of at least 3 characters.' : 'This field is required'}</FieldError>}
              </label>
              <button type="submit" className="aw-btn is-primary" disabled={ctx.busy}>Reopen schedule</button>
            </form>}
            {failing > 0 && phase !== 'processed' && <p className="aw-dot is-bad">{plural(failing, 'check')} still need attention</p>}
            {!failing && state.result && <p className="aw-dot is-ok">Every check passes</p>}
          </section>
          {(draft.history || []).length > 0 && <section className="aw-card aw-history">
            <h3>History</h3>
            <ul>{draft.history.slice(0, 5).map((h, i) => <li key={i} className={i === 0 ? 'is-latest' : ''}>
              <b>{h.action}{h.version != null ? ` · v${h.version}` : ''}</b>
              <small>{[h.byName, h.byRole && cap(h.byRole), h.at && dateText(h.at)].filter(Boolean).join(' · ')}</small>
              {h.reason && <small className="aw-history-reason">{h.reason}</small>}
            </li>)}</ul>
          </section>}
        </aside>
      </div>
    </div>
  );
}

// ---------- the workspace ----------
export default function AdvisingWorkspace({ ctx, draft, student, prefs, prefLines, tick, termSelect, onBack, onSave, onOpenSchedule, onOpenHistory, removalPanel, renderPreview, renderRequests }) {
  const [view, setView] = useState({ name: 'workspace' });
  const [adding, setAdding] = useState(false);
  const [noticeHidden, setNoticeHidden] = useState(false);
  useEffect(() => { setView({ name: 'workspace' }); setAdding(false); setNoticeHidden(false); }, [draft.id]);
  const phase = phaseOf(draft.status);
  const courses = [...draft.courses].sort((a, b) => (b.isMandatory - a.isMandatory));
  const mandatory = courses.filter((c) => c.isMandatory);
  const other = courses.filter((c) => !c.isMandatory);
  const missing = courses.reduce((n, c) => n + c.requiredTypes.filter((t) => c.groups[t] == null).length, 0);
  const items = weekItems(courses);
  const clashes = countClashes(items);
  const remove = (c) => ctx.confirm(`Are you sure you want to remove ${c.courseCode} from this schedule?`, () =>
    ctx.run(() => ctx.api('DELETE', `${API}/students/${ctx.id}/courses/${enc(c.courseCode)}`), `${c.courseCode} removed.`));
  const openGroups = (code, type) => { setView({ name: 'groups', code, type }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const hours = draft.creditHours;

  const crumb = (
    <div className="aw-topbar">
      <nav className="aw-crumb" aria-label="Breadcrumb">
        <button type="button" onClick={view.name === 'workspace' ? onBack : () => setView({ name: 'workspace' })}>{view.name === 'workspace' ? 'Advising students' : student.fullName}</button>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{view.name === 'workspace' ? student.fullName : view.name === 'check' ? 'Check and send' : 'Choose groups'}</span>
      </nav>
    </div>
  );

  if (view.name === 'groups') {
    const course = courses.find((c) => c.courseCode === view.code);
    if (course) return <div className="aw">{crumb}<GroupsView ctx={ctx} draft={draft} course={course} initialType={view.type} tick={tick} onBack={() => setView({ name: 'workspace' })} /></div>;
  }
  if (view.name === 'check') return <div className="aw">{crumb}<CheckView ctx={ctx} draft={draft} student={student} tick={tick} renderRequests={renderRequests} onBack={() => setView({ name: 'workspace' })} /></div>;

  return (
    <div className="aw">
      {crumb}
      <section className="aw-card aw-head">
        <dl className="aw-facts">
          <div><dt>Advising reason</dt><dd className="is-accent">{student.advisingReason || '—'}</dd></div>
          <div><dt>Allowance</dt><dd>{hours?.totalAllowedHours ?? '—'} h{hours && Number(hours.extraHoursApproved) ? <small> ({hours.allowedHours} + {hours.extraHoursApproved})</small> : null}</dd></div>
          <div><dt>Advisor</dt><dd>{student.assignedAdvisor?.fullName || '—'}</dd></div>
        </dl>
        <div className="aw-head-actions">
          {termSelect}
          {onOpenHistory && <button type="button" className="aw-btn" onClick={() => onOpenHistory(student.studentId || student.id)}>Academic history</button>}
          {ctx.editable && <button type="button" className="aw-btn" disabled={ctx.busy} onClick={() => onSave(() => { setView({ name: 'check' }); window.scrollTo({ top: 0, behavior: 'smooth' }); })}>{I.save}Save draft</button>}
          <button type="button" className="aw-btn is-primary" onClick={() => { setView({ name: 'check' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Check and send{I.arrow}</button>
        </div>
      </section>

      {phase !== 'draft' && !noticeHidden && <div className="aw-readonly" role="status">
        <span aria-hidden="true">i</span>
        <p><b>{phase === 'processed' ? 'This schedule is processed' : 'Ready for student review'}</b>{phase === 'processed' ? 'It is read-only. To make changes, reopen it from Check and send.' : 'It is read-only while the student reviews it. Process it from Check and send when it is final.'}</p>
        <button type="button" className="aw-icon" aria-label="Dismiss this message" onClick={() => setNoticeHidden(true)}>{I.cross}</button>
      </div>}

      <div className="aw-summary-row">
        <CreditBar hours={hours} />
        <section className="aw-card aw-summary-panel" aria-label="Student requests and preferences">
          <div className="aw-removals">{removalPanel}</div>
          <PreferencesCard prefs={prefs} lines={prefLines} />
        </section>
      </div>

      <div className="aw-body">
        <section className="aw-card aw-courses-card" aria-labelledby="aw-courses-title">
          <div className="aw-courses-head">
            <div><h3 id="aw-courses-title">Courses in this schedule</h3><small>{plural(courses.length, 'course')} · {missing ? `${plural(missing, 'group')} still to choose` : courses.length ? 'every group chosen' : 'nothing added yet'}</small></div>
            {ctx.editable && <button type="button" className="aw-btn is-primary" onClick={() => setAdding(true)}>{I.plus}Add course</button>}
          </div>
          {!courses.length ? <div className="aw-empty">
            <b>No courses yet</b>
            <p>{ctx.editable ? 'Start with the student’s mandatory courses. Then choose a lecture, tutorial and lab group for each one.' : 'This schedule has no courses.'}</p>
            {ctx.editable && <button type="button" className="aw-btn is-primary" onClick={() => setAdding(true)}>{I.plus}Add course</button>}
          </div> : <>
            {mandatory.length > 0 && <><div className="aw-label is-mandatory"><span>Mandatory · added first</span></div>
              <ul className="aw-course-list">{mandatory.map((c) => <CourseRow key={c.courseId} course={c} editable={ctx.editable} busy={ctx.busy} onGroups={openGroups} onRemove={remove} />)}</ul></>}
            {other.length > 0 && <><div className="aw-label"><span>Other eligible courses</span></div>
              <ul className="aw-course-list">{other.map((c) => <CourseRow key={c.courseId} course={c} editable={ctx.editable} busy={ctx.busy} onGroups={openGroups} onRemove={remove} />)}</ul></>}
          </>}
        </section>

        <aside className="aw-side">
          <section className="aw-card aw-side-card" aria-labelledby="aw-week-title">
            <div className="aw-side-head"><h3 id="aw-week-title">Week preview</h3><small className={clashes ? 'is-bad' : ''}>{clashes ? plural(clashes, 'clash') : 'No clashes'}</small></div>
            <WeekGrid items={items} compact />
            {onOpenSchedule && <p className="aw-schedule-link">Click <button type="button" onClick={() => onOpenSchedule(student.studentId || student.id)}>here</button> to view this student’s most updated schedule.</p>}
          </section>
        </aside>
      </div>

      {adding && <AddDrawer ctx={ctx} draft={draft} student={student} tick={tick} renderPreview={renderPreview} renderRequests={(code, requests) => renderRequests(code, requests, true)} onClose={() => setAdding(false)} />}
    </div>
  );
}

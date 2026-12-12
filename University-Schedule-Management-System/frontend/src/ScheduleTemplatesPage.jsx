import { DetailHead, Directory, useEnhanced } from './Enhanced.jsx';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ClearButton from './ClearButton.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorToast from './ErrorToast.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import GeneralSchedulePage from './GeneralSchedulePage.jsx';
import PageTitleBack from './PageTitleBack.jsx';
import ScheduleTemplateAssistant from './ScheduleTemplateAssistant.jsx';
import ScheduleTemplateForm, { TemplateSession, yearStart, fallbackCurrentYear } from './ScheduleTemplateForm.jsx';
import { FormSection } from './EditorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';
import SearchBar from './SearchBar.jsx';
import WeeklyTimetable from './WeeklyTimetable.jsx';
import './course-catalogues.css';
import './schedule-template-list.css';

const EMPTY_FILTERS = { academicYear: '', term: '', major: '', semester: '', studyGroup: '' };
const yearKey = value => String(value || '').trim().replace(/\s*\/\s*/, '-');
const templateKey = template => [template.academicYear, template.term, template.major, template.semester, template.studyGroup].join('|');
const displayValue = value => value == null || value === '' ? 'Not provided' : String(value);
const TYPE_ORDER = { lecture: 0, tutorial: 1, lab: 2 };
const DAY_ORDER = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const cap = value => String(value || '').charAt(0).toUpperCase() + String(value || '').slice(1);
// Square mark of a template in the list and the detail header: the semester, with the major under it, tinted per major.
const TemplateMark = ({ template }) => <span className={`st-mark is-${String(template.major || '').toLowerCase()}`}><b>S{displayValue(template.semester)}</b><small>{template.major || '—'}</small></span>;
// One entry per course, its meetings ordered lecture → tutorial → lab, then by day and time.
function byCourse(sessions) {
  const map = new Map();
  for (const session of sessions) {
    const code = session.courseCode || 'Course';
    if (!map.has(code)) map.set(code, { code, name: session.courseName || '', meetings: [] });
    map.get(code).meetings.push(session);
  }
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code)).map(course => ({
    ...course,
    meetings: course.meetings.sort((a, b) => (TYPE_ORDER[a.activityType] ?? 9) - (TYPE_ORDER[b.activityType] ?? 9) || DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || String(a.startTime).localeCompare(String(b.startTime)))
  }));
}

function scheduleWeek(sessions) {
  return WEEK_DAYS.map(day => ({
    day,
    sessions: sessions.filter(session => session.day === day).map(session => ({
      ...session,
      type: session.activityType || session.type
    }))
  }));
}

function findTemplateScheduleConflicts(sessions) {
  const problems = [];
  const lectureGroups = new Map();
  for (const session of sessions) {
    if (session.activityType !== 'lecture') continue;
    const groups = lectureGroups.get(session.courseCode) || new Set();
    groups.add(String(session.groupNumber));
    lectureGroups.set(session.courseCode, groups);
  }
  for (const [courseCode, groups] of lectureGroups) {
    if (groups.size > 1) problems.push({
      key: `${courseCode}|lecture-groups`,
      message: `${courseCode}: lecture groups ${[...groups].join(', ')} are both in this schedule.`
    });
  }
  const minutes = value => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  sessions.forEach((a, index) => sessions.slice(index + 1).forEach(b => {
    const differentGroups = a.activityType !== 'lecture' && b.activityType !== 'lecture'
      && String(a.groupNumber) !== String(b.groupNumber);
    if (differentGroups || a.day !== b.day) return;
    const aStart = minutes(a.startTime);
    const aEnd = minutes(a.endTime);
    const bStart = minutes(b.startTime);
    const bEnd = minutes(b.endTime);
    if (aStart !== null && aEnd !== null && bStart !== null && bEnd !== null && aStart < bEnd && bStart < aEnd) {
      const start = Math.max(aStart, bStart);
      const end = Math.min(aEnd, bEnd);
      const key = [a.courseCode, a.activityType, a.groupNumber, a.day, a.startTime, b.courseCode, b.activityType, b.groupNumber, b.startTime].sort().join('|');
      problems.push({
        key,
        message: `${a.day}, ${clock(start)}–${clock(end)}: ${a.courseCode} ${a.activityType} group ${a.groupNumber} overlaps ${b.courseCode} ${b.activityType} group ${b.groupNumber}.`
      });
    }
  }));
  return [...new Map(problems.map(problem => [problem.key, problem])).values()];
}

function useScheduleTemplateSplitter() {
  const [formWidth, setFormWidth] = useState(50);
  const drag = useRef(null);
  const start = event => {
    if (event.button > 0) return;
    const container = event.currentTarget.parentElement;
    if (!container) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {x: event.clientX, width: formWidth, containerWidth: container.getBoundingClientRect().width};
  };
  const move = event => {
    if (!drag.current) return;
    const {x, width, containerWidth} = drag.current;
    setFormWidth(Math.min(68, Math.max(32, width + (event.clientX - x) / containerWidth * 100)));
  };
  const end = () => { drag.current = null; };
  const resizeWithKeys = event => {
    const step = event.shiftKey ? 10 : 2;
    const change = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    if (!change) return;
    event.preventDefault();
    setFormWidth(width => Math.min(68, Math.max(32, width + change)));
  };
  return {formWidth, start, move, end, resizeWithKeys};
}

function ScheduleTemplateFormPanel({children, sessionCount}) {
  const bodyRef = useRef(null);
  const [active, setActive] = useState(0);
  const sections = [{title: 'Template details', icon: 'users'}, {title: 'Sessions', icon: 'calendar'}];

  function track() {
    const body = bodyRef.current;
    if (!body) return;
    const nodes = [...body.querySelectorAll('[data-section]')];
    const top = body.getBoundingClientRect().top + 26;
    setActive(Math.max(0, nodes.filter(node => node.getBoundingClientRect().top <= top).length - 1));
  }

  function go(index) {
    const body = bodyRef.current;
    const node = body?.querySelector(`[data-section="${sections[index].title}"]`);
    if (!body || !node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.scrollTo({
      top: body.scrollTop + node.getBoundingClientRect().top - body.getBoundingClientRect().top - 18,
      behavior: reduced ? 'auto' : 'smooth'
    });
  }

  return <div className="st-editor-form-shell">
    <div className="ed-main">
      <nav className="ed-rail" aria-label="Form sections">
        {sections.map((section, index) => <button type="button" key={section.title}
          className={active === index ? 'is-active' : ''} aria-current={active === index ? 'step' : undefined}
          onClick={() => go(index)}>
          <Icon name={section.icon} size={18}/><span>{section.title}</span>
          {section.title === 'Sessions' && sessionCount > 0 && <em>{sessionCount}</em>}
        </button>)}
      </nav>
      <div className="ed-body" ref={bodyRef} onScroll={track}>{children}</div>
    </div>
  </div>;
}

function ScheduleTemplateCreatePage({ base, token, onCreated, onOpenExistingTemplate, onClose }) {
  const [count, setCount] = useState(0);
  const [previewSessions, setPreviewSessions] = useState([]);
  const splitter = useScheduleTemplateSplitter();
  const conflicts = findTemplateScheduleConflicts(previewSessions);
  const previewMessage = conflicts.length
    ? `${conflicts.length} schedule conflict${conflicts.length === 1 ? '' : 's'} found. See where they overlap below.`
    : previewSessions.length ? 'No schedule conflicts. This group is free.' : 'Choose a course group to preview the schedule.';
  const titleId = useId();

  return <section className="eh-page st-template-editor-page" aria-labelledby={titleId}>
    <header className="st-template-editor-heading ed-head">
      <PageTitleBack onBack={onClose} label="Back to schedule templates" noHelp>
        <div><span>SCHEDULE TEMPLATES</span><h1 id={titleId}>Create schedule template</h1></div>
      </PageTitleBack>
      <span>{count} session{count === 1 ? '' : 's'}</span>
    </header>
    <div className="st-editor-split" style={{'--st-form-width': `${splitter.formWidth}%`}}>
      <div className="st-editor-form">
        <ScheduleTemplateFormPanel sessionCount={count}>
          <ScheduleTemplateForm editor mode="create" base={base} token={token} title="Create schedule template"
            onCreated={onCreated} onOpenExistingTemplate={onOpenExistingTemplate}
            onSchedulePreviewChange={setPreviewSessions} inlineConfirm onCancel={onClose} onCountChange={setCount}/>
        </ScheduleTemplateFormPanel>
      </div>
      <div className="st-editor-splitter" role="separator" tabIndex={0} aria-label="Resize form and schedule preview"
        aria-valuemin={32} aria-valuemax={68} aria-valuenow={Math.round(splitter.formWidth)}
        aria-valuetext={`Form ${Math.round(splitter.formWidth)}%, schedule preview ${100 - Math.round(splitter.formWidth)}%`}
        onPointerDown={splitter.start} onPointerMove={splitter.move} onPointerUp={splitter.end}
        onPointerCancel={splitter.end} onLostPointerCapture={splitter.end} onKeyDown={splitter.resizeWithKeys}>
        <span aria-hidden="true"/>
      </div>
      <aside className="st-editor-preview" aria-label="Live schedule preview">
        <header><h2>Schedule preview</h2><p className={conflicts.length ? 'has-conflicts' : ''} role={conflicts.length ? 'alert' : 'status'}>{previewMessage}</p></header>
        {conflicts.length > 0 && <ul className="st-preview-conflicts">{conflicts.map(problem => <li key={problem.key}>{problem.message}</li>)}</ul>}
        <div className={`general-schedule-inline-preview${previewSessions.length ? '' : ' is-empty'}`}>
          <WeeklyTimetable week={scheduleWeek(previewSessions)} showHeading={false} showTimeHint={false} label="New general schedule preview"/>
        </div>
      </aside>
    </div>
  </section>;
}

function ScheduleTemplateUpdateDialog({ template, base, token, onUpdated, onClose }) {
  const titleId = useId();
  const splitter = useScheduleTemplateSplitter();
  const [major, setMajor] = useState(template.major || '');
  const [semester, setSemester] = useState(String(template.semester ?? ''));
  const [studyGroup, setStudyGroup] = useState(template.studyGroup || '');
  const [attempted, setAttempted] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offerings, setOfferings] = useState([]);
  const [offeringsLoading, setOfferingsLoading] = useState(true);
  const [offeringsError, setOfferingsError] = useState('');
  const [removal, setRemoval] = useState(null);
  const initialRows = useMemo(() => {
    // A template stores one session per weekly meeting; the form shows one row per group.
    const seen = new Set();
    return (template.sessions || []).filter(session => {
      const key = `${session.courseCode}|${session.activityType}|${session.groupNumber}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(session => ({ courseCode: session.courseCode, activityType: session.activityType, groupNumber: String(session.groupNumber) }));
  }, [template]);
  const [rows, setRows] = useState(initialRows);
  const root = String(base || '').replace(/\/$/, '');
  const originalMajor = String(template.major ?? '');
  const originalStudyGroup = String(template.studyGroup ?? '');
  const majorMissing = attempted && !major.trim();
  const semesterNumber = Number(semester);
  const semesterInvalid = attempted && (!semester.trim() || !Number.isInteger(semesterNumber) || semesterNumber < 1 || semesterNumber > 20);
  const studyGroupMissing = attempted && !studyGroup.trim();
  const rowKey = list => list.map(row => `${row.courseCode}|${row.activityType}|${row.groupNumber}`).sort().join(',');
  const sessionsChanged = rowKey(rows) !== rowKey(initialRows);
  const detailsChanged = major.trim().toUpperCase() !== originalMajor.toUpperCase()
    || semesterNumber !== Number(template.semester)
    || studyGroup.trim() !== originalStudyGroup;
  const changed = detailsChanged || sessionsChanged;
  const valid = Boolean(major.trim()) && Number.isInteger(semesterNumber) && semesterNumber >= 1 && semesterNumber <= 20 && Boolean(studyGroup.trim());

  // Published course offerings, so sessions can only be picked from real ones.
  useEffect(() => {
    const controller = new AbortController();
    setOfferingsLoading(true);
    setOfferingsError('');
    (async () => {
      try {
        const response = await fetch(`${root}/api/offerings?status=published`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error('Could not load the published course offerings.');
        if (!controller.signal.aborted) setOfferings(data.offerings || []);
      } catch (failure) {
        if (!controller.signal.aborted) setOfferingsError(failure.message);
      } finally {
        if (!controller.signal.aborted) setOfferingsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [root, token]);

  const sameCode = (a, b) => String(a ?? '').replace(/\s+/g, '').toUpperCase() === String(b ?? '').replace(/\s+/g, '').toUpperCase();
  const available = useMemo(() => offerings
    .filter(offering => yearKey(offering.academicYear) === yearKey(template.academicYear)
      && offering.term === template.term
      && (offering.eligibleGroups || []).some(group => String(group.major).toUpperCase() === major.trim().toUpperCase() && String(group.semester) === String(semesterNumber)))
    .sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode))),
  [offerings, template, major, semesterNumber]);
  const offeringOf = row => available.find(offering => sameCode(offering.courseCode, row.courseCode));
  const slotsOf = row => (offeringOf(row)?.slots || []).filter(slot => slot.type === row.activityType && String(slot.groupNumber) === row.groupNumber);
  const typesOf = row => {
    const types = new Set((offeringOf(row)?.slots || []).map(slot => slot.type));
    return ['lecture', 'tutorial', 'lab'].filter(type => types.has(type));
  };
  // The lecture group is the study group itself; tutorials / labs are the ones whose parent lecture group is the study group.
  const eligibleSlots = row => (offeringOf(row)?.slots || []).filter(slot => {
    if (slot.type !== row.activityType) return false;
    const group = studyGroup.trim();
    if (!group) return false;
    return slot.type === 'lecture' ? String(slot.groupNumber) === group : slot.parentGroup == null || String(slot.parentGroup) === group;
  });
  const groupsOf = (row, index) => {
    const taken = new Set(rows
      .filter((other, i) => i !== index && sameCode(other.courseCode, row.courseCode) && other.activityType === row.activityType)
      .map(other => other.groupNumber));
    return [...new Set(eligibleSlots(row).filter(slot => !taken.has(String(slot.groupNumber))).map(slot => String(slot.groupNumber)))].sort((a, b) => Number(a) - Number(b));
  };
  const previewSessions = rows.flatMap(row => {
    const offering = offeringOf(row);
    if (!offering || !row.activityType || !row.groupNumber) return [];
    return eligibleSlots(row)
      .filter(slot => String(slot.groupNumber) === String(row.groupNumber))
      .map(slot => ({
        courseCode: offering.courseCode,
        courseName: offering.courseName,
        activityType: row.activityType,
        type: row.activityType,
        groupNumber: String(row.groupNumber),
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room
      }));
  });
  const previewConflicts = findTemplateScheduleConflicts(previewSessions);
  const allRowsSelected = rows.length > 0 && rows.every(row => row.courseCode && row.activityType && row.groupNumber);
  const unavailableSelection = rows.some(row => row.courseCode && row.activityType && row.groupNumber
    && !eligibleSlots(row).some(slot => String(slot.groupNumber) === String(row.groupNumber)));
  const canSave = !offeringsLoading && !offeringsError && allRowsSelected && !unavailableSelection && !previewConflicts.length;
  const previewMessage = offeringsLoading ? 'Loading published course offerings…'
    : offeringsError ? offeringsError
      : previewConflicts.length ? `${previewConflicts.length} schedule conflict${previewConflicts.length === 1 ? '' : 's'} found. See where they overlap below.`
        : unavailableSelection ? 'Unavailable sessions are hidden from the preview. Choose a currently offered group.'
          : allRowsSelected && previewSessions.length ? 'No schedule conflicts. This group is free.'
            : 'Choose a course group to preview the schedule.';
  const typeName = type => type.charAt(0).toUpperCase() + type.slice(1);
  const setRow = (index, patch) => { setError(''); setRows(old => old.map((row, i) => i === index ? { ...row, ...patch } : row)); };

  function submit(event) {
    event.preventDefault();
    setAttempted(true);
    setError('');
    if (!valid) return; // every highlighted field says why
    if (!changed) return;
    const complete = rows.filter(row => row.courseCode && row.activityType && row.groupNumber !== '');
    if (complete.length !== rows.length) return setError('Finish or remove the incomplete session rows.');
    if (!complete.length) return setError('An update needs at least one session.');
    if (!canSave) return;
    const payload = {};
    if (major.trim().toUpperCase() !== originalMajor.toUpperCase()) payload.major = major.trim().toUpperCase();
    if (semesterNumber !== Number(template.semester)) payload.semester = semesterNumber;
    if (studyGroup.trim() !== originalStudyGroup) payload.studyGroup = studyGroup.trim();
    if (sessionsChanged) payload.sessions = complete.map(row => ({ courseCode: row.courseCode, activityType: row.activityType, groupNumber: String(row.groupNumber) }));
    setConfirmation({ payload, detailsChanged, sessionCount: complete.length, target: { major: major.trim().toUpperCase(), semester: semesterNumber, studyGroup: studyGroup.trim() } });
  }

  async function save(target) {
    setBusy(true);
    setError('');
    try {
      const path = [template.academicYear, template.term, template.major, template.semester, template.studyGroup].map(encodeURIComponent).join('/');
      const response = await fetch(`${root}/api/schedule-templates/${path}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(target.payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Could not update this schedule template.');
      onUpdated(data.template || { ...template, ...target.target });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const confirmationMessage = confirmation
    ? confirmation.detailsChanged
      ? `Are you sure you want to update this schedule template to ${confirmation.target.major}, semester ${confirmation.target.semester}, study group ${confirmation.target.studyGroup}${confirmation.payload.sessions ? ` with ${confirmation.sessionCount} session${confirmation.sessionCount === 1 ? '' : 's'}` : ''}?`
      : `Are you sure you want to update the sessions of this schedule template (${confirmation.sessionCount} session${confirmation.sessionCount === 1 ? '' : 's'})?`
    : '';

  const hint = (row, index) => row.activityType && !groupsOf(row, index).length && !row.groupNumber
    ? `No ${row.activityType} group under study group ${studyGroup.trim()} in this course.`
    : 'Day, time and room appear once a group is chosen.';

  return <section className="eh-page st-template-editor-page" aria-labelledby={titleId}>
    <header className="st-template-editor-heading ed-head">
      <PageTitleBack onBack={onClose} label="Back to schedule templates" noHelp>
        <div><span>SCHEDULE TEMPLATES</span><h1 id={titleId}>Update schedule template</h1></div>
      </PageTitleBack>
      <span>{rows.length} session{rows.length === 1 ? '' : 's'}</span>
    </header>
    <div className="st-editor-split" style={{'--st-form-width': `${splitter.formWidth}%`}}>
      <div className="st-editor-form">
      <ScheduleTemplateFormPanel sessionCount={rows.length}>
      <form className="st-form" noValidate onSubmit={submit}>
        <fieldset disabled={busy || Boolean(confirmation) || removal !== null}><legend className="header-sr-only">Schedule template details</legend>
          <FormSection title="Template details" icon="users" note="Term, major, semester and study group" className="st-section is-violet">
            <div className="st-term">
              <span className="st-term-icon" aria-hidden="true"><Icon name="calendar" size={20}/></span>
              <div><small>Term · cannot change</small><b>{template.term} {template.academicYear}</b></div>
            </div>
            <div className="st-fields">
              <label className="catalogue-field"><span>Major <i className="required-mark">Required</i></span>
                <input required maxLength={60} value={major} aria-invalid={majorMissing || undefined} aria-describedby={majorMissing ? `${titleId}-major-error` : undefined} onChange={event => { setMajor(event.target.value); setError(''); }}/>
                {majorMissing && <small id={`${titleId}-major-error`} className="schedule-template-field-error">This field is required</small>}
              </label>
              <label className="catalogue-field"><span>Semester <i className="required-mark">Required</i></span>
                <input required type="number" min="1" max="20" step="1" value={semester} aria-invalid={semesterInvalid || undefined} aria-describedby={semesterInvalid ? `${titleId}-semester-error` : undefined} onChange={event => { setSemester(event.target.value); setError(''); }}/>
                {semesterInvalid && <small id={`${titleId}-semester-error`} className="schedule-template-field-error">{semester.trim() ? 'Choose a whole number from 1 to 20' : 'This field is required'}</small>}
              </label>
              <label className="catalogue-field"><span>Study group <i className="required-mark">Required</i></span>
                <input required maxLength={30} value={studyGroup} aria-invalid={studyGroupMissing || undefined} aria-describedby={studyGroupMissing ? `${titleId}-group-error` : undefined} onChange={event => { setStudyGroup(event.target.value); setError(''); }}/>
                {studyGroupMissing && <small id={`${titleId}-group-error`} className="schedule-template-field-error">This field is required</small>}
              </label>
            </div>
          </FormSection>
          <FormSection title="Sessions" icon="calendar" note="At least one · from published offerings" className="st-section is-blue">
            {!available.length && offerings.length > 0 && <p className="st-empty">No published course offering is open to this major and semester in this term.</p>}
            {!rows.length ? <p className="st-empty">No sessions. Add at least one before saving.</p> : <div className="st-sessions">{rows.map((row, index) => {
              const offering = offeringOf(row);
              const groups = groupsOf(row, index);
              return <TemplateSession key={index} index={index} type={row.activityType} disabled={busy} onRemove={() => setRemoval(index)} slots={slotsOf(row)} hint={hint(row, index)}>
                <label className="catalogue-field"><span>Course</span>
                  <select data-native-select value={offering?.courseCode ?? row.courseCode} disabled={busy} onChange={event => setRow(index, { courseCode: event.target.value, activityType: '', groupNumber: '' })}>
                    <option value="">Choose a course</option>
                    {available.map(item => <option key={item.id} value={item.courseCode}>{item.courseCode} — {item.courseName}</option>)}
                    {row.courseCode && !offering && <option value={row.courseCode}>{row.courseCode} (not offered)</option>}
                  </select></label>
                <label className="catalogue-field"><span>Activity type</span>
                  <select data-native-select value={row.activityType} disabled={busy || !offering} onChange={event => {
                    const type = event.target.value;
                    const options = type ? groupsOf({ ...row, activityType: type }, index) : [];
                    // A lecture group is the study group, so it is chosen automatically.
                    setRow(index, { activityType: type, groupNumber: type === 'lecture' && options.length === 1 ? options[0] : '' });
                  }}>
                    <option value="">Choose a type</option>
                    {typesOf(row).map(type => <option key={type} value={type}>{typeName(type)}</option>)}
                    {row.activityType && !typesOf(row).includes(row.activityType) && <option value={row.activityType}>{typeName(row.activityType)}</option>}
                  </select></label>
                <label className="catalogue-field"><span>Group</span>
                  <select data-native-select value={row.groupNumber} disabled={busy || !row.activityType} onChange={event => setRow(index, { groupNumber: event.target.value })}>
                    <option value="">Choose a group</option>
                    {groups.map(group => <option key={group} value={group}>Group {group}</option>)}
                    {row.groupNumber && !groups.includes(row.groupNumber) && <option value={row.groupNumber}>Group {row.groupNumber}</option>}
                  </select></label>
              </TemplateSession>;
            })}</div>}
            <button type="button" className="secondary-button st-add" disabled={busy || !available.length} onClick={() => { setError(''); setRows(old => [...old, { courseCode: '', activityType: '', groupNumber: '' }]); }}><Icon name="plus" size={17}/>Add session</button>
          </FormSection>
        </fieldset>
        <div className="catalogue-form-actions pe-actions">
          <button type="button" className="secondary-button" disabled={busy || Boolean(confirmation) || removal !== null} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={busy || Boolean(confirmation) || removal !== null || !changed || !canSave}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
        {error && <ErrorToast message={error} dismissLabel="Dismiss schedule template error" onDismiss={() => setError('')}/>}
        {removal !== null && <AccountStatusConfirmation className="schedule-template-confirmation" message={`Are you sure you want to remove session ${removal + 1}?`} dismissLabel="Close session removal confirmation" onCancel={() => setRemoval(null)} onConfirm={() => { const index = removal; setRemoval(null); setError(''); setRows(old => old.filter((_, rowIndex) => rowIndex !== index)); }}/>}
        {confirmation && <AccountStatusConfirmation className="schedule-template-confirmation" message={confirmationMessage} dismissLabel="Close schedule template update confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>}
      </ScheduleTemplateFormPanel>
      </div>
        <div className="st-editor-splitter" role="separator" tabIndex={0} aria-label="Resize form and schedule preview"
          aria-valuemin={32} aria-valuemax={68} aria-valuenow={Math.round(splitter.formWidth)}
          aria-valuetext={`Form ${Math.round(splitter.formWidth)}%, schedule preview ${100 - Math.round(splitter.formWidth)}%`}
          onPointerDown={splitter.start} onPointerMove={splitter.move} onPointerUp={splitter.end}
          onPointerCancel={splitter.end} onLostPointerCapture={splitter.end} onKeyDown={splitter.resizeWithKeys}>
          <span aria-hidden="true"/>
        </div>
        <aside className="st-editor-preview" aria-label="Live schedule preview">
          <header><h2>Schedule preview</h2><p className={`${previewConflicts.length || offeringsError ? 'has-conflicts' : ''}${unavailableSelection ? ' has-unavailable' : ''}`} role={offeringsError || previewConflicts.length || unavailableSelection ? 'alert' : 'status'}>{previewMessage}</p></header>
          {previewConflicts.length > 0 && <ul className="st-preview-conflicts">{previewConflicts.map(problem => <li key={problem.key}>{problem.message}</li>)}</ul>}
          <div className={`general-schedule-inline-preview${previewSessions.length ? '' : ' is-empty'}`}>
            <WeeklyTimetable week={scheduleWeek(previewSessions)} showHeading={false} showTimeHint={false} label="Updated general schedule preview"/>
          </div>
        </aside>
    </div>
  </section>;
}

export default function ScheduleTemplatesPage({ base, token }) {
  const enhanced = useEnhanced();
  const [openKey, setOpenKey] = useState(null);
  const root = String(base || '').replace(/\/$/, '');
  const [templates, setTemplates] = useState([]);
  // Templates of past academic years stay viewable but can no longer be updated.
  const [currentYear, setCurrentYear] = useState(fallbackCurrentYear());
  const editable = template => yearStart(template?.academicYear) >= yearStart(currentYear);
  const PAST_YEAR_NOTE = `Past academic year: templates can only be updated for ${currentYear} onward.`;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);
  const [updatingTemplate, setUpdatingTemplate] = useState(null);
  const [viewingTemplate, setViewingTemplate] = useState(null);
  const [success, setSuccess] = useState('');
  const [successVersion, setSuccessVersion] = useState(0);
  const id = useId();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    (async () => {
      try {
        const response = await fetch(`${root}/api/schedule-templates`, { headers, signal: controller.signal });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || 'Could not load schedule templates.');
        if (!controller.signal.aborted) {
          setTemplates(Array.isArray(data.templates) ? data.templates : []);
          if (data.currentAcademicYear) setCurrentYear(data.currentAcademicYear);
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [root, token, reload]);

  const years = [...new Set(templates.map(template => yearKey(template.academicYear)).filter(Boolean))].sort().reverse();
  const terms = [...new Set(templates.map(template => template.term).filter(Boolean))].sort();
  const majors = [...new Set(templates.map(template => template.major).filter(Boolean))].sort();
  const semesters = [...new Set(templates.map(template => String(template.semester)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  const studyGroups = [...new Set(templates.map(template => String(template.studyGroup)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  const filteredTemplates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return templates.filter(template => {
      const sessionText = (template.sessions || []).map(session => `${session.courseCode || ''} ${session.activityType || ''} ${session.groupNumber || ''}`).join(' ');
      const text = `${template.academicYear} ${template.term} ${template.major} ${template.semester} ${template.studyGroup} ${sessionText}`.toLowerCase();
      return (!query || text.includes(query))
        && (!filters.academicYear || yearKey(template.academicYear) === filters.academicYear)
        && (!filters.term || template.term === filters.term)
        && (!filters.major || template.major === filters.major)
        && (!filters.semester || String(template.semester) === filters.semester)
        && (!filters.studyGroup || String(template.studyGroup) === filters.studyGroup);
    });
  }, [templates, search, filters]);
  const filtersActive = Object.values(filters).some(Boolean);
  const activeFilterCount = useMemo(() => Object.values(filters).filter(Boolean).length, [filters]);
  const refresh = useCallback(() => setReload(value => value + 1), []);

  const handleTemplateCreated = ({message}) => {
      setCreateOpen(false);
      setSuccessVersion(value => value + 1);
      setSuccess(message);
      refresh();
    };
  const createAction = <button type="button" className="primary-button" disabled={loading} onClick={() => setCreateOpen(true)}><span aria-hidden="true">+</span> Create template</button>;
  const handleTemplateUpdated = updated => {
      setUpdatingTemplate(null);
      setSuccessVersion(value => value + 1);
      setSuccess(`Schedule template updated for ${updated.major}, semester ${updated.semester}, study group ${updated.studyGroup}.`);
      refresh();
    };
  const handleAssistantApplied = () => {
    refresh();
  };

  if (createOpen) {
    return <ScheduleTemplateCreatePage base={base} token={token} onCreated={handleTemplateCreated}
      onOpenExistingTemplate={template => { setCreateOpen(false); setUpdatingTemplate(template); }}
      onClose={() => setCreateOpen(false)}/>;
  }
  if (updatingTemplate) {
    return <ScheduleTemplateUpdateDialog template={updatingTemplate} base={base} token={token}
      onClose={() => setUpdatingTemplate(null)} onUpdated={handleTemplateUpdated}/>;
  }
  if (viewingTemplate) {
    return <>
      <GeneralSchedulePage template={viewingTemplate} base={base} token={token}
        onBack={() => setViewingTemplate(null)}
        onUpdate={editable(viewingTemplate) ? () => { setViewingTemplate(null); setUpdatingTemplate(viewingTemplate); } : undefined}/>
      {success && <LoginSuccessToast key={successVersion} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
    </>;
  }

  if (enhanced) {
    const open = filteredTemplates.find(template => templateKey(template) === openKey);
    const sessions = Array.isArray(open?.sessions) ? open.sessions : [];
    const courses = byCourse(sessions);
    return <section className="eh-page schedule-templates-page">
      {success && <LoginSuccessToast key={successVersion} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
      <ScheduleTemplateAssistant base={base} token={token} templates={templates} currentYear={currentYear} onApplied={handleAssistantApplied}/>
      <SearchBar value={search} onChange={setSearch} placeholder="Search…" ariaLabel="Search schedule templates" activeCount={activeFilterCount}>
        <label className="catalogue-field"><span>Academic year</span><select data-native-select value={filters.academicYear} onChange={event => setFilters(current => ({ ...current, academicYear: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="catalogue-field"><span>Term</span><select data-native-select value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{terms.map(term => <option key={term}>{term}</option>)}</select></label>
        <label className="catalogue-field"><span>Major</span><select data-native-select value={filters.major} onChange={event => setFilters(current => ({ ...current, major: event.target.value }))}><option value="">All majors</option>{majors.map(major => <option key={major}>{major}</option>)}</select></label>
        <label className="catalogue-field"><span>Semester</span><select data-native-select value={filters.semester} onChange={event => setFilters(current => ({ ...current, semester: event.target.value }))}><option value="">All semesters</option>{semesters.map(semester => <option key={semester}>{semester}</option>)}</select></label>
        <label className="catalogue-field"><span>Study group</span><select data-native-select value={filters.studyGroup} onChange={event => setFilters(current => ({ ...current, studyGroup: event.target.value }))}><option value="">All study groups</option>{studyGroups.map(group => <option key={group}>{group}</option>)}</select></label>
        <ClearButton className="secondary-button" disabled={!filtersActive} onClear={() => setFilters(EMPTY_FILTERS)}>Clear</ClearButton>
      </SearchBar>
      <Directory label="Schedule templates" head={`${filteredTemplates.length}${search || filtersActive ? ` of ${templates.length}` : ''} schedule template${filteredTemplates.length === 1 ? '' : 's'}`} actions={createAction} loading={loading} loadingLabel="Loading schedule templates…" error={loadError} onRetry={refresh}
        empty={templates.length ? 'No schedule templates match your search or filters.' : 'No schedule templates have been created yet.'} columns={['Template', 'Term', 'Study group', 'Sessions']} template="minmax(240px, 1.4fr) minmax(170px, 1fr) minmax(120px, .7fr) minmax(110px, .6fr)"
        rows={filteredTemplates.map(template => ({ id: templateKey(template), mark: <TemplateMark template={template}/>, name: `${displayValue(template.major)} · Semester ${displayValue(template.semester)}`, sub: `${template.term} ${template.academicYear}`, cells: [`${template.term} ${template.academicYear}`, `Study group ${displayValue(template.studyGroup)}`], badge: [`${(template.sessions || []).length} session${(template.sessions || []).length === 1 ? '' : 's'}`, (template.sessions || []).length ? 'violet' : 'neutral'], label: `${template.major} semester ${template.semester}, study group ${template.studyGroup}, ${template.term} ${template.academicYear}` }))}
        selectedId={openKey} onSelect={row => setOpenKey(openKey === row.id ? null : row.id)} detailLabel="Schedule template"
        detail={open && <>
          <DetailHead name={`${displayValue(open.major)} · Semester ${displayValue(open.semester)}`} mark={<TemplateMark template={open}/>} kicker="SCHEDULE TEMPLATE" sub={`Study group ${displayValue(open.studyGroup)} · ${open.term} ${open.academicYear}`} onClose={() => setOpenKey(null)} actions={<>
            <button type="button" className="secondary-button" onClick={() => setViewingTemplate(open)}>View general schedule</button>
            <button type="button" className="primary-button st-update" aria-label={`Update template for ${open.major} semester ${open.semester}, study group ${open.studyGroup}`} disabled={!editable(open)} title={editable(open) ? undefined : PAST_YEAR_NOTE} onClick={() => setUpdatingTemplate(open)}><Icon name="edit" size={16}/>Update</button>
          </>}/>
          <div className="admin-directory-content st-detail">
            <div className="st-tiles">
              {[['calendar', 'Term', `${open.term} ${open.academicYear}`], ['users', 'Study group', displayValue(open.studyGroup)], ['book', 'Courses', courses.length], ['clock', 'Weekly sessions', sessions.length]].map(([icon, label, value]) => <div className="st-tile" key={label}>
                <span aria-hidden="true"><Icon name={icon} size={18}/></span><div><small>{label}</small><b>{value}</b></div>
              </div>)}
            </div>
            <span className={`st-ready${sessions.length ? '' : ' is-empty'}`}><Icon name={sessions.length ? 'check' : 'alert'} size={15}/>{sessions.length ? 'Ready for normal-student schedules' : 'No sessions yet: update the template to add them'}</span>
            {courses.length > 0 && <section className="st-courses" aria-label="Sessions by course">
              <h3>Sessions <em>{sessions.length}</em></h3>
              <div className="st-course-grid">{courses.map(course => <article className="st-course" key={course.code}>
                <header><span aria-hidden="true"><Icon name="book" size={17}/></span><div><b>{course.code}</b>{course.name && <small>{course.name}</small>}</div><em>{course.meetings.length}</em></header>
                <ul>{course.meetings.map((meeting, index) => <li key={index}>
                  <span className={`st-type is-${meeting.activityType || 'other'}`}>{cap(meeting.activityType) || 'Session'} {displayValue(meeting.groupNumber)}</span>
                  <span className="st-when">{meeting.day ? <><b>{meeting.day.slice(0, 3)}</b> {meeting.startTime}–{meeting.endTime}</> : '—'}</span>
                  <span className="st-room"><Icon name="pin" size={13}/>{meeting.room || '—'}</span>
                </li>)}</ul>
              </article>)}</div>
            </section>}
          </div>
        </>}/>
    </section>;
  }

  return <section className="course-catalogues-page schedule-templates-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head catalogue-page-heading">
      <div><h1 id={`${id}-title`}>Normal student schedule template</h1></div>
    </div>
    {success && <LoginSuccessToast key={successVersion} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
    <ScheduleTemplateAssistant base={base} token={token} templates={templates} currentYear={currentYear} onApplied={handleAssistantApplied}/>
    <SearchBar
      value={search}
      onChange={setSearch}
      placeholder="Search…"
      activeCount={activeFilterCount}
    >
      <div className="catalogue-filters schedule-template-filters" id={`${id}-filters`}>
        <label className="catalogue-field"><span>Academic year</span><select data-native-select value={filters.academicYear} onChange={event => setFilters(current => ({ ...current, academicYear: event.target.value }))}><option value="">All academic years</option>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="catalogue-field"><span>Term</span><select data-native-select value={filters.term} onChange={event => setFilters(current => ({ ...current, term: event.target.value }))}><option value="">All terms</option>{terms.map(term => <option key={term}>{term}</option>)}</select></label>
        <label className="catalogue-field"><span>Major</span><select data-native-select value={filters.major} onChange={event => setFilters(current => ({ ...current, major: event.target.value }))}><option value="">All majors</option>{majors.map(major => <option key={major}>{major}</option>)}</select></label>
        <label className="catalogue-field"><span>Semester</span><select data-native-select value={filters.semester} onChange={event => setFilters(current => ({ ...current, semester: event.target.value }))}><option value="">All semesters</option>{semesters.map(semester => <option key={semester}>{semester}</option>)}</select></label>
        <label className="catalogue-field"><span>Study group</span><select data-native-select value={filters.studyGroup} onChange={event => setFilters(current => ({ ...current, studyGroup: event.target.value }))}><option value="">All study groups</option>{studyGroups.map(group => <option key={group}>{group}</option>)}</select></label>
        <ClearButton className="secondary-button catalogue-clear" disabled={!filtersActive} onClear={() => setFilters(EMPTY_FILTERS)}/>
      </div>
    </SearchBar>
    <div className="schedule-template-count-row">
      <p className="catalogue-count" role="status" aria-live="polite">{loading ? 'Loading schedule templates…' : loadError ? 'Schedule templates unavailable' : `${filteredTemplates.length}${search || filtersActive ? ` of ${templates.length}` : ''} schedule template${filteredTemplates.length === 1 ? '' : 's'}`}</p>
      {createAction}
    </div>
    {loadError ? <div className="catalogue-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={refresh}>Try again</button></div>
      : loading ? <ListSkeleton inset rows={6} label="Loading schedule templates…"/>
      : !filteredTemplates.length ? <div className="catalogue-state">{templates.length ? 'No schedule templates match your search or filters.' : 'No schedule templates have been created yet.'}</div>
      : <div className="catalogue-list">{filteredTemplates.map(template => {
        const sessions = Array.isArray(template.sessions) ? template.sessions : [];
        return <article className="catalogue-card schedule-template-card" key={templateKey(template)} aria-label={`${template.major} semester ${template.semester}, study group ${template.studyGroup}, ${template.term} ${template.academicYear}`}>
          <header className="catalogue-card-header">
            <div className="catalogue-card-identity">
              <div className="schedule-template-badges"><span className="catalogue-code">{template.term} {template.academicYear}</span><span className="schedule-template-study-group">Study group {displayValue(template.studyGroup)}</span></div>
              <h2>{displayValue(template.major)} · Semester {displayValue(template.semester)}</h2>
              <div className="catalogue-snippet"><span>{sessions.length} session{sessions.length === 1 ? '' : 's'}</span><span>Ready for normal-student schedules</span></div>
            </div>
            <div className="catalogue-card-actions">
              <button type="button" className="secondary-button" onClick={() => setViewingTemplate(template)}>View general schedule</button>
              <button type="button" className="catalogue-edit" aria-label={`Update template for ${template.major} semester ${template.semester}, study group ${template.studyGroup}`} disabled={!editable(template)} title={editable(template) ? undefined : PAST_YEAR_NOTE} onClick={() => setUpdatingTemplate(template)}>Update</button>
            </div>
          </header>
          {sessions.length > 0 && <details className="schedule-template-session-details">
            <summary>View sessions ({sessions.length})</summary>
            <ul>{sessions.map((session, index) => <li key={`${session.courseCode || 'session'}-${session.activityType || ''}-${session.groupNumber || ''}-${index}`}>
              <strong>{displayValue(session.courseCode)}</strong><span>{session.activityType ? `${session.activityType} group ${displayValue(session.groupNumber)}` : `Group ${displayValue(session.groupNumber)}`}</span>
            </li>)}</ul>
          </details>}
        </article>;
      })}</div>}
  </section>;
}
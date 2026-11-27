import {useCallback, useEffect, useId, useMemo, useState} from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorToast from './ErrorToast.jsx';
import { FormSection } from './EditorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';
import './schedule-template-form.css';
import './schedule-template-editor.css';

// Create / update form for normal-student schedule templates.
//  - Academic year, term, major, semester (and study group when updating) are linked:
//    each list only shows values that exist together in the data, and picking one
//    narrows all the others.
//  - Sessions can only be chosen from published course offerings of that cohort.
//  - Create: sessions are optional. Update: at least one session is required.

const yearKey = (year) => String(year || '').replace('/', '-');
// Only the current academic year and later ones can get a new or edited template.
export const yearStart = (year) => Number(/^(\d{4})[-/]\d{4}$/.exec(String(year || '').trim())?.[1]);
export const fallbackCurrentYear = () => { const now = new Date(); const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1; return `${start}-${start + 1}`; };
const sameCode = (a, b) => String(a ?? '').replace(/\s+/g, '').toUpperCase() === String(b ?? '').replace(/\s+/g, '').toUpperCase();
const COHORT = ['academicYear', 'term', 'major', 'semester'];
const LABELS = {
  academicYear: 'Academic year',
  term: 'Term',
  major: 'Major',
  semester: 'Semester',
  studyGroup: 'Study group'
};
const blankRow = {courseCode: '', activityType: '', groupNumber: ''};
const typeName = (type) => type.charAt(0).toUpperCase() + type.slice(1);

// One session of a template in the create / update window: tinted by its activity type, the offering's slots underneath.
export function TemplateSession({index, type, disabled, onRemove, slots, hint, children}) {
  return <article className={`st-session${type ? ` is-${type}` : ''}`}>
    <header>
      <span className="st-session-number">{index + 1}</span>
      <b>Session {index + 1}</b>
      {type && <span className="st-session-type">{typeName(type)}</span>}
      <button type="button" className="st-session-remove" disabled={disabled} aria-label={`Remove session ${index + 1}`} title="Remove" onClick={onRemove}><Icon name="trash" size={17}/></button>
    </header>
    <div className="st-session-fields">{children}</div>
    <div className="st-session-slots">
      {slots.length
        ? slots.map((slot, k) => <span key={k} className="st-slot"><Icon name="clock" size={15}/>{slot.day} · {slot.startTime}–{slot.endTime}<em><Icon name="pin" size={14}/>Room {slot.room || '—'}</em></span>)
        : <small>{hint}</small>}
    </div>
  </article>;
}

// editor: laid out for EditorDialog (sections, sticky Cancel / Create); onCancel closes it; onCountChange reports the session count.
export default function ScheduleTemplateForm({mode, base, token, title, onCreated, onBusyChange, onOpenExistingTemplate, onSchedulePreviewChange, inlineConfirm = false, editor = false, onCancel, onCountChange}) {
  const update = mode === 'update';
  const fields = update ? [...COHORT, 'studyGroup'] : COHORT;
  const root = base.replace(/\/$/, '');

  const [offerings, setOfferings] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sel, setSel] = useState({});
  const [studyGroupText, setStudyGroupText] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => { onCountChange?.(rows.length); }, [rows.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [success, setSuccess] = useState('');
  const [removal, setRemoval] = useState(null);
  const [dismissedError, setDismissedError] = useState('');
  const [currentYear, setCurrentYear] = useState(fallbackCurrentYear());
  const id = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  async function load() {
    setLoading(true);
    setLoadError('');
    setDismissedError('');
    try {
      const headers = token ? {Authorization: `Bearer ${token}`} : {};
      const [off, tpl] = await Promise.all([
        fetch(`${root}/api/offerings?status=published`, {headers}),
        fetch(`${root}/api/schedule-templates`, {headers})
      ]);
      if (!off.ok) throw new Error('Could not load the published course offerings.');
      if (!tpl.ok) throw new Error('Could not load the existing schedule templates.');
      setOfferings((await off.json()).offerings || []);
      const tplData = await tpl.json();
      setTemplates(tplData.templates || []);
      if (tplData.currentAcademicYear) setCurrentYear(tplData.currentAcademicYear);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [root, token]);

  // Every cohort that exists. Create: cohorts that have a published offering.
  // Update: cohorts that already have a template.
  // Past academic years are left out entirely.
  const combos = useMemo(() => {
    const open = (year) => yearStart(year) >= yearStart(currentYear);
    if (update) {
      return templates.filter((t) => open(t.academicYear)).map((t) => ({
        academicYear: t.academicYear,
        term: t.term,
        major: t.major,
        semester: String(t.semester),
        studyGroup: t.studyGroup
      }));
    }
    return offerings.filter((o) => open(o.academicYear)).flatMap((o) =>
      (o.eligibleGroups || []).map((g) => ({
        academicYear: yearKey(o.academicYear),
        term: o.term,
        major: g.major,
        semester: String(g.semester)
      }))
    );
  }, [update, offerings, templates, currentYear]);

  const matches = (combo, picked) => Object.entries(picked).every(([key, value]) => combo[key] === value);

  function optionsFor(field) {
    const others = Object.fromEntries(fields.filter((k) => k !== field && sel[k]).map((k) => [k, sel[k]]));
    const values = [...new Set(combos.filter((c) => matches(c, others)).map((c) => c[field]))];
    return values.sort((a, b) => (field === 'semester' ? Number(a) - Number(b) : String(a).localeCompare(String(b))));
  }

  // Keep every other choice that is still possible together with the new one.
  function reconcile(picked, changed) {
    const next = {};
    if (picked[changed]) next[changed] = picked[changed];
    for (const key of fields) {
      if (key === changed || !picked[key]) continue;
      const attempt = {...next, [key]: picked[key]};
      if (combos.some((c) => matches(c, attempt))) next[key] = picked[key];
    }
    return next;
  }

  function changeField(field, value) {
    const next = reconcile({...sel, [field]: value}, field);
    setSel(next);
    setResult(null);
    if (update) {
      const done = fields.every((k) => next[k]);
      const found = done && templates.find((t) =>
        t.academicYear === next.academicYear && t.term === next.term && t.major === next.major &&
        String(t.semester) === next.semester && t.studyGroup === next.studyGroup);
      // A template stores one session per weekly meeting; the form shows one row per group.
      const seen = new Set();
      setRows(found ? (found.sessions || [])
        .filter((s) => {
          const key = `${s.courseCode}|${s.activityType}|${s.groupNumber}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((s) => ({
          courseCode: s.courseCode,
          activityType: s.activityType,
          groupNumber: String(s.groupNumber)
        })) : []);
    }
  }

  const ready = COHORT.every((k) => sel[k]);

  // Published offerings that this cohort may use.
  const available = useMemo(() => {
    if (!ready) return [];
    return offerings
      .filter((o) =>
        yearKey(o.academicYear) === sel.academicYear &&
        o.term === sel.term &&
        (o.eligibleGroups || []).some((g) => g.major === sel.major && String(g.semester) === sel.semester))
      .sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode)));
  }, [offerings, ready, sel]);

  // Create mode: drop session rows that no longer exist after the cohort changes.
  useEffect(() => {
    if (update) return;
    setRows((old) => old.filter((row) => {
      const offering = available.find((o) => sameCode(o.courseCode, row.courseCode));
      return offering && offering.slots.some((s) => s.type === row.activityType && String(s.groupNumber) === row.groupNumber);
    }));
  }, [available, update]);

  const setRow = (index, patch) => {
    setResult(null);
    setRows((old) => old.map((row, i) => (i === index ? {...row, ...patch} : row)));
  };
  const offeringOf = (row) => available.find((o) => sameCode(o.courseCode, row.courseCode));
  // Every weekly meeting of the chosen group (a group can meet more than once a week).
  const slotsOf = (row) => (offeringOf(row)?.slots || []).filter((s) => s.type === row.activityType && String(s.groupNumber) === row.groupNumber);
  const typesOf = (row) => {
    const types = new Set((offeringOf(row)?.slots || []).map((s) => s.type));
    return ['lecture', 'tutorial', 'lab'].filter((t) => types.has(t));
  };
  // Slots of the row's course and type that belong to the chosen study group:
  //  - the lecture group is the study group itself (study group 2 -> lecture group 2);
  //  - tutorials / labs are the ones whose parent lecture group is the study group.
  //    Slots with no parent group (courses without lectures) cannot be filtered, so they stay available.
  const eligibleSlots = (row) => (offeringOf(row)?.slots || []).filter((s) => {
    if (s.type !== row.activityType) return false;
    const sg = String(studyGroup || '').trim();
    if (!sg) return false;
    return s.type === 'lecture'
      ? String(s.groupNumber) === sg
      : s.parentGroup == null || String(s.parentGroup) === sg;
  });
  const groupsOf = (row, index) => {
    const taken = new Set(rows
      .filter((other, i) => i !== index && sameCode(other.courseCode, row.courseCode) && other.activityType === row.activityType)
      .map((other) => other.groupNumber));
    // One entry per group, even when the group meets several times a week.
    const groups = eligibleSlots(row)
      .filter((s) => !taken.has(String(s.groupNumber)))
      .map((s) => String(s.groupNumber));
    return [...new Set(groups)].sort((a, b) => Number(a) - Number(b));
  };

  const studyGroup = update ? sel.studyGroup : studyGroupText.trim();
  // Create mode: when the study group is typed or changed, keep each row's group in line with it
  // (lecture group = study group; a tutorial / lab group that no longer belongs to it is cleared).
  useEffect(() => {
    if (update) return;
    setRows((old) => old.map((row) => {
      if (!row.courseCode || !row.activityType) return row;
      const numbers = [...new Set(eligibleSlots(row).map((s) => String(s.groupNumber)))];
      if (numbers.includes(row.groupNumber)) return row;
      return {...row, groupNumber: row.activityType === 'lecture' && numbers.length === 1 ? numbers[0] : ''};
    }));
  }, [studyGroup, available, update]);

  const GROUP_MSG = 'Study group must be a whole number from 1 up (1, 2, 3, …).';
  const groupInvalid = !update && studyGroup !== '' && !/^[1-9]\d*$/.test(studyGroup);
  const duplicateTemplate = !update && ready && studyGroup
    ? templates.find(t => yearKey(t.academicYear) === sel.academicYear && t.term === sel.term && t.major === sel.major
      && String(t.semester) === sel.semester && String(t.studyGroup) === studyGroup)
    : null;
  const duplicate = Boolean(duplicateTemplate);
  const previewSessions = useMemo(() => {
    if (duplicateTemplate) return [];
    return rows.flatMap(row => {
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
  }, [rows, available, studyGroup, duplicateTemplate]);
  useEffect(() => { onSchedulePreviewChange?.(previewSessions); }, [onSchedulePreviewChange, previewSessions]);

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    setAttempted(true);
    setResult(null);
    setSuccess('');
    setDismissedError('');
    const fail = (message) => setResult({ok: false, status: 0, data: message});
    if (!ready || !studyGroup) return; // every missing field says so itself
    if (groupInvalid) return fail(GROUP_MSG);
    if (duplicate) return;
    const complete = rows.filter((r) => r.courseCode && r.activityType && r.groupNumber !== '');
    if (complete.length !== rows.length) return fail('Finish or remove the incomplete session rows.');
    if (update && !complete.length) return fail('An update needs at least one session.');

    const sessions = complete.map((r) => ({courseCode: r.courseCode, activityType: r.activityType, groupNumber: String(r.groupNumber)}));
    const cohort = {academicYear: sel.academicYear, term: sel.term, major: sel.major, semester: Number(sel.semester), studyGroup};
    const target = {cohort, sessions};
    if (!update) {
      setConfirmation(target);
      return;
    }
    save(target);
  }

  async function save(target) {
    if (!update && duplicate) {
      setConfirmation(null);
      return;
    }
    setBusy(true);
    onBusyChange?.(true);
    try {
      const headers = {'Content-Type': 'application/json'};
      if (token) headers.Authorization = `Bearer ${token}`;
      const {cohort, sessions} = target;
      const url = update
        ? `${root}/api/schedule-templates/${[cohort.academicYear, cohort.term, cohort.major, cohort.semester, cohort.studyGroup].map(encodeURIComponent).join('/')}`
        : `${root}/api/schedule-templates`;
      const response = await fetch(url, {
        method: update ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(update ? {sessions} : {...cohort, sessions})
      });
      const type = response.headers.get('content-type') || '';
      const data = type.includes('application/json') ? await response.json() : await response.text();
      if (!response.ok) { setResult({ok: false, status: response.status, data}); return; }
      const message = update ? 'Schedule template updated successfully.' : 'Schedule template created successfully.';
      setResult(null);
      if (!update && onCreated) { onCreated({template: data?.template, message}); return; }
      setSuccess(message);
      await load();
      if (!update) { setStudyGroupText(''); setRows([]); setAttempted(false); }
    } catch (error) {
      setSuccess('');
      setResult({ok: false, status: 0, data: error.message});
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  const required = <i className="required-mark">Required</i>;
  const errorMessage = result?.ok === false
    ? (typeof result.data === 'string' ? result.data : result.data?.message || result.data?.error || 'Could not save this schedule template.')
    : loadError;
  const missingRequired = (field) => !update && attempted && !(field === 'studyGroup' ? studyGroup : sel[field]);
  const confirmationMessage = (target) => {
    const {cohort, sessions} = target;
    return `Are you sure you want to create a schedule template for ${cohort.term} ${cohort.academicYear}, ${cohort.major}, semester ${cohort.semester}, study group ${cohort.studyGroup}${sessions.length ? ` with ${sessions.length} session${sessions.length === 1 ? '' : 's'}` : ' without sessions'}?`;
  };
  const select = (field) => (
    <label className="form-field" key={field}>
      <span>{LABELS[field]}{required}</span>
      <select required value={sel[field] || ''} onChange={(e) => changeField(field, e.target.value)} disabled={loading || busy} aria-invalid={missingRequired(field) || undefined} aria-describedby={missingRequired(field) ? `${id}-${field}-required` : undefined}>
        <option value="">Choose an option</option>
        {optionsFor(field).map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {missingRequired(field) && <small id={`${id}-${field}-required`} className="schedule-template-field-error">This field is required</small>}
    </label>
  );

  const removalDialog = removal !== null && <AccountStatusConfirmation className="schedule-template-confirmation" message={`Are you sure you want to remove session ${removal + 1}?`} dismissLabel="Close session removal confirmation" onCancel={() => setRemoval(null)} onConfirm={() => { const index = removal; setRemoval(null); setRows(old => old.filter((_, rowIndex) => rowIndex !== index)); setResult(null); if (!inlineConfirm) setSuccess(`Session ${index + 1} removed successfully.`); }}/>;
  const confirmDialog = confirmation && (inlineConfirm
    ? <div className="st-inline-confirm" role="group" aria-label="Confirm schedule template creation">
      <p>{confirmationMessage(confirmation)}</p>
      <button type="button" className="secondary-button" onClick={() => setConfirmation(null)}>Cancel</button>
      <button type="button" className="primary-button" onClick={() => { const target = confirmation; setConfirmation(null); save(target); }}>Confirm creation</button>
    </div>
    : <AccountStatusConfirmation className="schedule-template-confirmation" message={confirmationMessage(confirmation)} dismissLabel="Close schedule template confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>);
  const sessionHint = (row, i) => !studyGroup
    ? 'Choose the study group first.'
    : row.activityType && !groupsOf(row, i).length && !row.groupNumber
      ? `No ${row.activityType} group under study group ${studyGroup} in this course.`
      : 'Day, time and room appear once a group is chosen.';

  // The create page keeps the cohort, sessions, and action buttons together in the form column.
  if (editor) return <>
    {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
    {errorMessage && errorMessage !== dismissedError && <ErrorToast message={errorMessage} onDismiss={() => setDismissedError(errorMessage)} dismissLabel="Dismiss schedule template error"/>}
    <form className="st-form" noValidate onSubmit={submit}>
      <fieldset disabled={busy || Boolean(confirmation) || removal !== null}><legend className="header-sr-only">Schedule template details</legend>
        <FormSection title="Template details" icon="users" note="Term, major, semester and study group" className="st-section is-violet">
          {!loading && !loadError && !combos.length && <p className="st-empty">There are no published course offerings yet. Publish offerings first, then create a template.</p>}
          <div className="st-fields">
            {COHORT.map(field => <label className="catalogue-field" key={field}>
              <span>{LABELS[field]} {required}</span>
              <select data-native-select required value={sel[field] || ''} onChange={(e) => changeField(field, e.target.value)} disabled={loading || busy} aria-invalid={missingRequired(field) || undefined} aria-describedby={missingRequired(field) ? `${id}-${field}-required` : undefined}>
                <option value="">{loading ? 'Loading…' : 'Choose an option'}</option>
                {optionsFor(field).map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
              {missingRequired(field) && <small id={`${id}-${field}-required`} className="schedule-template-field-error">This field is required</small>}
            </label>)}
            <label className="catalogue-field"><span>Study group {required}</span>
              <input required disabled={busy || loading} value={studyGroupText} onChange={(e) => { setStudyGroupText(e.target.value); setResult(null); }} placeholder="e.g. 1" aria-invalid={missingRequired('studyGroup') || groupInvalid || undefined} aria-describedby={missingRequired('studyGroup') ? `${id}-studyGroup-required` : groupInvalid ? `${id}-studyGroup-format` : undefined}/>
              {missingRequired('studyGroup') && <small id={`${id}-studyGroup-required`} className="schedule-template-field-error">This field is required</small>}
              {!missingRequired('studyGroup') && groupInvalid && <small id={`${id}-studyGroup-format`} className="schedule-template-field-error">{GROUP_MSG}</small>}
            </label>
          </div>
          {duplicateTemplate && <div className="st-duplicate" role="status">
            <p>A schedule template already exists for this cohort. Add or change its sessions from the update form.</p>
            {onOpenExistingTemplate && <button type="button" className="st-duplicate-link" onClick={() => onOpenExistingTemplate(duplicateTemplate)}>Open the existing template's update form</button>}
          </div>}
        </FormSection>
        <FormSection title="Sessions" icon="calendar" note="Optional · from published offerings" className="st-section is-blue">
          {!ready ? <p className="st-empty">Choose the academic year, term, major and semester to add sessions.</p>
            : !available.length ? <p className="st-empty">No published course offering is open to this major and semester in this term.</p>
            : !rows.length ? <p className="st-empty">No sessions yet. A template can be created without sessions and completed later.</p>
            : <div className="st-sessions">{rows.map((row, i) => {
              const offering = offeringOf(row);
              return <TemplateSession key={i} index={i} type={row.activityType} disabled={busy || duplicate} onRemove={() => { setSuccess(''); setRemoval(i); }} slots={slotsOf(row)} hint={sessionHint(row, i)}>
                <label className="catalogue-field"><span>Course</span>
                  <select data-native-select value={offering?.courseCode ?? row.courseCode} disabled={busy || duplicate} onChange={(e) => setRow(i, {courseCode: e.target.value, activityType: '', groupNumber: ''})}>
                    <option value="">Choose a course</option>
                    {available.map((o) => <option key={o.id} value={o.courseCode}>{o.courseCode} — {o.courseName}</option>)}
                    {row.courseCode && !offering && <option value={row.courseCode}>{row.courseCode} (no longer offered)</option>}
                  </select></label>
                <label className="catalogue-field"><span>Activity type</span>
                  <select data-native-select value={row.activityType} disabled={busy || duplicate || !offering} onChange={(e) => {
                    const type = e.target.value;
                    const options = type ? groupsOf({...row, activityType: type}, i) : [];
                    setRow(i, {activityType: type, groupNumber: type === 'lecture' && options.length === 1 ? options[0] : ''});
                  }}>
                    <option value="">Choose a type</option>
                    {typesOf(row).map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
                    {row.activityType && !typesOf(row).includes(row.activityType) && <option value={row.activityType}>{typeName(row.activityType)}</option>}
                  </select></label>
                <label className="catalogue-field"><span>Group</span>
                  <select data-native-select value={row.groupNumber} disabled={busy || duplicate || !row.activityType || !studyGroup} onChange={(e) => setRow(i, {groupNumber: e.target.value})}>
                    <option value="">Choose a group</option>
                    {groupsOf(row, i).map((g) => <option key={g} value={g}>Group {g}</option>)}
                    {row.groupNumber && !groupsOf(row, i).includes(row.groupNumber) && <option value={row.groupNumber}>Group {row.groupNumber}</option>}
                  </select></label>
              </TemplateSession>;
            })}</div>}
          <button type="button" className="secondary-button st-add" disabled={busy || duplicate || !ready || !available.length} onClick={() => setRows((old) => [...old, {...blankRow}])}><Icon name="plus" size={17}/>Add session</button>
        </FormSection>
      </fieldset>
      <div className="catalogue-form-actions pe-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={busy || loading || duplicate || Boolean(confirmation) || removal !== null}>{busy ? 'Please wait…' : 'Create template'}</button>
      </div>
    </form>
    {removalDialog}
    {confirmDialog}
  </>;

  return (
    <article className="action-card schedule-template-form">
      {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss schedule template notification"/>}
      {update && <div className="action-card-head schedule-template-update-head">
        <div className="action-symbol">＋</div>
        <div><h2>{title}</h2></div>
      </div>}

      {errorMessage && errorMessage !== dismissedError && <ErrorToast message={errorMessage} onDismiss={() => setDismissedError(errorMessage)} dismissLabel="Dismiss schedule template error"/>}
      {!loading && !loadError && !combos.length && (
        <p className="muted">
          {update
            ? 'There are no schedule templates to update yet. Create one first.'
            : 'There are no published course offerings yet. Publish offerings first, then create a template.'}
        </p>
      )}

      <form noValidate onSubmit={submit}>
        <div className="field-grid">
          {COHORT.map(select)}
          {update
            ? select('studyGroup')
            : <label className="form-field"><span>Study group{required}</span>
                <input required disabled={busy || loading} value={studyGroupText} onChange={(e) => { setStudyGroupText(e.target.value); setResult(null); }} placeholder="e.g. 1" aria-invalid={missingRequired('studyGroup') || groupInvalid || undefined} aria-describedby={missingRequired('studyGroup') ? `${id}-studyGroup-required` : groupInvalid ? `${id}-studyGroup-format` : undefined}/>
                {missingRequired('studyGroup') && <small id={`${id}-studyGroup-required`} className="schedule-template-field-error">This field is required</small>}
                {!missingRequired('studyGroup') && groupInvalid && <small id={`${id}-studyGroup-format`} className="schedule-template-field-error">{GROUP_MSG}</small>}</label>}
        </div>


        <div className="form-field span-2 schedule-template-sessions">
          <span>Sessions{update ? required : <i className="required-mark">Optional</i>}</span>

          {ready && !available.length && <p className="muted">No published course offering is open to this major and semester in this term.</p>}
          {ready && available.length > 0 && rows.map((row, i) => {
            const slots = slotsOf(row);
            const offering = offeringOf(row);
            return (
              <div key={i} className="action-card schedule-template-session">
                <div className="schedule-template-session-heading">
                  <b>Session {i + 1}</b>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => { setSuccess(''); setRemoval(i); }}>Remove</button>
                </div>
                <div className="field-grid">
                  <label className="form-field"><span>Course</span>
                    <select value={offering?.courseCode ?? row.courseCode} disabled={busy} onChange={(e) => setRow(i, {courseCode: e.target.value, activityType: '', groupNumber: ''})}>
                      <option value="">Choose a course</option>
                      {available.map((o) => <option key={o.id} value={o.courseCode}>{o.courseCode} — {o.courseName}</option>)}
                      {row.courseCode && !offering && <option value={row.courseCode}>{row.courseCode} (no longer offered)</option>}
                    </select></label>
                  <label className="form-field"><span>Activity type</span>
                    <select value={row.activityType} disabled={busy || !offering} onChange={(e) => {
                      const type = e.target.value;
                      const options = type ? groupsOf({...row, activityType: type}, i) : [];
                      // A lecture group is the study group, so it is chosen automatically.
                      setRow(i, {activityType: type, groupNumber: type === 'lecture' && options.length === 1 ? options[0] : ''});
                    }}>
                      <option value="">Choose a type</option>
                      {typesOf(row).map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
                      {row.activityType && !typesOf(row).includes(row.activityType) && <option value={row.activityType}>{typeName(row.activityType)}</option>}
                    </select></label>
                  <label className="form-field"><span>Group</span>
                    <select value={row.groupNumber} disabled={busy || !row.activityType || !studyGroup} onChange={(e) => setRow(i, {groupNumber: e.target.value})}>
                      <option value="">Choose a group</option>
                      {groupsOf(row, i).map((g) => <option key={g} value={g}>Group {g}</option>)}
                      {row.groupNumber && !groupsOf(row, i).includes(row.groupNumber) && <option value={row.groupNumber}>Group {row.groupNumber}</option>}
                    </select></label>
                  <div className="form-field"><span>From the course offering</span>
                    <small className="muted">
                      {slots.length
                        ? slots.map((s, k) => (
                          <span key={k} style={{display: 'block'}}>{s.day} · {s.startTime}–{s.endTime} · Room {s.room}</span>
                        ))
                        : !studyGroup
                          ? 'Choose the study group first.'
                          : row.activityType && !groupsOf(row, i).length && !row.groupNumber
                            ? `No ${row.activityType} group under study group ${studyGroup} in this course.`
                            : 'Day, time and room appear once a group is chosen.'}
                    </small></div>
                </div>
              </div>
            );
          })}
          <button type="button" className="secondary-button schedule-template-add-session" disabled={busy || !ready || !available.length}
            onClick={() => setRows((old) => [...old, {...blankRow}])}>+ Add session</button>
        </div>

        <div className="schedule-template-form-actions"><button type="submit" className="action-submit" disabled={busy || loading}>{busy ? 'Please wait…' : update ? 'Save changes' : 'Create'}</button></div>
      </form>
      {removal !== null && <AccountStatusConfirmation className="schedule-template-confirmation" message={`Are you sure you want to remove session ${removal + 1}?`} dismissLabel="Close session removal confirmation" onCancel={() => setRemoval(null)} onConfirm={() => { const index = removal; setRemoval(null); setRows(old => old.filter((_, rowIndex) => rowIndex !== index)); setResult(null); setSuccess(`Session ${index + 1} removed successfully.`); }}/>}
      {confirmation && <AccountStatusConfirmation className="schedule-template-confirmation" message={confirmationMessage(confirmation)} dismissLabel="Close schedule template confirmation" onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>}
    </article>
  );
}

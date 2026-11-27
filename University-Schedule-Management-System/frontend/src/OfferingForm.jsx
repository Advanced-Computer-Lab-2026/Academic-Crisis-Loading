import { useCallback, useId, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import OfferingErrorToast from './OfferingErrorToast.jsx';
import { detailsPatch, toForm } from './UpdateOfferingPage.jsx';
import OfferingMeetingFields from './OfferingMeetingFields.jsx';
import { FormSection } from './EditorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';
import { OFFERING_HOURS, OFFERING_TERMS, emptyMeeting, instructorId, meetingBody, offeringCode, offeringLabel, termOrder } from './offeringUi.js';

export default function OfferingForm({ offering, duplicate, courses, terms, instructors, instructorError, busy, error, onChange, onCancel, onRequestSave, inline = false, saveConfirmation, onCancelSave, onConfirmSave }) {
  const source = offering || duplicate;
  const [form, setForm] = useState(() => ({ courseCode: source ? offeringCode(source) : '', academicYear: offering?.academicYear || '', term: offering?.term || '', ...toForm(source || {}), groups: source ? toForm(source).groups : [{ major: 'CSEN', semester: '1' }] }));
  const [meetings, setMeetings] = useState(() => source?.slots?.length ? source.slots.map(slot => ({
    ...slot,
    parentGroup: slot.parentGroup ?? '',
    _key: crypto.randomUUID(),
    ...(duplicate ? { id: undefined } : {})
  })) : [emptyMeeting()]);
  const [targetId, setTargetId] = useState('');
  const [validation, setValidation] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [removal, setRemoval] = useState(null);
  const [removalSuccess, setRemovalSuccess] = useState('');
  const dismissRemovalSuccess = useCallback(() => setRemovalSuccess(''), []);
  const ref = useRef(null);
  const id = useId();
  const allInstructors = [...instructors, ...(source?.instructors || []).filter(item => typeof item === 'object' && !instructors.some(candidate => instructorId(candidate) === instructorId(item)))];
  const laterTerms = duplicate ? terms.filter(term => termOrder(term.academicYear, term.season) > termOrder(duplicate.academicYear, duplicate.term)) : [];
  const set = patch => { setForm(current => ({ ...current, ...patch })); setValidation(''); onChange?.(); };
  const isEmpty = value => String(value ?? '').trim() === '';
  const requiredMessage = missing => attempted && missing && <small className="offering-required-error">This field is required</small>;
  const requestRemoval = (item, remove) => { setRemovalSuccess(''); setRemoval({ item, message: `Are you sure you want to remove ${item}?`, remove }); };
  function confirmRemoval() {
    if (!removal) return;
    const target = removal;
    setRemoval(null);
    target.remove();
    setValidation('');
    onChange?.();
    setRemovalSuccess(`${target.item.charAt(0).toUpperCase()}${target.item.slice(1)} removed successfully.`);
  }
  function changeMeeting(key, patch) {
    setMeetings(current => {
      const sourceMeeting = current.find(meeting => meeting._key === key);
      const sharedKeys = ['maxCapacity', 'parentGroup'].filter(name => patch[name] !== undefined);
      const syncGroup = sourceMeeting && !('type' in patch) && !('groupNumber' in patch);
      return current.map(meeting => {
        const sameGroup = syncGroup && meeting.type === sourceMeeting.type && Number(meeting.groupNumber) === Number(sourceMeeting.groupNumber);
        if (meeting._key === key) return { ...meeting, ...patch };
        return sameGroup && sharedKeys.length
          ? { ...meeting, ...Object.fromEntries(sharedKeys.map(name => [name, patch[name]])) }
          : meeting;
      });
    });
    setValidation('');
    onChange?.();
  }
  function meetingPayload(list) {
    return list.map(meeting => ({ ...meetingBody(meeting), ...(offering && meeting.id ? { id: meeting.id } : {}) }));
  }
  const hasMeetingChanges = Boolean(offering && JSON.stringify(meetingPayload(meetings)) !== JSON.stringify(meetingPayload(offering.slots || [])));
  function submit(event) {
    event.preventDefault(); if (busy || (inline && (removal || saveConfirmation))) return;
    setAttempted(true);
    const invalid = ref.current.querySelector('input:invalid,select:invalid,textarea:invalid');
    if (invalid) {
      const missingRequired = [...ref.current.querySelectorAll('input:required,select:required,textarea:required')]
        .some(field => isEmpty(field.value));
      setValidation(missingRequired ? '' : 'Complete the required fields and check the highlighted values.'); // a missing field says so itself
      invalid.focus();
      return;
    }
    const year = /^(\d{4})\s*[-/]\s*(\d{4})$/.exec(form.academicYear.trim());
    if (!year || Number(year[2]) !== Number(year[1]) + 1) { setValidation('Use consecutive academic years, such as 2026-2027.'); return; }
    if (!offering && !form.groups.length) { setValidation('Add at least one eligible major / semester group.'); return; }
    if (meetings.some(meeting => meeting.startTime >= meeting.endTime)) { setValidation('Each session must end after its start time.'); return; }
    let payload;
    if (offering) {
      payload = detailsPatch(offering, form);
      if (hasMeetingChanges) payload.slots = meetingPayload(meetings);
    }
    else {
      payload = { courseCode: form.courseCode.trim(), academicYear: form.academicYear.trim(), term: form.term, eligibleGroups: form.groups.map(group => ({ major: group.major, semester: Number(group.semester) })), instructors: form.instructors, slots: meetings.map(meetingBody) };
      for (const [key] of OFFERING_HOURS) if (form[key] !== '') payload[key] = Number(form[key]);
    }
    if (!Object.keys(payload).length) { setValidation('There are no changes to save.'); return; }
    onRequestSave(payload);
  }
  return <form ref={ref} className={`catalogue-form offering-form${attempted ? ' offering-attempted' : ''}`} noValidate onSubmit={submit}>

    <fieldset className="catalogue-form-fields" disabled={busy || (inline && (Boolean(removal) || Boolean(saveConfirmation)))}><legend className="header-sr-only">Offering details</legend>
      {duplicate && <label className="catalogue-field offering-target-term"><span>Target academic term</span><select name="targetTermId" data-native-select required value={targetId} aria-invalid={attempted && isEmpty(targetId) ? 'true' : undefined} onChange={event => { const target = terms.find(term => String(term.id) === event.target.value); setTargetId(event.target.value); set({ academicYear: target?.academicYear || '', term: target?.season || '' }); }}><option value="">Choose a later academic term</option>{laterTerms.map(term => <option key={term.id} value={term.id}>{term.season} {term.academicYear}</option>)}</select>{requiredMessage(isEmpty(targetId))}{!laterTerms.length && <small>No later academic terms are available. Create a term in Academic Terms first.</small>}</label>}
      <FormSection title="Course and term" icon="book"><div className="ed-grid">
        <label className="catalogue-field"><span>Catalogue course{source && <small>Read-only</small>}</span><input name="courseCode" required list={`${id}-courses`} readOnly={Boolean(source)} value={form.courseCode} placeholder="Course code, e.g. CSEN 102" aria-invalid={attempted && isEmpty(form.courseCode) ? 'true' : undefined} onChange={event => set({ courseCode: event.target.value })}/>{requiredMessage(isEmpty(form.courseCode))}<datalist id={`${id}-courses`}>{courses.map(course => <option key={course.code} value={course.code}>{course.name}</option>)}</datalist></label>
        <label className="catalogue-field"><span>Academic year{source && <small>Read-only</small>}</span><input name="academicYear" type="text" required readOnly={Boolean(source)} placeholder="e.g. 2026-2027" value={form.academicYear} aria-invalid={attempted && isEmpty(form.academicYear) ? 'true' : undefined} onChange={event => set({ academicYear: event.target.value })}/>{requiredMessage(isEmpty(form.academicYear))}</label>
        <label className="catalogue-field"><span>Term{source && <small>Read-only</small>}</span>{source ? <><input name="term" readOnly required value={form.term} aria-invalid={attempted && isEmpty(form.term) ? 'true' : undefined}/>{requiredMessage(isEmpty(form.term))}</> : <><select name="term" data-native-select required value={form.term} aria-invalid={attempted && isEmpty(form.term) ? 'true' : undefined} onChange={event => set({ term: event.target.value })}><option value="">Choose a term</option>{OFFERING_TERMS.map(term => <option key={term}>{term}</option>)}</select>{requiredMessage(isEmpty(form.term))}</>}</label>
        <div className="offering-system-field"><span>Publication status</span><strong>{offering?.status === 'published' ? 'Published' : 'Draft'}</strong></div>
      </div></FormSection>
      <FormSection title="Weekly teaching hours" icon="clock"><div className="ed-hours">{OFFERING_HOURS.map(([key, label]) => <label className="catalogue-field" key={key}><span>{label}<small>{offering ? '' : 'Optional'}</small></span><input name={key} type="number" min="0" step="1" placeholder="From curriculum" value={form[key]} onChange={event => set({ [key]: event.target.value })}/></label>)}</div></FormSection>
      <FormSection title="Eligible major / semester groups" icon="layers"><div className="offering-eligible-editor">{form.groups.map((group, index) => <div className="offering-eligible-row" key={index}><label className="catalogue-field"><span>Major</span><select name={`major-${index}`} data-native-select value={group.major} onChange={event => set({ groups: form.groups.map((item, i) => i === index ? { ...item, major: event.target.value } : item) })}>{['CSEN', 'DMET'].map(major => <option key={major}>{major}</option>)}</select></label><label className="catalogue-field"><span>Semester</span><select name={`semester-${index}`} data-native-select value={group.semester} onChange={event => set({ groups: form.groups.map((item, i) => i === index ? { ...item, semester: event.target.value } : item) })}>{Array.from({ length: 10 }, (_, i) => i + 1).map(semester => <option key={semester}>{semester}</option>)}</select></label><button type="button" className="offering-row-remove" aria-label={`Remove eligible group ${index + 1}`} disabled={form.groups.length === 1} onClick={() => requestRemoval(`eligible group ${index + 1}`, () => set({ groups: form.groups.filter((_, i) => i !== index) }))}>Remove</button></div>)}</div><button type="button" className="offering-secondary-action" onClick={() => set({ groups: [...form.groups, { major: 'CSEN', semester: '1' }] })}><Icon name="plus" size={16}/>Add eligible group</button></FormSection>
      <FormSection title="Assigned instructors" icon="users">{instructorError ? <label className="catalogue-field"><span>Instructor names or IDs <small>Optional</small></span><input name="instructorNames" value={form.instructorText ?? form.instructors.join(', ')} placeholder="Separate instructor names with commas" onChange={event => set({ instructorText: event.target.value, instructors: event.target.value.split(',').map(value => value.trim()).filter(Boolean) })}/><small className="offering-field-help">The instructor list is unavailable. Existing selections are retained.</small></label> : <label className="catalogue-field"><span>Add an instructor <small>Optional</small></span><select name="instructor" data-native-select value="" onChange={event => { if (event.target.value) set({ instructors: [...form.instructors, event.target.value] }); }}><option value="">Choose an instructor</option>{allInstructors.filter(instructor => !form.instructors.includes(instructorId(instructor))).map(instructor => <option key={instructorId(instructor)} value={instructorId(instructor)}>{instructor.name}</option>)}</select></label>}
        <div className="ed-chips">{form.instructors.map(instructor => <span key={instructor}>{allInstructors.find(item => instructorId(item) === instructor)?.name || instructor}<button type="button" aria-label={`Remove instructor ${allInstructors.find(item => instructorId(item) === instructor)?.name || instructor}`} onClick={() => requestRemoval(`instructor ${allInstructors.find(item => instructorId(item) === instructor)?.name || instructor}`, () => set({ instructors: form.instructors.filter(item => item !== instructor), instructorText: form.instructors.filter(item => item !== instructor).join(', ') }))}><Icon name="close" size={13}/></button></span>)}</div>
      </FormSection>
      <FormSection title="Sessions" icon="calendar"><div className="offering-draft-meetings">{meetings.map((meeting, index) => <div className={`offering-draft-meeting is-${meeting.type}`} key={meeting._key}><header><h4>Session {index + 1}</h4><button type="button" className="offering-row-remove" disabled={meetings.length === 1 || Number(meeting.assignedCount) > 0} title={Number(meeting.assignedCount) > 0 ? 'Students are assigned to this session' : undefined} onClick={() => requestRemoval(`session ${index + 1}`, () => setMeetings(current => current.filter(item => item._key !== meeting._key)))}>Remove</button></header><OfferingMeetingFields meeting={meeting} existing={Boolean(meeting.id)} allowIdentityEdit={!Number(meeting.assignedCount)} attempted={attempted} prefix={`meeting-${index}-`} onChange={patch => changeMeeting(meeting._key, patch)}/></div>)}</div><button type="button" className="offering-secondary-action" onClick={() => setMeetings(current => [...current, emptyMeeting()])}><Icon name="plus" size={16}/>Add session</button></FormSection>
    </fieldset>
    {(validation || error) && (inline
      ? <div className="ct-offering-inline-error" role="alert"><p>{validation || error}</p><button type="button" className="secondary-button" onClick={() => { setValidation(''); onChange?.(); }}>Dismiss</button></div>
      : <OfferingErrorToast message={validation || error} onDismiss={() => { setValidation(''); onChange?.(); }}/>)}
    {removal && inline && <div className="ct-offering-confirmation" role="group" aria-label="Confirm offering form removal">
      <p>{removal.message}</p>
      <button type="button" className="secondary-button" onClick={() => setRemoval(null)}>Cancel</button>
      <button type="button" className="primary-button" onClick={confirmRemoval}>Remove</button>
    </div>}
    {saveConfirmation && <div className="ct-offering-confirmation" role="group" aria-label="Confirm course offering save">
      <p>{saveConfirmation}</p>
      <button type="button" className="secondary-button" disabled={busy} onClick={onCancelSave}>Cancel</button>
      <button type="button" className="primary-button" disabled={busy} onClick={onConfirmSave}>Confirm</button>
    </div>}
    <div className="catalogue-form-actions"><button type="button" className="secondary-button" disabled={busy || Boolean(removal) || Boolean(saveConfirmation)} onClick={onCancel}>Cancel</button><button type="submit" className="primary-button" disabled={busy || Boolean(removal) || Boolean(saveConfirmation) || Boolean(offering && !Object.keys(detailsPatch(offering, form)).length && !hasMeetingChanges)}>{busy ? 'Saving…' : offering ? 'Save changes' : duplicate ? 'Duplicate' : 'Add'}</button></div>
    {removalSuccess && <LoginSuccessToast key={removalSuccess} topLayer message={removalSuccess} onDismiss={dismissRemovalSuccess} dismissLabel="Dismiss removal notification"/>}
    {removal && !inline && <AccountStatusConfirmation className="offering-confirmation-dialog" message={removal.message} dismissLabel="Close removal confirmation" onCancel={() => setRemoval(null)} onConfirm={confirmRemoval}/>}
  </form>;
}

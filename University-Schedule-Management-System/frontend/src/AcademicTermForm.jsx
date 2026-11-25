import { useId, useRef, useState } from 'react';
import { academicYearBounds, validateTermDates } from './termDates.js';
import { ChoiceCards, FormSection } from './EditorDialog.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon, TermTimeline, seasonTone } from './CourseHubParts.jsx';

export const TERM_DATE_LABELS = [
  ['termStart', 'Term starts'], ['termEnd', 'Term ends'],
  ['teachingStart', 'Teaching starts'], ['teachingEnd', 'Teaching ends'],
  ['advisingDeadline', 'Advising deadline'], ['swapDeadline', 'Swap deadline']
];
const LABELS = Object.fromEntries(TERM_DATE_LABELS);

export function termFormValues(term = {}) {
  return {
    academicYear: term.academicYear || '', season: term.season || '',
    ...Object.fromEntries(TERM_DATE_LABELS.map(([key]) => [key, term[key] ? String(term[key]).slice(0, 10) : '']))
  };
}

export default function AcademicTermForm({ term, busy, onRequestSave, onCancel, onChange }) {
  const [initial] = useState(() => termFormValues(term));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [dateError, setDateError] = useState('');
  const formRef = useRef(null);
  const id = useId();
  const bounds = academicYearBounds(values.academicYear);
  const changed = Object.keys(initial).some(key => values[key] !== initial[key]);

  function change(key, value) {
    setValues(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: '' }));
    setDateError('');
    onChange?.();
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const next = { ...values, academicYear: values.academicYear.trim() };
    const missing = Object.fromEntries(Object.entries(next).filter(([, value]) => !value).map(([key]) => [key, 'This field is required']));
    setErrors(missing);
    if (Object.keys(missing).length) {
      formRef.current?.querySelector(`[name="${Object.keys(missing)[0]}"]`)?.focus();
      return;
    }
    const validation = validateTermDates(next);
    if (validation) { setDateError(validation); return; }
    const payload = term ? Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== initial[key])) : next;
    if (!Object.keys(payload).length) return;
    onRequestSave({ payload, values: next });
  }

  function fieldError(key) {
    return errors[key] ? <span id={`${id}-${key}-error`} className="academic-term-field-error" role="alert">{errors[key]}</span> : null;
  }
  const described = key => errors[key] ? `${id}-${key}-error` : undefined;
  const date = (key, className = '') => <label className={`academic-term-field ${className}`}><span>{LABELS[key]}</span>
    <input name={key} type="date" required min={bounds?.min} max={bounds?.max} value={values[key]} onChange={event => change(key, event.target.value)} aria-invalid={Boolean(errors[key])} aria-describedby={described(key)}/>
    {fieldError(key)}
  </label>;
  const range = (from, to) => <div className="ed-range">{date(from)}<span className="ed-range-arrow" aria-hidden="true"><Icon name="arrow" size={22}/></span>{date(to)}</div>;

  return <form ref={formRef} className="academic-term-form" noValidate onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend className="header-sr-only">Academic term details</legend>
      <FormSection title="Academic term" icon="calendar">
        <div className="ed-grid">
          <label className="academic-term-field is-wide"><span>Academic year</span>
            <input name="academicYear" type="text" required placeholder="e.g. 2026-2027" value={values.academicYear} onChange={event => change('academicYear', event.target.value)} aria-invalid={Boolean(errors.academicYear)} aria-describedby={described('academicYear')}/>
            {fieldError('academicYear')}
          </label>
          <div className="is-wide"><span className="ed-label">Season</span>
            <ChoiceCards name="season" label="Season" value={values.season} invalid={Boolean(errors.season)} describedBy={described('season')} onChange={value => change('season', value)} options={['Winter', 'Spring', 'Summer', 'Fall'].map(season => ({ value: season, label: season, icon: season, tone: seasonTone(season) }))}/>
            {fieldError('season')}
          </div>
        </div>
      </FormSection>
      <FormSection title="Term period" icon="layers">
        {range('termStart', 'termEnd')}
        <div className={`ed-preview ct-term-tone is-${seasonTone(values.season)}`}><TermTimeline term={values}/></div>
      </FormSection>
      <FormSection title="Teaching period" icon="book">{range('teachingStart', 'teachingEnd')}</FormSection>
      <FormSection title="Deadlines" icon="clock"><div className="ed-grid">{date('advisingDeadline', 'ed-deadline is-advisingDeadline')}{date('swapDeadline', 'ed-deadline is-swapDeadline')}</div></FormSection>
    </fieldset>
    <div className="academic-term-form-actions">
      <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="submit" className="primary-button" disabled={busy || Boolean(term && !changed)}>{busy ? 'Saving…' : term ? 'Save changes' : 'Add'}</button>
    </div>
    {dateError && <ErrorDialog message={dateError} onClose={() => setDateError('')}/>}
  </form>;
}

import { useId, useRef, useState } from 'react';
import { academicYearBounds, validateTermDates } from './termDates.js';

export const TERM_DATE_LABELS = [
  ['termStart', 'Term starts'], ['termEnd', 'Term ends'],
  ['teachingStart', 'Teaching starts'], ['teachingEnd', 'Teaching ends'],
  ['advisingDeadline', 'Advising deadline'], ['swapDeadline', 'Swap deadline']
];

export function termFormValues(term = {}) {
  return {
    academicYear: term.academicYear || '', season: term.season || '',
    ...Object.fromEntries(TERM_DATE_LABELS.map(([key]) => [key, term[key] ? String(term[key]).slice(0, 10) : '']))
  };
}

export default function AcademicTermForm({ term, busy, error, onRequestSave, onCancel, onChange }) {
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

  return <form ref={formRef} className="academic-term-form" noValidate onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend className="header-sr-only">Academic term details</legend>
      <div className="academic-term-field-grid">
        <label className="academic-term-field"><span>Academic year</span>
          <input name="academicYear" type="text" required placeholder="e.g. 2026-2027" value={values.academicYear} onChange={event => change('academicYear', event.target.value)} aria-invalid={Boolean(errors.academicYear)} aria-describedby={errors.academicYear ? `${id}-academicYear-error` : undefined}/>
          {fieldError('academicYear')}
        </label>
        <label className="academic-term-field"><span>Season</span>
          <select name="season" data-native-select required value={values.season} onChange={event => change('season', event.target.value)} aria-invalid={Boolean(errors.season)} aria-describedby={errors.season ? `${id}-season-error` : undefined}>
            <option value="">Choose a season</option>{['Winter', 'Spring', 'Summer', 'Fall'].map(season => <option key={season}>{season}</option>)}
          </select>
          {fieldError('season')}
        </label>
        {TERM_DATE_LABELS.map(([key, label]) => <label key={key} className="academic-term-field"><span>{label}</span>
          <input name={key} type="date" required min={bounds?.min} max={bounds?.max} value={values[key]} onChange={event => change(key, event.target.value)} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `${id}-${key}-error` : undefined}/>
          {fieldError(key)}
        </label>)}
      </div>
    </fieldset>
    {(dateError || error) && <div className="notice error-notice academic-term-save-error" role="alert">{dateError || error}</div>}
    <div className="academic-term-form-actions">
      <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="submit" className="primary-button" disabled={busy || Boolean(term && !changed)}>{busy ? 'Saving…' : term ? 'Save changes' : 'Create'}</button>
    </div>
  </form>;
}

import { useId, useRef, useState } from 'react';
import { ChoiceCards, FormSection } from './EditorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';

export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const COURSE_SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
export const courseList = value => Array.isArray(value) ? value.map(item => String(item && typeof item === 'object' ? item.code || item._id || '' : item)).filter(Boolean) : [];
const splitCodes = value => value.split(',').map(code => code.trim()).filter(Boolean);
const numberFields = ['creditHours', 'recommendedSemester', 'lectureHours', 'tutorialHours', 'labHours'];
const hourFields = [['lectureHours', 'Lecture hours'], ['tutorialHours', 'Tutorial hours'], ['labHours', 'Lab hours']];
const title = value => value === 'huma' ? 'HUMA' : value.charAt(0).toUpperCase() + value.slice(1);

function formValues(course = {}) {
  return {
    code: course.code || '', name: course.name || '', courseType: course.courseType || '', faculty: course.faculty || '',
    ...Object.fromEntries(numberFields.map(key => [key, course[key] == null ? '' : String(course[key])])),
    majors: courseList(course.majors), offeringSeasons: courseList(course.offeringSeasons), prerequisites: courseList(course.prerequisites).join(', ')
  };
}

function payloadFrom(values) {
  return {
    code: values.code.trim(), name: values.name.trim(), courseType: values.courseType, faculty: values.faculty,
    ...Object.fromEntries(numberFields.filter(key => values[key] !== '').map(key => [key, Number(values[key])])),
    majors: values.majors, offeringSeasons: values.offeringSeasons, prerequisites: splitCodes(values.prerequisites)
  };
}

export default function CourseCatalogueForm({ course, courses, busy, onChange, onCancel, onRequestSave, extra }) {
  const [initial] = useState(() => formValues(course));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const formRef = useRef(null);
  const id = useId();
  const initialPayload = payloadFrom(initial);
  const currentPayload = payloadFrom(values);
  const changed = [...new Set([...Object.keys(currentPayload), ...Object.keys(initialPayload)])].some(key => key !== 'code' && JSON.stringify(currentPayload[key]) !== JSON.stringify(initialPayload[key]));

  function change(key, value) {
    setValues(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: '' }));
    onChange?.();
  }

  function toggle(key, option, checked) {
    change(key, checked ? [...values[key], option] : values[key].filter(value => value !== option));
  }

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const nextErrors = {};
    const next = payloadFrom(values);
    for (const key of ['code', 'name', 'creditHours', 'courseType', 'faculty', 'recommendedSemester']) {
      if (values[key].trim() === '') nextErrors[key] = 'This field is required';
    }
    if (!next.offeringSeasons.length) nextErrors.offeringSeasons = 'Choose at least one offering season';
    if (next.code && (next.code.length < 3 || next.code.length > 20)) nextErrors.code = 'Use between 3 and 20 characters';
    if (next.name.length > 150) nextErrors.name = 'Use 150 characters or fewer';
    for (const key of numberFields) {
      if (key === 'recommendedSemester') continue;
      if ((values[key] !== '' && (!Number.isFinite(Number(values[key])) || Number(values[key]) < 0)) || (course && initial[key] !== '' && values[key] === '')) nextErrors[key] = 'Enter a number of 0 or more';
    }
    if (values.recommendedSemester !== '' && (!Number.isInteger(next.recommendedSemester) || next.recommendedSemester < 1 || next.recommendedSemester > 10)) nextErrors.recommendedSemester = 'Choose a semester from 1 to 10';
    if (next.prerequisites.includes(next.code)) nextErrors.prerequisites = 'A course cannot be its own prerequisite';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      formRef.current?.querySelector(`[name="${Object.keys(nextErrors)[0]}"]`)?.focus();
      return;
    }
    const payload = course ? Object.fromEntries(Object.entries(next).filter(([key, value]) => key !== 'code' && JSON.stringify(value) !== JSON.stringify(initialPayload[key]))) : next;
    if (!Object.keys(payload).length) return;
    onRequestSave({ payload, course });
  }

  const errorText = key => errors[key] ? <span className="catalogue-field-error" id={`${id}-${key}-error`} role="alert">{errors[key]}</span> : null;
  const described = key => errors[key] ? `${id}-${key}-error` : undefined;
  function input(key, label, options = {}) {
    const { optional, ...attributes } = options;
    return <label className="catalogue-field"><span>{label}{optional && <small>Optional</small>}{attributes.readOnly && <small>Read-only</small>}</span>
      <input name={key} type={attributes.type || 'text'} min={attributes.type === 'number' ? 0 : undefined} step={attributes.type === 'number' ? 'any' : undefined} required={!optional} {...attributes}
        value={values[key]} onChange={event => change(key, event.target.value)} aria-invalid={Boolean(errors[key])} aria-describedby={described(key)}/>
      {errorText(key)}
    </label>;
  }

  return <form ref={formRef} className="catalogue-form" noValidate onSubmit={submit}>
    <fieldset disabled={busy} className="catalogue-form-fields">
      <legend className="header-sr-only">Course catalogue details</legend>
      <FormSection title="Course" icon="book"><div className="ed-grid">
        {input('code', 'Course code', { readOnly: Boolean(course), maxLength: 20, placeholder: 'e.g. CSEN 102' })}
        {input('name', 'Course name', { maxLength: 150, placeholder: 'e.g. Introduction to Computer Science' })}
        {input('creditHours', 'Credit hours', { type: 'number' })}
        <label className="catalogue-field"><span>Faculty</span><select name="faculty" data-native-select required value={values.faculty} onChange={event => change('faculty', event.target.value)} aria-invalid={Boolean(errors.faculty)} aria-describedby={described('faculty')}>
          <option value="">Choose a faculty</option>{[...new Set(['MET', initial.faculty].filter(Boolean))].map(faculty => <option key={faculty}>{faculty}</option>)}
        </select>{errorText('faculty')}</label>
        <div className="is-wide"><span className="ed-label">Course type</span><ChoiceCards name="courseType" label="Course type" value={values.courseType} invalid={Boolean(errors.courseType)} describedBy={described('courseType')} onChange={value => change('courseType', value)} options={[...new Set([...COURSE_TYPES, initial.courseType].filter(Boolean))].map(type => ({ value: type, label: title(type), tone: { elective: 'teal', huma: 'orange' }[type] }))}/>{errorText('courseType')}</div>
        <div className="is-wide"><span className="ed-label">Recommended semester</span><ChoiceCards className="is-numbers" name="recommendedSemester" label="Recommended semester" value={values.recommendedSemester} invalid={Boolean(errors.recommendedSemester)} describedBy={described('recommendedSemester')} onChange={value => change('recommendedSemester', value)} options={Array.from({ length: 10 }, (_, index) => ({ value: String(index + 1), label: index + 1 }))}/>{errorText('recommendedSemester')}</div>
        {extra && <div className="is-wide">{extra}</div>}
      </div></FormSection>
      <FormSection title="Teaching hours" icon="clock">
        <div className="ed-hours">{hourFields.map(([key, label]) => <div key={key}>{input(key, label, { type: 'number', optional: true })}</div>)}</div>
      </FormSection>
      <FormSection title="Curriculum" icon="layers">
        <div className="ed-grid">
          <fieldset className="catalogue-choice-group"><legend>Majors <small>Optional</small></legend><div className="catalogue-choices">{[...new Set(['CSEN', 'DMET', ...initial.majors])].map(major => <label key={major}><input name="majors" type="checkbox" checked={values.majors.includes(major)} onChange={event => toggle('majors', major, event.target.checked)}/><span>{major}</span></label>)}</div></fieldset>
          <fieldset className="catalogue-choice-group"><legend>Offering seasons</legend><div className="catalogue-choices">{[...new Set([...COURSE_SEASONS, ...initial.offeringSeasons])].map(season => <label key={season}><input name="offeringSeasons" type="checkbox" checked={values.offeringSeasons.includes(season)} onChange={event => toggle('offeringSeasons', season, event.target.checked)} aria-invalid={Boolean(errors.offeringSeasons)} aria-describedby={described('offeringSeasons')}/><span>{season}</span></label>)}</div>{errorText('offeringSeasons')}</fieldset>
          <label className="catalogue-field is-wide"><span>Prerequisites <small>Optional</small></span><input name="prerequisites" type="text" list={`${id}-prerequisites`} placeholder="Course codes, separated by commas" value={values.prerequisites} onChange={event => change('prerequisites', event.target.value)} aria-invalid={Boolean(errors.prerequisites)} aria-describedby={described('prerequisites')}/>
            <datalist id={`${id}-prerequisites`}>{courses.filter(item => item.code !== values.code).map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</datalist>{errorText('prerequisites')}
            {splitCodes(values.prerequisites).length > 0 && <span className="ed-chips">{splitCodes(values.prerequisites).map((code, index, codes) => <span key={`${code}-${index}`}>{code}<button type="button" aria-label={`Remove prerequisite ${code}`} onClick={event => { event.preventDefault(); change('prerequisites', codes.filter((_, i) => i !== index).join(', ')); }}><Icon name="close" size={13}/></button></span>)}</span>}
          </label>
        </div>
      </FormSection>
    </fieldset>
    <div className="catalogue-form-actions"><button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Cancel</button><button type="submit" className="primary-button" disabled={busy || Boolean(course && !changed)}>{busy ? 'Saving…' : course ? 'Save changes' : 'Add'}</button></div>
  </form>;
}

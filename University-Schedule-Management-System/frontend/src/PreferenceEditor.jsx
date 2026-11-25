import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import EditorDialog, { FormSection } from './EditorDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import { Icon } from './CourseHubParts.jsx';
import { FieldError } from './Enhanced.jsx';
import { DAYS, createEntry, preferenceSections } from './schedulingPreferences.js';
import './preference-editor.css';

const MAX_PRIORITY = 100;

const empty = value => String(value ?? '').trim() === '';
const rank = value => (Number(value) > 0 ? Number(value) : Infinity);
const nextPriority = entries => Math.min(MAX_PRIORITY, Math.max(0, ...entries.map(entry => Number(entry.priority) || 0)) + 1);

function errorsOf(kind, entry) {
  const errors = {};
  if (empty(entry.priority)) errors.priority = 'This field is required';
  else if (!Number.isInteger(Number(entry.priority)) || entry.priority < 1 || entry.priority > MAX_PRIORITY) errors.priority = `Enter a whole number from 1 to ${MAX_PRIORITY}`;
  if (kind === 'time') {
    if (empty(entry.start)) errors.start = 'This field is required';
    if (empty(entry.end)) errors.end = 'This field is required';
    else if (entry.start && entry.start >= entry.end) errors.end = 'Must be after the start time';
  }
  if (kind === 'group' && empty(entry.group)) errors.group = 'This field is required';
  return errors;
}

// Rows glide to their new place when a priority changes.
function useGlide(ref) {
  const places = useRef(new Map());
  useLayoutEffect(() => {
    const before = places.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    places.current = new Map([...(ref.current?.children || [])].map(row => {
      const place = { x: row.offsetLeft, y: row.offsetTop };
      const old = before.get(row.dataset.key);
      if (old && !reduced && (old.x !== place.x || old.y !== place.y)) row.animate([{ transform: `translate(${old.x - place.x}px, ${old.y - place.y}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .7, .2, 1)' });
      return [row.dataset.key, place];
    }));
  });
}

function Priority({ value, name, disabled, error, attempts, onChange, onHold }) {
  const step = by => onChange(Math.min(MAX_PRIORITY, Math.max(1, (Number(value) || 0) + by)));
  return <div className="pe-priority">
    <span className="pe-label">Priority</span>
    <div className="pe-stepper" role="group" aria-label={`Priority of ${name}`}>
      <button type="button" aria-label={`Decrease the priority number of ${name}`} disabled={disabled || Number(value) <= 1} onClick={() => step(-1)}>−</button>
      <input type="number" inputMode="numeric" min="1" max={MAX_PRIORITY} step="1" aria-label={`Priority of ${name}`} aria-invalid={Boolean(error) || undefined} disabled={disabled} value={value}
        onFocus={() => onHold(true)} onBlur={() => onHold(false)} onChange={event => onChange(event.target.value === '' ? '' : Number(event.target.value))}/>
      <button type="button" aria-label={`Increase the priority number of ${name}`} disabled={disabled || Number(value) >= MAX_PRIORITY} onClick={() => step(1)}>+</button>
    </div>
    {error && <FieldError key={attempts}>{error}</FieldError>}
  </div>;
}

function Section({ section, entries, disabled, attempts, onChange }) {
  const { kind, title } = section;
  const listRef = useRef(null);
  const [held, setHeld] = useState(null); // order kept while a priority is being typed
  useGlide(listRef);
  const byPriority = entries.map((_, index) => index).sort((a, b) => rank(entries[a].priority) - rank(entries[b].priority) || a - b);
  const order = held?.length === entries.length ? held : byPriority;
  const patch = (index, change) => onChange(entries.map((entry, row) => row === index ? { ...entry, ...change } : entry));
  const remove = index => onChange(entries.filter((_, row) => row !== index));
  const toggleDay = day => onChange(entries.some(entry => entry.day === day) ? entries.filter(entry => entry.day !== day) : [...entries, { ...createEntry('day', nextPriority(entries)), day, _key: crypto.randomUUID() }]);
  const add = () => onChange([...entries, { ...createEntry(kind, nextPriority(entries)), _key: crypto.randomUUID() }]);

  return <FormSection title={title} icon={section.icon} className={`pe-section is-${section.tone}`}>
    {kind === 'day' && <div className="pe-days" role="group" aria-label={title}>{DAYS.map(day => {
      const chosen = entries.some(entry => entry.day === day);
      return <button type="button" key={day} aria-pressed={chosen} disabled={disabled} onClick={() => toggleDay(day)}><i aria-hidden="true"><Icon name={chosen ? 'check' : 'plus'} size={14}/></i><span>{day}</span></button>;
    })}</div>}
    {!entries.length && <p className="pe-empty">No preferences added.</p>}
    <div className={`pe-rows is-${kind}`} ref={listRef}>{order.map(index => {
      const entry = entries[index];
      const errors = attempts ? errorsOf(kind, entry) : {};
      const name = kind === 'day' ? entry.day : `${title} ${index + 1}`;
      return <article className="pe-row" key={entry._key} data-key={entry._key}>
        <div className="pe-fields">
          {kind === 'day' && <b className="pe-day">{entry.day}</b>}
          {kind === 'time' && <>
            <div className="pe-wide"><span className="pe-label">Day <small>(optional)</small></span><div className="pe-days is-small" role="group" aria-label={`Day of ${name}`}>{['', ...DAYS].map(day => <button type="button" key={day} aria-pressed={(entry.day || '') === day} disabled={disabled} onClick={() => patch(index, { day })}><span>{day || 'Any day'}</span></button>)}</div></div>
            <div className="pe-range">
              <label><span className="pe-label">From</span><input type="time" aria-invalid={Boolean(errors.start) || undefined} disabled={disabled} value={entry.start || ''} onChange={event => patch(index, { start: event.target.value })}/>{errors.start && <FieldError key={attempts}>{errors.start}</FieldError>}</label>
              <span className="pe-arrow" aria-hidden="true"><Icon name="arrow" size={18}/></span>
              <label><span className="pe-label">To</span><input type="time" aria-invalid={Boolean(errors.end) || undefined} disabled={disabled} value={entry.end || ''} onChange={event => patch(index, { end: event.target.value })}/>{errors.end && <FieldError key={attempts}>{errors.end}</FieldError>}</label>
            </div>
          </>}
          {kind === 'group' && <>
            <label><span className="pe-label">Group</span><input type="text" maxLength={40} placeholder="e.g. 3" aria-invalid={Boolean(errors.group) || undefined} disabled={disabled} value={entry.group || ''} onChange={event => patch(index, { group: event.target.value })}/>{errors.group && <FieldError key={attempts}>{errors.group}</FieldError>}</label>
            <label><span className="pe-label">Course code <small>(optional)</small></span><input type="text" maxLength={20} placeholder="e.g. CSEN 101" disabled={disabled} value={entry.courseCode || ''} onChange={event => patch(index, { courseCode: event.target.value })}/></label>
          </>}
        </div>
        <Priority value={entry.priority} name={name} disabled={disabled} error={errors.priority} attempts={attempts} onChange={priority => patch(index, { priority })} onHold={on => setHeld(on ? order : null)}/>
        <button type="button" className="pe-remove" disabled={disabled} aria-label={`Remove ${kind === 'day' ? `${entry.day} from ${title}` : name}`} title="Remove" onClick={() => remove(index)}><Icon name="trash" size={17}/></button>
      </article>;
    })}</div>
    {kind !== 'day' && <button type="button" className="secondary-button offering-secondary-action pe-add" disabled={disabled} aria-label={`Add to ${title}`} onClick={add}><Icon name="plus" size={16}/>Add</button>}
  </FormSection>;
}

const withKeys = value => ({ ...value, ...Object.fromEntries(preferenceSections.map(({ key }) => [key, (value[key] || []).map((entry, index) => ({ ...entry, priority: entry.priority ?? index + 1, _key: crypto.randomUUID() }))])) });
const withoutKeys = value => ({ ...value, ...Object.fromEntries(preferenceSections.map(({ key }) => [key, value[key].map(({ _key, ...entry }) => entry)])) });

// The window that adds or updates a scheduling preference on the enhanced page.
export default function PreferenceEditor({ mode, initial, disabled, saving, onClose, onSave }) {
  const [start] = useState(() => withKeys(initial));
  const [draft, setDraft] = useState(start);
  const [attempts, setAttempts] = useState(0); // tries with something missing
  const [confirming, setConfirming] = useState('');
  const formRef = useRef(null);
  const adding = mode === 'add';
  const locked = disabled || saving;
  const total = preferenceSections.reduce((sum, { key }) => sum + draft[key].length, 0);
  const counts = Object.fromEntries(preferenceSections.map(({ key, title }) => [title, draft[key].length]));

  useEffect(() => {
    const field = attempts > 0 && formRef.current?.querySelector('[aria-invalid="true"]');
    if (!field) return;
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [attempts]);

  function submit(event) {
    event.preventDefault();
    if (locked) return;
    if (!total || preferenceSections.some(({ key, kind }) => draft[key].some(entry => Object.keys(errorsOf(kind, entry)).length))) { setAttempts(count => count + 1); return; }
    setAttempts(0);
    setConfirming('save');
  }

  function close() {
    if (saving) return;
    if (JSON.stringify(draft) === JSON.stringify(start)) onClose();
    else setConfirming('discard');
  }

  return <>
    <EditorDialog kicker="Scheduling preferences" title={adding ? 'Add a scheduling preference' : 'Update scheduling preference'} icon={adding ? 'plus' : 'edit'} busy={saving} counts={counts} onClose={close} closeLabel="Close preference window">
      <form className="pe-form" ref={formRef} noValidate onSubmit={submit}>
        <fieldset disabled={locked}><legend className="header-sr-only">Scheduling preference details</legend>
          {preferenceSections.map(section => <Section key={section.key} section={section} entries={draft[section.key]} disabled={locked} attempts={attempts} onChange={value => setDraft(current => ({ ...current, [section.key]: value }))}/>)}
          <FormSection title="Optional note" icon="note" className="pe-section is-violet">
            <textarea className="pe-note" rows="4" aria-label="Optional note" maxLength="1000" value={draft.note || ''} onChange={event => setDraft(current => ({ ...current, note: event.target.value }))} placeholder="Add any other scheduling information you would like us to consider."/>
          </FormSection>
        </fieldset>
        <div className="catalogue-form-actions pe-actions">
          {attempts > 0 && !total && <FieldError key={attempts}>Add at least one scheduling preference before saving.</FieldError>}
          <button type="button" className="secondary-button" disabled={saving} onClick={close}>Cancel</button>
          <button type="submit" className="primary-button" disabled={locked}>{saving ? 'Saving…' : adding ? 'Add preference' : 'Save changes'}</button>
        </div>
      </form>
    </EditorDialog>
    {confirming && <AccountStatusConfirmation
      message={confirming === 'discard' ? 'Are you sure you want to close without saving your changes?'
        : <>{adding ? 'Are you sure you want to add this scheduling preference?' : 'Are you sure you want to save these preference changes?'}<span className="pe-confirm-note">{adding ? 'This preference will be submitted for your advisor to consider.' : 'Your updated preference details will be submitted for your advisor to consider.'}</span></>}
      dismissLabel="Close confirmation" onCancel={() => setConfirming('')}
      onConfirm={() => { const action = confirming; setConfirming(''); if (action === 'discard') onClose(); else onSave(withoutKeys(draft)); }}/>}
  </>;
}

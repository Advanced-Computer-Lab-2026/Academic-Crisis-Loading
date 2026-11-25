import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from './CourseHubParts.jsx';
import './course-editor.css';

// One group of fields. EditorDialog lists every group in its side rail.
export function FormSection({ title, icon, note, children, className = '' }) {
  return <section className={`ed-section ${className}`} data-section={title} data-icon={icon}>
    <header><span className="ed-section-icon"><Icon name={icon} size={19}/></span><h3>{title}</h3>{note && <small>{note}</small>}</header>
    {children}
  </section>;
}

// A single choice shown as buttons instead of a drop-down.
export function ChoiceCards({ name, label, value, options, onChange, invalid, describedBy, className = '' }) {
  return <div className={`ed-choices ${className}`} role="radiogroup" aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy}>
    {options.map(option => <label key={option.value} className={`${value === option.value ? 'is-checked' : ''} ${option.tone ? `is-${option.tone}` : ''}`}>
      <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)}/>
      {option.icon && <Icon name={option.icon} size={20}/>}<span>{option.label}</span>
    </label>)}
  </div>;
}

/*
 * The add / edit window of Academic Terms, Course Catalogues and Course Offerings.
 * Same size for all three: header, side rail with the form's sections, scrolling fields, fixed buttons.
 */
export default function EditorDialog({ kicker, title, icon = 'edit', busy, onClose, closeLabel, counts, children }) {
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const titleId = useId();
  const [sections, setSections] = useState([]);
  const [active, setActive] = useState(0);
  const nodes = () => [...bodyRef.current.querySelectorAll('[data-section]')];

  const track = useCallback(() => {
    const body = bodyRef.current;
    const list = nodes();
    if (!list.length) return;
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 4 && body.scrollTop > 0;
    const top = body.getBoundingClientRect().top + 90;
    setActive(atEnd ? list.length - 1 : Math.max(0, list.filter(node => node.getBoundingClientRect().top <= top).length - 1));
  }, []);

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    setSections(nodes().map(node => ({ title: node.dataset.section, icon: node.dataset.icon })));
    (dialog.querySelector('input:not([readonly]):not(:disabled):not([type="radio"]):not([type="checkbox"]), select:not(:disabled)') || dialog.querySelector('button'))?.focus({ preventScroll: true });
    return () => { dialog.close(); if (previous?.isConnected && !previous.disabled) previous.focus(); };
  }, []);

  function go(index) {
    const body = bodyRef.current;
    const node = nodes()[index];
    if (!node) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.scrollTo({ top: body.scrollTop + node.getBoundingClientRect().top - body.getBoundingClientRect().top - 18, behavior: reduced ? 'auto' : 'smooth' });
  }

  function keepFocus(event) {
    if (event.defaultPrevented || event.target.closest('dialog') !== ref.current) return;
    if (event.key !== 'Tab') return;
    const controls = [...ref.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')].filter(control => control.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  return <dialog ref={ref} className="ed-dialog" aria-labelledby={titleId} onKeyDown={keepFocus}
    onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="ed-head">
      <span className="ed-head-icon"><Icon name={icon} size={24}/></span>
      <div><span>{kicker}</span><h2 id={titleId}>{title}</h2></div>
      <button type="button" className="frd-close" aria-label={closeLabel} disabled={busy} onClick={onClose}><Icon name="close" size={20}/></button>
    </header>
    <div className="ed-main">
      <nav className="ed-rail" aria-label="Form sections">{sections.map((section, index) => <button type="button" key={section.title} className={active === index ? 'is-active' : ''} aria-current={active === index ? 'step' : undefined} onClick={() => go(index)}><Icon name={section.icon} size={18}/><span>{section.title}</span>{counts?.[section.title] > 0 && <em key={counts[section.title]}>{counts[section.title]}</em>}</button>)}</nav>
      <div className="ed-body" ref={bodyRef} onScroll={track}>{children}</div>
    </div>
  </dialog>;
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon, seasonTone } from './CourseHubParts.jsx';
import './term-select.css';

const nameOf = term => `${term.season} ${term.academicYear}`;

const Term = ({ term }) => <><span className={`term-select-icon ct-term-tone is-${seasonTone(term.season)}`}><Icon name={term.season} size={19}/></span><span className="term-select-name"><b>{term.season}</b> {term.academicYear}</span></>;

// Drop-down of academic terms. Works like a native select: arrows, Home / End, typing, Enter and Escape.
export default function TermSelect({ label, placeholder, terms, value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const options = [null, ...terms]; // the first option clears the choice
  const selectedIndex = Math.max(0, options.findIndex(term => term && term.id === value));
  const selected = options[selectedIndex];

  function show() {
    if (disabled) return;
    setActive(selectedIndex);
    setOpen(true);
  }
  function choose(index) {
    setOpen(false);
    buttonRef.current?.focus();
    const next = options[index]?.id || '';
    if (next !== value) onChange(next);
  }

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  // The list is shown above everything else, under the box or over it when there is more room.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const list = listRef.current;
    const place = () => {
      const box = buttonRef.current.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - 20;
      const above = box.top - 20;
      const up = below < Math.min(260, list.scrollHeight) && above > below;
      list.style.left = `${box.left}px`;
      list.style.width = `${box.width}px`;
      list.style.maxHeight = `${Math.max(120, Math.min(340, up ? above : below))}px`;
      list.style.top = up ? 'auto' : `${box.bottom + 8}px`;
      list.style.bottom = up ? `${window.innerHeight - box.top + 8}px` : 'auto';
      list.dataset.up = up;
    };
    const outside = event => { if (!list.contains(event.target) && !buttonRef.current.contains(event.target)) setOpen(false); };
    list.showPopover?.();
    place();
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => { if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [open, active, id]);

  function onKeyDown(event) {
    const { key } = event;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); show(); }
      return;
    }
    if (key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); }
    else if (key === 'Tab') setOpen(false);
    else if (key === 'Enter' || key === ' ') { event.preventDefault(); choose(active); }
    else if (key === 'ArrowDown') { event.preventDefault(); setActive(current => Math.min(options.length - 1, current + 1)); }
    else if (key === 'ArrowUp') { event.preventDefault(); setActive(current => Math.max(0, current - 1)); }
    else if (key === 'Home') { event.preventDefault(); setActive(0); }
    else if (key === 'End') { event.preventDefault(); setActive(options.length - 1); }
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + key.toLowerCase(), at: now };
      const match = options.findIndex(term => term && nameOf(term).toLowerCase().startsWith(typed.current.text));
      if (match > 0) setActive(match);
    }
  }

  return <div className="catalogue-field term-select">
    <span id={`${id}-label`}>{label}</span>
    <button ref={buttonRef} type="button" className={`term-select-box${open ? ' is-open' : ''}`} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-labelledby={`${id}-label ${id}-value`} aria-activedescendant={open ? `${id}-${active}` : undefined}
      disabled={disabled} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown}>
      <span className="term-select-value" id={`${id}-value`}>{selected ? <Term term={selected}/> : <><span className="term-select-icon is-empty"><Icon name="calendar" size={19}/></span><span className="term-select-placeholder">{placeholder}</span></>}</span>
      <span className="term-select-chevron"><Icon name="chevron" size={18}/></span>
    </button>
    {open && <ul ref={listRef} popover="manual" id={`${id}-list`} className="term-select-list" role="listbox" aria-labelledby={`${id}-label`}>
      {options.map((term, index) => <li key={term?.id || 'none'} id={`${id}-${index}`} role="option" aria-selected={index === selectedIndex} className={`${index === active ? 'is-active' : ''}${term ? '' : ' is-none'}`}
        onPointerMove={() => { if (index !== active) setActive(index); }} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
        {term ? <Term term={term}/> : <span className="term-select-placeholder">{placeholder}</span>}
        {index === selectedIndex && term && <span className="term-select-check"><Icon name="check" size={17}/></span>}
      </li>)}
    </ul>}
  </div>;
}

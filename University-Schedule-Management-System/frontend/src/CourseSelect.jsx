import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './CourseHubParts.jsx';
import './term-select.css';

// Styled drop-down with the look and keyboard behaviour of TermSelect (the app's term drop-down):
// arrows, Home / End, typing, Enter and Escape. Used in filter panels instead of the browser's own list.
// options: [{ value, label, sub }]; the first entry of the list is always the "any" choice (value '').
const Option = ({ icon, label, sub }) => <>
  <span className="term-select-icon is-empty"><Icon name={icon} size={17}/></span>
  <span className="term-select-name"><b>{label}</b>{sub ? <span className="styled-select-sub"> — {sub}</span> : null}</span>
</>;

export function StyledSelect({ label, placeholder, icon = 'tag', options, value, onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const list = [null, ...options]; // the first option clears the choice
  const selectedIndex = Math.max(0, list.findIndex(option => option && String(option.value) === String(value)));
  const selected = list[selectedIndex];

  function show() {
    if (disabled) return;
    setActive(selectedIndex);
    setOpen(true);
  }
  function choose(index) {
    setOpen(false);
    buttonRef.current?.focus();
    const next = list[index] ? String(list[index].value) : '';
    if (next !== String(value ?? '')) onChange(next);
  }

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  // Shown above everything else, under the box or over it when there is more room.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const popup = listRef.current;
    // Always opens downwards; when there is little room below, the list gets shorter and scrolls.
    const place = () => {
      const box = buttonRef.current.getBoundingClientRect();
      const width = Math.min(Math.max(box.width, 420), window.innerWidth - 24);
      popup.style.left = `${Math.max(12, Math.min(box.left, window.innerWidth - width - 12))}px`;
      popup.style.width = `${width}px`;
      popup.style.maxHeight = `${Math.max(160, Math.min(340, window.innerHeight - box.bottom - 20))}px`;
      popup.style.top = `${box.bottom + 8}px`;
      popup.style.bottom = 'auto';
      popup.dataset.up = false;
    };
    const outside = event => { if (!popup.contains(event.target) && !buttonRef.current.contains(event.target)) setOpen(false); };
    popup.showPopover?.();
    place();
    popup.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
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
    else if (key === 'ArrowDown') { event.preventDefault(); setActive(current => Math.min(list.length - 1, current + 1)); }
    else if (key === 'ArrowUp') { event.preventDefault(); setActive(current => Math.max(0, current - 1)); }
    else if (key === 'Home') { event.preventDefault(); setActive(0); }
    else if (key === 'End') { event.preventDefault(); setActive(list.length - 1); }
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + key.toLowerCase(), at: now };
      const match = list.findIndex(option => option && `${option.label} ${option.sub || ''}`.toLowerCase().startsWith(typed.current.text));
      if (match > 0) setActive(match);
    }
  }

  return <div className="form-field term-select is-compact">
    <span id={`${id}-label`}>{label}</span>
    <button ref={buttonRef} type="button" className={`term-select-box${open ? ' is-open' : ''}`} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-labelledby={`${id}-label ${id}-value`} aria-activedescendant={open ? `${id}-${active}` : undefined}
      disabled={disabled} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown}>
      <span className="term-select-value" id={`${id}-value`}>{selected ? <Option icon={icon} label={selected.label} sub={selected.sub}/> : <span className="term-select-placeholder">{placeholder}</span>}</span>
      <span className="term-select-chevron"><Icon name="chevron" size={18}/></span>
    </button>
    {open && <ul ref={listRef} popover="manual" id={`${id}-list`} className="term-select-list" role="listbox" aria-labelledby={`${id}-label`}>
      {list.map((option, index) => <li key={option ? `v-${option.value}` : 'none'} id={`${id}-${index}`} role="option" aria-selected={index === selectedIndex} className={`${index === active ? 'is-active' : ''}${option ? '' : ' is-none'}`}
        onPointerMove={() => { if (index !== active) setActive(index); }} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
        {option ? <Option icon={icon} label={option.label} sub={option.sub}/> : <span className="term-select-placeholder">{placeholder}</span>}
        {index === selectedIndex && option && <span className="term-select-check"><Icon name="check" size={17}/></span>}
      </li>)}
    </ul>}
  </div>;
}

// Course code filter: options [[code, name], ...].
export default function CourseSelect({ label, placeholder = 'All courses', options, value, onChange, disabled = false }) {
  return <StyledSelect label={label} placeholder={placeholder} icon="book" value={value} onChange={onChange} disabled={disabled}
    options={options.map(([code, name]) => ({ value: code, label: code, sub: name || '' }))}/>;
}

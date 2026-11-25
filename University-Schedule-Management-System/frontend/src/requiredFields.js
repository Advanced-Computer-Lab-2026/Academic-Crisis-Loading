import './required-fields.css';

/* A field the browser finds missing or badly filled is marked in the page (red, shaking), as on the login page,
   instead of in the browser's own bubble. Nothing about what is required changes: the browser still decides. */
const marked = new WeakMap(); // field -> its message

const messageOf = field => field.validity.valueMissing ? 'This field is required'
  : field.validity.typeMismatch && field.type === 'email' ? 'Please enter a valid email address'
  : field.validationMessage;

function clear(field) {
  marked.get(field)?.remove();
  marked.delete(field);
  field.removeAttribute('data-field-error');
}

function mark(field) {
  clear(field);
  const note = document.createElement('small');
  note.className = 'field-error';
  note.setAttribute('role', 'alert');
  note.textContent = messageOf(field);
  // A searchable dropdown is drawn right after the field it replaces.
  const shown = field.nextElementSibling?.classList.contains('ss') ? field.nextElementSibling : field;
  const label = field.closest('label');
  if (label && field.type !== 'checkbox' && field.type !== 'radio') label.append(note); else (label || shown).after(note);
  field.setAttribute('data-field-error', '');
  marked.set(field, note);
}

let first = null;
document.addEventListener('invalid', event => {
  const field = event.target;
  if (!(field instanceof HTMLElement) || field.closest('form')?.noValidate) return;
  event.preventDefault();
  mark(field);
  if (first) return;
  first = field;
  queueMicrotask(() => {
    const target = first.nextElementSibling?.classList.contains('ss') ? first.nextElementSibling.querySelector('input') : first;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    first = null;
  });
}, true);

const recheck = event => { if (marked.has(event.target) && event.target.validity?.valid) clear(event.target); };
document.addEventListener('input', recheck, true);
document.addEventListener('change', recheck, true);
document.addEventListener('reset', event => { for (const field of event.target.elements || []) if (marked.has(field)) clear(field); }, true);

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './CourseHubParts.jsx';
import './course-editor.css';
import './finance.css';

const FIRST = [['now', 'wallet', 'Pay now'], ['defer', 'calendar', 'Add to next installment']];
const METHODS = [['wallet', 'wallet', 'Pay from wallet'], ['card', 'card', 'Pay By Card']];

// Pays the balance of one semester: first how, then (to pay now) with what. onChoose('wallet' | 'card' | 'defer') asks before anything is sent.
export default function SemesterPaymentWindow({ term, courses, amount, busy, onChoose, onClose }) {
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const titleId = useId();
  const [methods, setMethods] = useState(false);

  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => { bodyRef.current?.querySelector('.fx-option')?.focus({ preventScroll: true }); }, [methods]);

  return createPortal(<dialog ref={ref} className="ed-dialog fx-dialog" aria-labelledby={titleId} aria-busy={busy || undefined} onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="ed-head">
      <span className="ed-head-icon"><Icon name="wallet" size={24}/></span>
      <div><span>Extra hours</span><h2 id={titleId}>{methods ? 'Choose payment method' : 'Choose how to pay'}</h2></div>
      <button type="button" className="frd-close" aria-label="Close payment options" disabled={busy} onClick={onClose}><Icon name="close" size={20}/></button>
    </header>
    <div className="fx-pay" ref={bodyRef}>
      <section className="fx-due">
        <div><span>Semester balance</span><b>{amount}</b></div>
        <p><Icon name="calendar" size={16}/>{term} · {courses} {courses === 1 ? 'course' : 'courses'}</p>
        <small>This covers all unpaid approved extra-hours charges for this semester.</small>
      </section>
      <div className="fx-options" key={methods ? 'methods' : 'first'}>{(methods ? METHODS : FIRST).map(([key, icon, label]) => <button type="button" className="fx-option" key={key} disabled={busy} onClick={() => key === 'now' ? setMethods(true) : onChoose(key)}>
        <span aria-hidden="true"><Icon name={icon} size={24}/></span><b>{label}</b><i aria-hidden="true"><Icon name="arrow" size={18}/></i>
      </button>)}</div>
    </div>
    <div className="fx-foot">
      {methods && <button type="button" className="secondary-button" disabled={busy} onClick={() => setMethods(false)}>Back</button>}
      {busy && <span role="status">Processing…</span>}
      <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
    </div>
  </dialog>, document.body);
}

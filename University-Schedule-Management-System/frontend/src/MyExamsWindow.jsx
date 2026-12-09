import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './exam-scheduling.css';

// A student's published exams, opened from "View exams" next to the My Schedule / Schedule Swap tabs: a countdown to
// the next exam and every exam with its room, seat and the free days before it. Fits the window without scrolling,
// and downloads as a PDF.

const I = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const IC = {
  exam: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h5" /><path d="m13.5 17 1.8 1.8 3.2-3.6" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  rest: <><path d="M3 18v-6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6M3 15h18M7 9V6M17 9V6" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  door: <><path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17" /><path d="M14 12h.01" /></>,
  seat: <><path d="M6 20v-4M18 20v-4M5 16h14M7 16V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v10" /></>,
  download: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 19h16" /></>
};

const asDate = (date) => new Date(`${date}T12:00:00Z`);
const fmt = (date, options) => asDate(date).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Today as a Cairo calendar day, like the rest of the app.
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function ViewExamsButton({ base, token, className = 'quiet-button' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${className} exv-open`} onClick={() => setOpen(true)}>
        <span className="exv-open-icon"><I d={IC.exam} /></span>
        <span className="schedule-action-label">View exams</span>
      </button>
      {open && <MyExamsWindow base={base} token={token} onClose={() => setOpen(false)} />}
    </>
  );
}

// Builds the PDF in the browser and saves it as a file.
async function downloadExamsPdf(term, student) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const left = 16;
  const width = 210 - left * 2;
  pdf.setFillColor(84, 52, 179);
  pdf.rect(0, 0, 210, 34, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text(`${term.termLabel} exams`, left, 16);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const who = [student?.name, student?.studentId].filter(Boolean).join(' - ');
  pdf.text(`${who ? `${who}   ` : ''}${fmt(term.startDate, { day: 'numeric', month: 'long' })} to ${fmt(term.endDate, { day: 'numeric', month: 'long', year: 'numeric' })}`, left, 25);

  const columns = [['Date', 36], ['Course', 66], ['Time', 26], ['CH', 12], ['Room', 22], ['Seat', 16]];
  let y = 46;
  const row = (cells, { head = false, shade = false } = {}) => {
    if (shade) { pdf.setFillColor(244, 241, 252); pdf.rect(left, y - 5.5, width, 12, 'F'); }
    pdf.setFont('helvetica', head ? 'bold' : 'normal');
    pdf.setFontSize(head ? 9 : 10);
    if (head) pdf.setTextColor(110, 100, 140); else pdf.setTextColor(30, 26, 51);
    let x = left + 2;
    cells.forEach((cell, i) => {
      pdf.text(pdf.splitTextToSize(String(cell), columns[i][1] - 3).slice(0, 2), x, y);
      x += columns[i][1];
    });
    y += head ? 8 : 12;
  };
  row(columns.map(([name]) => name), { head: true });
  pdf.setDrawColor(220, 214, 240);
  pdf.line(left, y - 6, left + width, y - 6);
  term.exams.forEach((exam, i) => {
    row([
      fmt(exam.date, { weekday: 'short', day: 'numeric', month: 'short' }),
      `${exam.courseCode}  ${exam.courseName}`,
      `${exam.startTime}-${exam.endTime}`,
      exam.creditHours,
      exam.room || '-',
      exam.seat || '-'
    ], { shade: i % 2 === 0 });
  });
  pdf.setFontSize(8.5);
  pdf.setTextColor(120, 112, 150);
  pdf.text('Bring your student ID and be in your room 15 minutes before the exam starts.', left, y + 6);
  const name = `exams-${term.termLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
  pdf.save(name);
  return name;
}

export default function MyExamsWindow({ base, token, onClose }) {
  const ref = useRef(null);
  const titleId = useId();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [termIndex, setTermIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const clearSaved = useCallback(() => setSaved(''), []);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`${base.replace(/\/$/, '')}/api/exam-schedules/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(body.message || 'We couldn’t load your exams.');
        return body;
      })
      .then((body) => {
        if (!live) return;
        setData(body);
        // Open the term whose exams are still ahead (or the newest one).
        const today = cairoToday();
        const upcoming = body.terms.findIndex((t) => t.endDate >= today);
        setTermIndex(upcoming >= 0 ? upcoming : 0);
      })
      .catch((err) => live && setError(err.message));
    return () => { live = false; };
  }, [base, token]);

  const today = cairoToday();
  const term = data?.terms?.[termIndex];
  const exams = useMemo(() => term?.exams || [], [term]);
  const next = exams.find((exam) => exam.date >= today);
  const done = exams.filter((exam) => exam.date < today).length;
  const daysToNext = next ? daysBetween(today, next.date) : null;

  async function download() {
    setSaving(true);
    setSaved('');
    try { setSaved(`Your exam schedule was downloaded as ${await downloadExamsPdf(term, data.student)}`); }
    catch { setError('The PDF could not be created. Try again.'); }
    finally { setSaving(false); }
  }

  return createPortal(
    <dialog ref={ref} className="exs-modal is-wide exv" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="exs-modal-head">
        <span className="exs-modal-icon"><I d={IC.exam} size={22} /></span>
        <h2 id={titleId}>My exams</h2>
        {term && (
          <button type="button" className="exs-icon-button" aria-label="Download exams as PDF" title="Download PDF" onClick={download} disabled={saving}>
            <I d={IC.download} />
          </button>
        )}
        <button type="button" className="exs-icon-button" aria-label="Close" onClick={onClose}><I d={IC.close} /></button>
      </header>
      <div className="exs-modal-body exv-body">
        {!data && !error && <div className="exv-loading" aria-label="Loading your exams"><span /><span /></div>}
        {error && <p className="exs-hint is-error" role="alert">{error}</p>}
        {data && !data.terms.length && (
          <div className="exs-empty-state">
            <span><I d={IC.exam} size={28} /></span>
            <b>Your exam schedule isn’t published yet</b>
            <p>You’ll get a notification as soon as it is.</p>
          </div>
        )}
        {term && (
          <>
            {data.terms.length > 1 && (
              <div className="exs-tabs exv-terms" role="tablist" aria-label="Terms">
                {data.terms.map((t, i) => <button key={t.id} type="button" role="tab" aria-selected={i === termIndex} className={i === termIndex ? 'is-on' : ''} onClick={() => setTermIndex(i)}>{t.termLabel}</button>)}
              </div>
            )}
            <section className="exv-hero">
              <span className="exs-hero-glow" aria-hidden="true" />
              <div className="exv-hero-text">
                <span className="exs-eyebrow">{term.termLabel} · {fmt(term.startDate, { day: 'numeric', month: 'short' })} – {fmt(term.endDate, { day: 'numeric', month: 'short' })}</span>
                {next ? (
                  <>
                    <h3>{daysToNext === 0 ? 'Today: ' : 'Next: '}{next.courseCode} <small>{next.courseName}</small></h3>
                    <p>{fmt(next.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {next.startTime}–{next.endTime}{next.room ? ` · ${next.room}, seat ${next.seat}` : ''}</p>
                  </>
                ) : (
                  <h3>You’ve finished your exams</h3>
                )}
              </div>
              {next && (
                <div className="exv-count" aria-label={daysToNext === 0 ? 'Today' : `${plural(daysToNext, 'day')} to go`}>
                  <b>{daysToNext === 0 ? 'Today' : daysToNext}</b>
                  {daysToNext > 0 && <small>{daysToNext === 1 ? 'day to go' : 'days to go'}</small>}
                </div>
              )}
              <div className="exv-progress" aria-label={`${done} of ${exams.length} exams done`}>
                <span style={{ width: `${exams.length ? (done / exams.length) * 100 : 0}%` }} />
              </div>
            </section>

            <ol className="exv-grid">
              {exams.map((exam, i) => {
                const past = exam.date < today;
                const isNext = exam === next;
                const free = i > 0 ? daysBetween(exams[i - 1].date, exam.date) - 1 : null;
                return (
                  <li key={exam.courseCode} className={`exv-card${exam.heavy ? ' is-heavy' : ''}${past ? ' is-past' : ''}${isNext ? ' is-next' : ''}`} style={{ '--i': i }}>
                    <div className="exv-date">
                      <small>{fmt(exam.date, { weekday: 'short' })}</small>
                      <b>{fmt(exam.date, { day: 'numeric' })}</b>
                      <small>{fmt(exam.date, { month: 'short' })}</small>
                    </div>
                    <div className="exv-info">
                      <span className="exv-code">{exam.courseCode}{isNext && <em>Next</em>}{past && <em className="is-done"><I d={IC.check} size={12} />Done</em>}</span>
                      <b title={exam.courseName}>{exam.courseName}</b>
                      <span className="exv-meta">
                        <span><I d={IC.clock} size={14} />{exam.startTime}–{exam.endTime}</span>
                        {exam.room && <span><I d={IC.door} size={14} />{exam.room}</span>}
                        {exam.seat && <span><I d={IC.seat} size={14} />Seat {exam.seat}</span>}
                      </span>
                      {free !== null && <span className="exv-rest"><I d={IC.rest} size={13} />{plural(free, 'free day')} before</span>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
      {saved && <LoginSuccessToast topLayer message={saved} onDismiss={clearSaved} dismissLabel="Dismiss download message" />}
    </dialog>, document.body);
}

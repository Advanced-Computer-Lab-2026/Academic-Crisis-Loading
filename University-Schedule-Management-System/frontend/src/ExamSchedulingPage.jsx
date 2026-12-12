import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ErrorDialog from './ErrorDialog.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';

import './exam-scheduling.css';

// Exam scheduling (coordinator and administrator): generate the two-week exam timetable of a term for every student,
// review it as a draft (calendar, per-student view, hand moves), then publish it and notify the students.

const I = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const IC = {
  exam: <><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h5" /><path d="m13.5 17 1.8 1.8 3.2-3.6" /></>,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7Z" />,
  sort: <><path d="M7 4v16M3 16l4 4 4-4" /><path d="M14 6h7M14 11h5M14 16h3" /></>,
  one: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18M12 14v4" /></>,
  split: <><path d="M4 12h5M15 12h5" /><path d="m7 9-3 3 3 3M17 9l3 3-3 3" /></>,
  rest: <><path d="M3 18v-6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6M3 15h18M7 9V6M17 9V6" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M21 20c0-2.6-1.6-4.8-4-5.6" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4M17 3v4M3 11h18" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  alert: <><path d="M12 3 2 20h20Z" /><path d="M12 10v4M12 17h.01" /></>,
  send: <><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  move: <><path d="M5 9 2 12l3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  flame: <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5Z" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  refresh: <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>,
  door: <><path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17" /><path d="M14 12h.01" /></>,
  seat: <><path d="M6 20v-4M18 20v-4M5 16h14M7 16V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v10" /></>
};

const GENERATE_STEPS = [
  'Collecting every student’s registered courses',
  'Ranking exams by credit hours, ties shuffled',
  'Placing exams with recovery gaps, never back to back',
  'Balancing the two weeks and checking every student'
];

const asDate = (date) => new Date(`${date}T12:00:00Z`);
const fmtDay = (date, options) => asDate(date).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const shortDate = (date) => (date ? fmtDay(date, { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
const rangeLabel = (a, b) => `${fmtDay(a, { day: 'numeric', month: 'short' })} – ${fmtDay(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const addDays = (date, n) => new Date(asDate(date).getTime() + n * 86400000).toISOString().slice(0, 10);
const prefersLessMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function useApi(base, token) {
  return useCallback(async (method, path, body) => {
    const response = await fetch(`${base.replace(/\/$/, '')}/api/exam-schedules${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.message || `Request failed (${response.status}).`);
    return data;
  }, [base, token]);
}

// A modal built on <dialog>, like the rest of the app.
function Modal({ title, icon = 'exam', onClose, children, wide = false, busy = false }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog ref={ref} className={`exs-modal${wide ? ' is-wide' : ''}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <header className="exs-modal-head">
        <span className="exs-modal-icon"><I d={IC[icon]} size={22} /></span>
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="exs-icon-button" aria-label="Close" disabled={busy} onClick={onClose}><I d={IC.close} /></button>
      </header>
      {children}
    </dialog>, document.body);
}

function Hero({ term, onBack }) {
  return (
    <section className="exs-hero">
      <span className="exs-hero-glow" aria-hidden="true" />
      <div className="exs-hero-main">
        <div className="exs-hero-title">
          {onBack && <button type="button" className="exs-hero-back" onClick={onBack} aria-label="Back to previous section" title="Back to previous section">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          </button>}
          <h1>Exam scheduling</h1>
        </div>
        {term && (
          <div className="exs-hero-term" aria-label={`Current academic term: ${term.label}`}>
            <span className="exs-hero-term-icon"><I d={IC.calendar} size={20} /></span>
            <span className="exs-hero-term-text">
              <small>Academic term</small>
              <b>{term.season} <span>{term.academicYear}</span></b>
            </span>
            <span className="exs-hero-term-live"><i aria-hidden="true" />Current</span>
          </div>
        )}
      </div>
      <div className="exs-hero-art" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => <i key={i} className={i === 6 || i === 13 ? 'is-off' : [0, 3, 7, 10].includes(i) ? 'is-heavy' : [2, 5, 9, 12].includes(i) ? 'is-light' : ''} />)}
      </div>
    </section>
  );
}

function PeriodStrip({ startDate, examDays }) {
  if (!startDate) return null;
  const days = Array.from({ length: 14 }, (_, i) => addDays(startDate, i));
  return (
    <div className="exs-strip" aria-label={`Exam period ${rangeLabel(days[0], days[13])}`}>
      {days.map((date) => {
        const day = fmtDay(date, { weekday: 'long' });
        const off = !examDays.includes(day);
        return (
          <span key={date} className={`exs-strip-day${off ? ' is-off' : ''}`} title={off ? `${shortDate(date)}: weekend, no exams` : shortDate(date)}>
            <small>{day.slice(0, 2)}</small><b>{fmtDay(date, { day: 'numeric' })}</b>
          </span>
        );
      })}
    </div>
  );
}

// Numbers in one row: an icon, the number and what it counts. items: [[icon, value, label, tone]]
function StatRow({ items, label }) {
  return (
    <ul className="exs-stats" aria-label={label}>
      {items.map(([icon, value, text, tone]) => (
        <li key={text} className={tone ? `is-${tone}` : ''}>
          <span className="exs-stat-icon"><I d={IC[icon]} size={17} /></span>
          <span className="exs-stat-text"><b>{value}</b><small>{text}</small></span>
        </li>
      ))}
    </ul>
  );
}

function SetupCard({ overview, termId, startDate, setStartDate, onGenerate, generating, step, duplicate, onOpenDuplicate }) {
  const term = overview?.term;
  const rules = overview?.rules;
  const ready = overview?.readiness;
  const startDay = startDate ? fmtDay(startDate, { weekday: 'long' }) : '';
  const startIsFriday = startDay === 'Friday';
  return (
    <section className="exs-card exs-setup">
      <header className="exs-card-head">
        <span className="exs-step-badge">1</span>
        <div><h2>Set up the exam period</h2></div>
      </header>
      <div className="exs-setup-period">
        <label className="exs-field">
          <span>First exam day</span>
          <input type="date" value={startDate} disabled={!termId || generating} onChange={(event) => setStartDate(event.target.value)} />
          {term?.defaultStartDate && <small>{startDate === term.defaultStartDate ? 'Suggested: the first exam day after teaching ends' : <button type="button" className="exs-link" onClick={() => setStartDate(term.defaultStartDate)}>Use the suggested day ({shortDate(term.defaultStartDate)})</button>}</small>}
          {startIsFriday && <small className="exs-field-error" role="alert">Fridays are the weekend. Choose another day.</small>}
        </label>
        {termId && startDate && !startIsFriday && <PeriodStrip startDate={startDate} examDays={rules?.examDays || []} />}
      </div>
      {termId && ready && !ready.examCount && <p className="exs-hint is-error"><I d={IC.alert} size={16} />No student is registered in a published course of this term yet.</p>}
      {duplicate && (
        <p className="exs-hint"><I d={IC.alert} size={16} />
          <span>{duplicate.name} already uses this first exam day. <button type="button" className="exs-link" onClick={onOpenDuplicate}>Open {duplicate.name}</button> or choose another day.</span>
        </p>
      )}
      <div className="exs-setup-bottom">
        {termId && ready && (
          <StatRow label="What will be scheduled" items={[
            ['exam', ready.examCount, 'Exams'],
            ['people', ready.studentCount, 'Students'],
            ['flame', ready.heavyCount, `Heavy (${rules?.heavyCreditHours}+ CH)`],
            ['user', ready.maxExamsPerStudent, 'Most per student'],
            ['door', overview?.rooms?.count ?? '—', 'Exam rooms'],
            ['seat', overview?.rooms?.seats ?? '—', 'Seats per day']
          ]} />
        )}
        <button type="button" className="exs-primary exs-generate" disabled={!termId || !startDate || startIsFriday || generating || !ready?.examCount || Boolean(duplicate)} onClick={onGenerate}>
          <I d={IC.bolt} />{generating ? 'Generating…' : 'Generate exam timetable'}
        </button>
      </div>
      {generating && (
        <ol className="exs-progress" aria-live="polite">
          {GENERATE_STEPS.map((text, i) => (
            <li key={text} className={i < step ? 'is-done' : i === step ? 'is-on' : ''}>
              <span className="exs-progress-dot">{i < step ? <I d={IC.check} size={13} /> : i + 1}</span>{text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const STATUS_LABEL = { draft: 'Draft', published: 'Published', archived: 'Archived' };

// Timetable versions, styled like the StudyBuddy invitation cards.
function DraftRail({ schedules, selectedId, onSelect }) {
  if (!schedules.length) return null;
  return (
    <section className="exs-rail-wrap">
      <header className="exs-section-title"><span className="exs-step-badge">2</span><h2>Timetables for this term</h2><small>{plural(schedules.length, 'version')}</small></header>
      <div className="exs-rail" role="list">
        {schedules.map((s) => {
          const open = s.id === selectedId;
          return (
            <article role="listitem" key={s.id} className={`exs-invite is-${s.status}${open ? ' is-selected' : ''}`}>
              <div className="exs-invite-head">
                <span className="exs-invite-avatar" aria-hidden="true"><I d={IC.exam} size={18} /><i><I d={s.status === 'published' ? IC.send : IC.calendar} size={10} /></i></span>
                <div>
                  <b>{s.name}</b>
                  <span>{s.status === 'published' ? `Published ${when(s.publishedAt)}` : `Created ${when(s.createdAt)}`}</span>
                </div>
                <span className={`exs-invite-tag is-${s.status}`}>{STATUS_LABEL[s.status]}</span>
              </div>
              <div className="exs-invite-ticket">
                <div><small>Period</small><b>{rangeLabel(s.startDate, s.endDate)}</b></div>
                <div><small>Exams</small><b>{s.stats.examCount}{s.stats.unplacedCount > 0 && <span className="exs-bad-text"> · {s.stats.unplacedCount} unplaced</span>}</b></div>
                <div><small>Students</small><b>{s.stats.studentCount}</b></div>
                <div><small>Shortened gaps</small><b className={s.stats.shortenedStudents ? 'exs-warn-text' : ''}>{s.stats.shortenedStudents ? plural(s.stats.shortenedStudents, 'student') : 'None'}</b></div>
              </div>
              <div className="exs-invite-actions">
                <button type="button" className={open ? 'exs-secondary' : 'exs-primary'} disabled={open} aria-pressed={open} onClick={() => onSelect(s.id)}>
                  <I d={open ? IC.check : IC.calendar} size={15} />{open ? 'Open below' : 'Open timetable'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Kpis({ schedule }) {
  const s = schedule.stats;
  const total = s.examCount + s.unplacedCount;
  return (
    <StatRow label="Timetable summary" items={[
      ['exam', `${s.examCount}/${total}`, 'Exams placed', s.unplacedCount ? 'bad' : 'good'],
      ['people', s.studentCount, 'Students'],
      ...(s.unseatedCount ? [['seat', s.unseatedCount, 'Students without a seat', 'bad']] : [])
    ]} />
  );
}

// "C2.105" or "H1 + C3.101" for an exam's rooms.
const roomsLabel = (rooms = []) => rooms.map((r) => r.room).join(' + ');

// A dismissed message stays hidden on later visits (per timetable, and it comes back if its numbers change).
function useDismissed(key) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  useEffect(() => { try { setHidden(localStorage.getItem(key) === '1'); } catch { setHidden(false); } }, [key]);
  const dismiss = () => { try { localStorage.setItem(key, '1'); } catch { /* storage blocked: hide for now */ } setHidden(true); };
  return [hidden, dismiss];
}

function ExamChip({ exam, onOpen, index }) {
  return (
    <button type="button" className={`exs-chip${exam.heavy ? ' is-heavy' : ''}`} style={{ '--i': index }} onClick={() => onOpen(exam)}
      title={`${exam.courseCode} ${exam.courseName} · ${exam.creditHours} credit hours · ${exam.startTime}–${exam.endTime} · ${plural(exam.studentCount, 'student')}${exam.rooms?.length ? ` · ${roomsLabel(exam.rooms)}` : ''}`}>
      <span className="exs-chip-top"><b>{exam.courseCode}</b><span className="exs-ch">{exam.creditHours} CH</span></span>
      <span className="exs-chip-name">{exam.courseName}</span>
      <span className="exs-chip-meta"><span><I d={IC.clock} size={12} />{exam.startTime}</span><span><I d={IC.people} size={12} />{exam.studentCount}</span>{exam.movedByHand && <span className="exs-moved" title="Moved by hand"><I d={IC.move} size={12} /></span>}</span>
      {exam.rooms?.length > 0 && <span className="exs-chip-room"><I d={IC.door} size={12} />{roomsLabel(exam.rooms)}</span>}
    </button>
  );
}

function CalendarView({ schedule, onOpen }) {
  const byDate = useMemo(() => {
    const map = new Map();
    for (const exam of schedule.exams) {
      if (!map.has(exam.date)) map.set(exam.date, []);
      map.get(exam.date).push(exam);
    }
    return map;
  }, [schedule.exams]);
  const weeks = [schedule.period.slice(0, 7), schedule.period.slice(7, 14)];
  let order = 0;
  return (
    <div className="exs-calendar">
      {weeks.map((week, w) => (
        <div key={w} className="exs-week">
          <span className="exs-week-label">Week {w + 1}</span>
          <div className="exs-week-grid">
            {week.map((day) => {
              const exams = byDate.get(day.date) || [];
              return (
                <div key={day.date} className={`exs-day${day.isExamDay ? '' : ' is-off'}${exams.length ? ' has-exams' : ''}`}>
                  <header><small>{day.day.slice(0, 3)}</small><b>{fmtDay(day.date, { day: 'numeric' })}</b><small>{fmtDay(day.date, { month: 'short' })}</small></header>
                  {!day.isExamDay ? <span className="exs-off-label">Weekend</span>
                    : exams.length ? <div className="exs-day-exams">{exams.map((exam) => <ExamChip key={exam.courseId} exam={exam} index={order++} onOpen={onOpen} />)}</div>
                      : <span className="exs-free-label">No exams</span>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div className="exs-legend">
        <span><i className="is-heavy" />Heavy exam ({schedule.rules.heavyCreditHours}+ CH, 3 h)</span>
        <span><i />Lighter exam (2 h)</span>
        <span><i className="is-off" />Weekend</span>
        {schedule.status === 'draft' && <span className="exs-legend-tip"><I d={IC.move} size={13} />Click an exam to move it</span>}
      </div>
    </div>
  );
}

// Wraps the typed text in <mark> wherever it appears.
function Highlight({ text, query }) {
  const q = query.trim();
  if (!q) return text;
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark className="exs-mark">{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

function StudentsView({ schedule }) {
  const [query, setQuery] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const days = schedule.period;
  const list = schedule.students.filter((s) => {
    if (onlyFlagged && !s.shortened.length) return false;
    const q = query.trim().toLowerCase();
    return !q || `${s.name} ${s.studentId} ${s.exams.map((e) => e.courseCode).join(' ')}`.toLowerCase().includes(q);
  });
  return (
    <div className="exs-students">
      <div className="exs-students-tools">
        <label className="exs-search"><I d={IC.search} size={16} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, ID or course" aria-label="Search students" aria-controls="exs-student-results" /></label>
        <label className="exs-toggle"><input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />Only students with a shortened gap</label>
      </div>
      <div className="exs-student-head" aria-hidden="true">
        <span>Student</span>
        <span className="exs-track">{days.map((d) => <i key={d.date} className={d.isExamDay ? '' : 'is-off'}>{fmtDay(d.date, { day: 'numeric' })}</i>)}</span>
        <span>Tightest gap</span>
      </div>
      <ul className="exs-student-list" id="exs-student-results" aria-live="polite">
        {list.map((s) => {
          const at = new Map(s.exams.map((e) => [e.date, e]));
          return (
            <li key={s.id} className={s.shortened.length ? 'is-flagged' : ''}>
              <span className="exs-student-name"><b><Highlight text={s.name} query={query} /></b><small><Highlight text={s.studentId || '—'} query={query} /> · {s.type} · {plural(s.exams.length, 'exam')}</small></span>
              <span className="exs-track">
                {days.map((d) => {
                  const exam = at.get(d.date);
                  return <i key={d.date} className={`${d.isExamDay ? '' : 'is-off'}${exam ? (exam.heavy ? ' is-heavy' : ' is-light') : ''}`} title={exam ? `${shortDate(d.date)}: ${exam.courseCode} (${exam.creditHours} CH)${exam.room ? ` · ${exam.room}, seat ${exam.seat}` : ''}` : shortDate(d.date)}>{exam ? exam.courseCode.replace(/\s+/g, '').slice(0, 4) : ''}</i>;
                })}
              </span>
              <span className={`exs-gap${s.minGap === null ? '' : s.shortened.length ? ' is-warn' : ' is-good'}`}>
                {s.minGap === null ? 'Single exam' : `${s.minGap} days`}
                {s.shortened.length > 0 && <small title={s.shortened.map((x) => `${x.from} → ${x.to}: ${x.gap} days (needs ${x.required})`).join('\n')}>{s.shortened.map((x) => `${x.from} → ${x.to}`).join(', ')}</small>}
              </span>
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="exs-empty">No student matches.</p>}
    </div>
  );
}

function ListView({ schedule, onOpen }) {
  return (
    <div className="exs-table-wrap">
      <table className="exs-table">
        <thead><tr><th>Date</th><th>Course</th><th>Credit hours</th><th>Time</th><th>Students</th><th>Rooms</th><th /></tr></thead>
        <tbody>
          {schedule.exams.map((exam) => (
            <tr key={exam.courseId}>
              <td><b>{shortDate(exam.date)}</b></td>
              <td><b>{exam.courseCode}</b><small>{exam.courseName}</small></td>
              <td><span className={`exs-ch${exam.heavy ? ' is-heavy' : ''}`}>{exam.creditHours} CH</span></td>
              <td>{exam.startTime}–{exam.endTime}</td>
              <td>{exam.studentCount}</td>
              <td>{exam.rooms?.length ? exam.rooms.map((r) => <small key={r.room} className="exs-room-line">{r.room} · {r.count}/{r.capacity} seats</small>) : '—'}{exam.unseated > 0 && <small className="exs-bad-text">{exam.unseated} without a seat</small>}</td>
              <td>{schedule.status === 'draft' && <button type="button" className="exs-ghost" onClick={() => onOpen(exam)}><I d={IC.move} size={15} />Move</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Day picker for one exam: every day of the period is ok, shortened (only the heavy-exam gap is shorter) or blocked.
function MoveDialog({ api, schedule, exam, onClose, onMoved }) {
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const draft = schedule.status === 'draft';
  const students = schedule.students.filter((s) => s.exams.some((e) => e.courseId === exam.courseId));

  useEffect(() => {
    let live = true;
    if (!draft) return undefined;
    api('GET', `/${schedule.id}/exams/${exam.courseId}/options`).then((data) => { if (live) setOptions(data.options); }).catch((err) => live && setError(err.message));
    return () => { live = false; };
  }, [api, schedule.id, exam.courseId, draft]);

  const pick = options?.find((o) => o.date === chosen);
  const [confirming, setConfirming] = useState(false);
  async function move() {
    setBusy(true);
    try { onMoved(await api('PATCH', `/${schedule.id}/exams/${exam.courseId}`, { date: chosen }), `${exam.courseCode} moved to ${shortDate(chosen)}. Rooms and seats were updated.`); }
    catch (err) { setError(err.message); setBusy(false); setConfirming(false); }
  }

  return (
    <Modal title={exam.date ? `${exam.courseCode} · ${exam.courseName}` : `Place ${exam.courseCode} by hand`} icon={draft ? 'move' : 'exam'} onClose={onClose} busy={busy} wide>
      <div className="exs-modal-body">
        <div className="exs-move-facts">
          <span><I d={IC.calendar} size={15} />{exam.date ? shortDate(exam.date) : 'Not placed yet'}</span>
          <span><I d={IC.clock} size={15} />{exam.startTime ? `${exam.startTime}–${exam.endTime}` : exam.creditHours >= schedule.rules.heavyCreditHours ? '3 hours' : '2 hours'}</span>
          <span><I d={IC.flame} size={15} />{exam.creditHours} credit hours{exam.creditHours >= schedule.rules.heavyCreditHours ? ' · heavy' : ''}</span>
          <span><I d={IC.people} size={15} />{plural(exam.studentCount, 'student')}</span>
          {exam.rooms?.length > 0 && <span><I d={IC.door} size={15} />{roomsLabel(exam.rooms)}</span>}
        </div>
        {exam.reason && <p className="exs-hint is-error"><I d={IC.alert} size={16} />{exam.reason}</p>}
        {draft && (
          <>
            <h3 className="exs-subtitle">Choose a new day</h3>
            {!options && !error && <div className="exs-move-grid is-loading">{Array.from({ length: 14 }, (_, i) => <span key={i} />)}</div>}
            {options && (
              <div className="exs-move-grid" role="radiogroup" aria-label="Exam days">
                {options.map((o) => {
                  const current = o.date === exam.date;
                  return (
                    <button type="button" role="radio" aria-checked={chosen === o.date} key={o.date} disabled={o.level === 'blocked' || current}
                      className={`exs-move-day is-${o.level}${current ? ' is-current' : ''}${chosen === o.date ? ' is-chosen' : ''}`}
                      title={current ? 'Current day' : o.reason} onClick={() => setChosen(o.date)}>
                      <small>{o.day.slice(0, 3)}</small><b>{fmtDay(o.date, { day: 'numeric' })}</b>
                      <i>{current ? 'Now' : o.level === 'ok' ? 'Fits' : o.level === 'shortened' ? 'Tight' : '—'}</i>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="exs-move-legend"><span className="is-ok">Fits every rule</span><span className="is-shortened">Only 2 days after a heavy exam for some students</span><span className="is-blocked">Same day or back to back: not allowed</span></div>
            {pick && <p className={`exs-hint${pick.level === 'shortened' ? '' : ' is-good'}`}><I d={pick.level === 'shortened' ? IC.alert : IC.check} size={16} />{shortDate(pick.date)}: {pick.reason}</p>}
          </>
        )}
        {error && <p className="exs-hint is-error" role="alert"><I d={IC.alert} size={16} />{error}</p>}
        <details className="exs-move-students">
          <summary>{plural(students.length, 'student')} sit this exam</summary>
          <ul>{students.map((s) => <li key={s.id}><b>{s.name}</b><small>{s.studentId}</small><span>{s.exams.map((e) => e.courseCode).join(' · ')}</span></li>)}</ul>
        </details>
      </div>
      {confirming ? (
        <footer className="exs-modal-actions is-confirm">
          <p role="alert">Move <b>{exam.courseCode}</b> {exam.date ? <>from <b>{shortDate(exam.date)}</b> </> : ''}to <b>{shortDate(chosen)}</b>? {plural(exam.studentCount, 'student')} get a new date, room and seat.</p>
          <button type="button" className="exs-secondary" onClick={() => setConfirming(false)} disabled={busy}>Back</button>
          <button type="button" className="exs-primary" disabled={busy} onClick={move}><I d={IC.check} size={16} />{busy ? 'Moving…' : 'Yes, move it'}</button>
        </footer>
      ) : (
        <footer className="exs-modal-actions">
          <button type="button" className="exs-secondary" onClick={onClose} disabled={busy}>{draft ? 'Cancel' : 'Close'}</button>
          {draft && <button type="button" className="exs-primary" disabled={!chosen || busy} onClick={() => setConfirming(true)}><I d={IC.move} size={16} />Move exam</button>}
        </footer>
      )}
    </Modal>
  );
}

// Confirmation window with the same layout as the app's other confirmations (sign out, swaps, offerings):
// a close button, the question, the details, then Cancel and the action on the right.
function ConfirmDialog({ title, children, confirmLabel, danger, onConfirm, onClose }) {
  const ref = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return createPortal(
    <dialog ref={ref} className="sign-out-dialog exs-confirm" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <button type="button" className="sign-out-close" aria-label="Close" disabled={busy} onClick={onClose}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" /></svg>
      </button>
      <h2 id={titleId}>{title}</h2>
      <div className="exs-confirm-body">{children}</div>
      <div className="sign-out-actions">
        <button ref={cancelRef} type="button" className="secondary-button" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`primary-button${danger ? ' exs-confirm-danger' : ''}`} disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>, document.body);
}

function Workspace({ api, schedule, onChanged, onDeleted, notify, onError }) {
  const [view, setView] = useState('calendar');
  const [openExam, setOpenExam] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const draft = schedule.status === 'draft';
  const s = schedule.stats;
  const [shortenedHidden, hideShortened] = useDismissed(`exs-dismissed:${schedule.id}:shortened:${s.shortenedStudents}`);
  const unseated = schedule.exams.filter((exam) => exam.unseated > 0);

  async function publish() {
    const data = await api('POST', `/${schedule.id}/publish`);
    setConfirm(null);
    onChanged(data.schedule);
    notify(data.message);
  }
  async function remove() {
    await api('DELETE', `/${schedule.id}`);
    setConfirm(null);
    onDeleted(schedule.id);
    notify(`${schedule.name} deleted.`);
  }

  return (
    <section className="exs-workspace">
      <header className="exs-ws-head">
        <div>
          <span className="exs-section-title"><span className="exs-step-badge">3</span><h2>{schedule.name}</h2><span className={`exs-status is-${schedule.status}`}>{STATUS_LABEL[schedule.status]}</span></span>
          <p>{schedule.termLabel} · {rangeLabel(schedule.startDate, schedule.endDate)}{schedule.status === 'published' && ` · published ${when(schedule.publishedAt)}, ${plural(schedule.notifiedCount, 'student')} notified`}</p>
        </div>
        {draft && (
          <div className="exs-ws-actions">
            <button type="button" className="exs-ghost is-danger" onClick={() => setConfirm('delete')}><I d={IC.trash} size={16} />Delete draft</button>
            <button type="button" className="exs-primary" disabled={!s.examCount || s.violationCount > 0 || s.unseatedCount > 0} onClick={() => setConfirm('publish')}><I d={IC.send} size={16} />Publish & notify students</button>
          </div>
        )}
      </header>

      <Kpis schedule={schedule} />

      {schedule.unplaced.length > 0 && (
        <div className="exs-alert is-bad">
          <I d={IC.alert} />
          <div>
            <b>{plural(schedule.unplaced.length, 'exam')} could not be placed without breaking a rule</b>
            <ul>
              {schedule.unplaced.map((u) => (
                <li key={u.courseId}>
                  <span><b>{u.courseCode}</b> {u.courseName} · {u.creditHours} CH · {plural(u.studentCount, 'student')}</span>
                  <small>{u.reason}</small>
                  {draft && <button type="button" className="exs-ghost" onClick={() => setOpenExam(u)}><I d={IC.move} size={15} />Place by hand</button>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {unseated.length > 0 && (
        <div className="exs-alert is-bad">
          <I d={IC.door} />
          <div>
            <b>{plural(s.unseatedCount, 'student')} have no exam seat: {unseated.map((exam) => `${exam.courseCode} (${shortDate(exam.date)})`).join(', ')}</b>
            <small>That day has more students than room seats. Move one of its exams to a quieter day.</small>
          </div>
        </div>
      )}
      {s.shortenedStudents > 0 && !shortenedHidden && (
        <div className="exs-alert is-warn">
          <I d={IC.rest} />
          <div>
            <b>{plural(s.shortenedStudents, 'student')} get 2 days instead of {schedule.rules.heavyGapDays} after a heavy exam</b>
            <small>They sit too many heavy exams for full recovery gaps in two weeks. They still never have two exams on the same day or back to back. See the Students tab for who.</small>
          </div>
          <button type="button" className="exs-alert-close" aria-label="Dismiss this message" onClick={hideShortened}><I d={IC.close} size={16} /></button>
        </div>
      )}

      <div className="exs-tabs" role="tablist" aria-label="Timetable views">
        {[['calendar', 'calendar', 'Calendar'], ['students', 'user', 'Students'], ['list', 'list', 'List']].map(([key, icon, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? 'is-on' : ''} onClick={() => setView(key)}>
            <I d={IC[icon]} size={16} />{label}{key === 'students' && <span className="exs-tab-count">{s.studentCount}</span>}
          </button>
        ))}
      </div>
      <div className="exs-view" role="tabpanel">
        {view === 'calendar' && <CalendarView schedule={schedule} onOpen={setOpenExam} />}
        {view === 'students' && <StudentsView schedule={schedule} />}
        {view === 'list' && <ListView schedule={schedule} onOpen={setOpenExam} />}
      </div>

      {openExam && <MoveDialog api={api} schedule={schedule} exam={openExam} onClose={() => setOpenExam(null)}
        onMoved={(data, message) => { setOpenExam(null); onChanged(data.schedule); notify(message); }} />}
      {confirm === 'publish' && (
        <ConfirmDialog title={`Are you sure you want to publish ${schedule.name} and notify students?`} confirmLabel="Yes, publish" onClose={() => setConfirm(null)}
          onConfirm={() => publish().catch((err) => { setConfirm(null); onError(err.message); })}>
          <p className="exs-confirm-lead">{plural(s.studentCount, 'student')} will get a notification and see their exams under <b>My schedule → View exams</b>.</p>
          <ul className="exs-confirm-list">
            <li><I d={IC.exam} size={15} />{plural(s.examCount, 'exam')} from {shortDate(schedule.startDate)} to {shortDate(schedule.endDate)}</li>
            <li><I d={IC.door} size={15} />Every student sees their room and seat number</li>
            {schedule.unplaced.length > 0 && <li className="is-bad"><I d={IC.alert} size={15} />{plural(schedule.unplaced.length, 'exam')} are not placed and will not be published</li>}
            <li className="is-bad"><I d={IC.alert} size={15} />Students cannot be un-notified once this is sent</li>
            <li><I d={IC.refresh} size={15} />A timetable already published for {schedule.termLabel} is archived</li>
          </ul>
        </ConfirmDialog>
      )}
      {confirm === 'delete' && (
        <ConfirmDialog title={`Are you sure you want to delete ${schedule.name}?`} danger confirmLabel="Yes, delete" onClose={() => setConfirm(null)}
          onConfirm={() => remove().catch((err) => { setConfirm(null); onError(err.message); })}>
          <p className="exs-confirm-lead">This draft and any hand moves in it are removed. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

export default function ExamSchedulingPage({ base, token, onBack }) {
  const api = useApi(base, token);
  const [overview, setOverview] = useState(null);
  const [termId, setTermId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [schedule, setSchedule] = useState(null);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [step, setStep] = useState(0);
  const [toast, setToast] = useState('');
  const clearToast = useCallback(() => setToast(''), []);
  const [error, setError] = useState('');
  const workspaceRef = useRef(null);

  const [confirmGenerate, setConfirmGenerate] = useState(false);

  // Exam timetables are made for the current term only; the server says which term that is.
  const loadOverview = useCallback(async ({ keepSelection = false } = {}) => {
    const data = await api('GET', '/overview');
    setOverview(data);
    setTermId(data.term?.id || '');
    if (!keepSelection) {
      setStartDate(data.term?.defaultStartDate || '');
      const first = data.schedules.find((s) => s.status === 'draft') || data.schedules[0];
      setSelectedId(first?.id || '');
    }
    return data;
  }, [api]);

  useEffect(() => {
    loadOverview().catch((err) => setError(err.message));
  }, [loadOverview]);

  useEffect(() => {
    if (!selectedId) { setSchedule(null); return undefined; }
    let live = true;
    setLoadingSchedule(true);
    api('GET', `/${selectedId}`).then((data) => { if (live) setSchedule(data.schedule); })
      .catch((err) => live && setError(err.message))
      .finally(() => live && setLoadingSchedule(false));
    return () => { live = false; };
  }, [selectedId, api]);

  async function generate() {
    setConfirmGenerate(false);
    setGenerating(true);
    setStep(0);
    const stepMs = prefersLessMotion() ? 120 : 520;
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, GENERATE_STEPS.length - 1)), stepMs);
    try {
      const [data] = await Promise.all([
        api('POST', '', { termId, startDate }),
        new Promise((resolve) => setTimeout(resolve, stepMs * GENERATE_STEPS.length))
      ]);
      setStep(GENERATE_STEPS.length);
      await loadOverview({ keepSelection: true });
      setSelectedId(data.schedule.id);
      setSchedule(data.schedule);
      setToast(`${data.schedule.name} saved as a draft: ${plural(data.schedule.stats.examCount, 'exam')} for ${plural(data.schedule.stats.studentCount, 'student')}, with rooms and seats.`);
      setTimeout(() => workspaceRef.current?.scrollIntoView({ behavior: prefersLessMotion() ? 'auto' : 'smooth', block: 'start' }), 80);
    } catch (err) {
      setError(err.message);
      await loadOverview({ keepSelection: true }).catch(() => {});
    } finally {
      clearInterval(timer);
      setGenerating(false);
    }
  }

  const schedules = overview?.schedules || [];
  // The same term and first exam day were already used: that timetable is opened instead of generating it again.
  const duplicate = schedules.find((s) => s.startDate === startDate && s.status !== 'archived') || null;
  const ready = overview?.readiness;
  return (
    <div className="exs-page">
      <Hero term={overview?.term} onBack={onBack} />
      <SetupCard overview={overview} termId={termId} startDate={startDate} setStartDate={setStartDate}
        onGenerate={() => setConfirmGenerate(true)} generating={generating} step={step}
        duplicate={duplicate} onOpenDuplicate={() => { setSelectedId(duplicate.id); setTimeout(() => workspaceRef.current?.scrollIntoView({ behavior: prefersLessMotion() ? 'auto' : 'smooth', block: 'start' }), 80); }} />
      <DraftRail schedules={schedules} selectedId={selectedId} onSelect={setSelectedId} />
      <div ref={workspaceRef}>
        {loadingSchedule && !schedule && <div className="exs-skeleton" aria-label="Loading timetable"><span /><span /><span /></div>}
        {schedule && (
          <Workspace api={api} schedule={schedule}
            onChanged={(next) => { setSchedule(next); loadOverview({ keepSelection: true }).catch(() => {}); }}
            onDeleted={() => { setSchedule(null); loadOverview().catch((err) => setError(err.message)); }}
            notify={setToast} onError={setError} />
        )}
        {termId && overview?.term && !schedules.length && !generating && (
          <div className="exs-empty-state">
            <span><I d={IC.exam} size={28} /></span>
            <b>No exam timetable for {overview.term.label} yet</b>
            <p>Check the first exam day above, then generate.</p>
          </div>
        )}
      </div>
      {confirmGenerate && overview?.term && (
        <ConfirmDialog title="Are you sure you want to generate an exam timetable?" confirmLabel="Yes, generate" onClose={() => setConfirmGenerate(false)} onConfirm={generate}>
          <ul className="exs-confirm-list">
            <li><I d={IC.calendar} size={15} />{overview.term.label}: {rangeLabel(startDate, addDays(startDate, 13))}</li>
            <li><I d={IC.exam} size={15} />{plural(ready?.examCount || 0, 'exam')} for {plural(ready?.studentCount || 0, 'student')}, with rooms and seats</li>
            <li><I d={IC.check} size={15} />Saved as a draft. Students are not notified until you publish.</li>
          </ul>
        </ConfirmDialog>
      )}
      {toast && <LoginSuccessToast message={toast} onDismiss={clearToast} dismissLabel="Dismiss message" />}
      {error && <ErrorDialog title="Exam scheduling" message={error} onClose={() => setError('')} />}
    </div>
  );
}

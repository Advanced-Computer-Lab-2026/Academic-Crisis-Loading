import { useEffect, useRef, useState } from 'react';
import { REVERSIBLE_STATUSES, capitalise, initials, money, optionLabel, statusTone, studentLabel, when } from './financialRecordsApi.js';
import './financial-record-details.css';

const ICONS = {
  split: <><path d="M4 7h10M4 12h16M4 17h7" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18M7 15h4" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M8 3v4M16 3v4" /></>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M3 10h18M16 15h2" /></>,
  hash: <path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16" />,
  swap: <path d="M4 8h14l-3-3M20 16H6l3 3" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>,
  alert: <><path d="M12 4 3 20h18L12 4Z" /><path d="M12 10v4M12 17h.01" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />
};
const Icon = ({ name, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;

function Reference({ icon, label, value, onError }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch { onError('The reference could not be copied. Select the text and copy it manually.'); }
  }
  return <li className={value ? '' : 'is-empty'}>
    <span className="frd-ref-icon"><Icon name={icon} /></span>
    <div><span>{label}</span><code>{value || 'Not applicable'}</code></div>
    {value && <button type="button" className={copied ? 'is-copied' : ''} onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}><Icon name={copied ? 'check' : 'copy'} size={16} /><span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span></button>}
  </li>;
}

function Section({ title, aside, children, className = '' }) {
  return <section className={`frd-section ${className}`}><header><h3>{title}</h3>{aside && <span>{aside}</span>}</header>{children}</section>;
}

function ReversalCard({ details, canStart, canFinish }) {
  const { reversal } = details;
  const refund = reversal ? reversal.type === 'refund' : details.status === 'Paid';
  const cancelled = Boolean(details.reversalEligibility?.eligible);

  if (canFinish) return <div className="frd-reversal is-red"><span className="frd-reversal-icon"><Icon name="alert" size={20} /></span><div><b>Reversal not finished</b><p>One step is still missing. Use Finish reversal above to complete it. The money will not move twice.</p></div></div>;

  if (reversal) {
    const by = reversal.performedByName || reversal.performedByEmail || 'Staff';
    return <div className="frd-reversal-done">
      <div className={`frd-reversal ${refund ? 'is-blue' : 'is-slate'}`}><span className="frd-reversal-icon"><Icon name="check" size={20} /></span><div><b>{refund ? "Refunded to the student's wallet" : 'Deferred charge cancelled'}</b><p>{when(reversal.performedAt)}</p></div><strong>{money(reversal.amount)}</strong></div>
      <dl>
        <div><dt>Processed by</dt><dd><span className="admin-directory-avatar" aria-hidden="true">{initials(by)}</span><span>{by}<small>{capitalise(reversal.performedByRole) || 'Staff'}</small></span></dd></div>
        <div><dt>Revoked courses</dt><dd>{reversal.revokedCourses.join(', ') || 'None'}</dd></div>
        <div><dt>Schedule additions removed</dt><dd>{reversal.scheduleEntriesRemoved}</dd></div>
      </dl>
      {reversal.reason && <blockquote><span>Reason</span>{reversal.reason}</blockquote>}
    </div>;
  }

  if (canStart) return <div className="frd-path">
    <ol>
      <li className={cancelled ? 'is-done' : 'is-next'}><span>{cancelled ? <Icon name="check" size={14} /> : 1}</span><div><b>Cancel request</b><small>{cancelled ? 'Completed' : 'Next step'}</small></div></li>
      <li className={cancelled ? 'is-next' : ''}><span>2</span><div><b>{refund ? 'Refund to wallet' : 'Cancel charge'}</b><small>{cancelled ? 'Ready' : `${money(details.amount)}`}</small></div></li>
    </ol>
  </div>;

  return <div className="frd-reversal is-neutral"><span className="frd-reversal-icon"><Icon name="lock" size={20} /></span><div><b>Not available</b><p>{details.reversalEligibility?.reason || 'This charge cannot be reversed.'}</p></div></div>;
}

// Details of one financial record, shown beside the list. `details` is null until the full record has loaded.
export default function FinancialRecordDetails({ record, details, loading, error, onRetry, onClose, onReverse, onError }) {
  const name = studentLabel(record);
  const canFinish = Boolean(details?.reversal && !details.reversal.completed);
  const canStart = Boolean(details && !details.reversal && REVERSIBLE_STATUSES.includes(details.status) && (details.reversalEligibility?.eligible || details.requestDecision === 'approved'));
  const actionLabel = canFinish ? 'Finish reversal' : details?.status === 'Paid' ? 'Cancel and refund' : 'Cancel charge';
  const courses = details?.courses || [];
  const hours = courses.reduce((sum, course) => sum + Number(course.hours || 0), 0);
  const history = [...(details?.statusHistory || [])].reverse();

  return <>
    <header className="frd-hero">
      <div className="frd-hero-top">
        <span className="frd-avatar" aria-hidden="true">{initials(name)}</span>
        <div className="frd-identity"><h2>{name}</h2><p>Student ID {record.studentId}</p></div>
        <button type="button" className="frd-close" aria-label="Close transaction details" onClick={onClose}><Icon name="close" size={20} /></button>
      </div>
      <div className="frd-hero-main">
        <div><span className="frd-hero-label">Transaction total</span><strong>{money(record.amount)}</strong></div>
        <div className="frd-hero-side">
          <span className={`frd-status admin-directory-badge ${statusTone(record.status)}`}><i aria-hidden="true" />{record.status}</span>
          {(canStart || canFinish) && <button type="button" className="financial-reverse-button" onClick={onReverse}><Icon name="undo" size={17} />{actionLabel}</button>}
        </div>
      </div>
    </header>

    <div className="frd-body" key={record.id} aria-busy={loading}>
      <dl className="frd-tiles">
        <div><span className="frd-tile-icon"><Icon name="split" size={20} /></span><div><dt>Settlement</dt><dd>{optionLabel(record.settlementOption)}</dd></div></div>
        <div><span className="frd-tile-icon"><Icon name="card" size={20} /></span><div><dt>Payment method</dt><dd>{capitalise(record.paymentMethod) || '—'}</dd></div></div>
        <div><span className="frd-tile-icon"><Icon name="calendar" size={20} /></span><div><dt>Date</dt><dd>{when(record.date)}</dd></div></div>
      </dl>

      {error && <div className="frd-section financial-record-state"><p>Transaction details could not be loaded.</p><button type="button" className="secondary-button" onClick={onRetry}>Try again</button></div>}
      {loading && !details && <div className="frd-skeleton" role="status"><span className="admin-directory-sr">Loading transaction details…</span><i /><i /><i /></div>}

      {courses.length > 0 && <Section title="Cost breakdown" aside={`${courses.length} ${courses.length === 1 ? 'course' : 'courses'} · ${hours} ${hours === 1 ? 'hour' : 'hours'}`} className="frd-invoice">
        <ul>{courses.map(course => <li key={course.courseCode}><span className="frd-course">{course.courseCode}</span><div><span className={`frd-chip${course.hourType === 'repeated' ? ' is-repeated' : ''}`}>{course.hourType === 'repeated' ? 'Repeated course' : 'New course'}</span><small>{course.hours} {Number(course.hours) === 1 ? 'hour' : 'hours'} × {money(course.pricePerHour)}</small></div><strong>{money(course.subtotal)}</strong></li>)}</ul>
        <div className="frd-total"><span>Transaction total</span><strong>{money(record.amount)}</strong></div>
      </Section>}

      {details && <Section title="Refund or cancellation"><ReversalCard details={details} canStart={canStart} canFinish={canFinish} /></Section>}

      <Section title="References"><ul className="frd-refs">
        <Reference key={`r-${record.id}`} icon="hash" label="Request ID" value={record.requestId} onError={onError} />
        <Reference key={`t-${record.id}`} icon="swap" label="Transaction reference" value={record.transactionReference} onError={onError} />
        <Reference key={`d-${record.id}`} icon="clock" label="Deferred-charge reference" value={record.deferredChargeReference} onError={onError} />
      </ul></Section>

      {history.length > 0 && <Section title="Status history" aside="Newest first"><ol className="frd-timeline">{history.map((item, index) => <li key={`${item.status}-${item.at}-${index}`} className={`is-${statusTone(item.status)}`}>
        <span className="frd-node" aria-hidden="true" />
        <div><div className="frd-timeline-head"><b>{item.status}</b>{index === 0 && <em>Latest</em>}<time>{when(item.at)}</time></div>{item.note && <p>{item.note}</p>}</div>
      </li>)}</ol></Section>}
    </div>
  </>;
}

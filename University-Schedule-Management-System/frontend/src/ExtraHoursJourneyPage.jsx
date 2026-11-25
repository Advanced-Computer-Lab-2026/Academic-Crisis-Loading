import { useCallback, useEffect, useState } from 'react';
import ClearButton from './ClearButton.jsx';
import SearchBar from './SearchBar.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ExtraHoursReceiptDialog from './ExtraHoursReceiptDialog.jsx';
import { DECISIONS, ExtraHoursRequestTimeline, STATUSES, TONES, dateTime, tone } from './ExtraHoursRequestHistoryPage.jsx';
import { Icon, SeasonTile, seasonTone } from './CourseHubParts.jsx';
import { AcEmpty, AcError } from './AcademicParts.jsx';
import { Loading } from './Enhanced.jsx';
import { money, semesterKey, semestersFor, settled, termLabel, usePaymentReturn } from './semesterPayment.js';
import './finance.css';

const toneOf = status => TONES[tone(status)] || 'neutral';
const decisionOf = request => DECISIONS[request.decision.status] || request.decision.status;
// The status that asks for attention first gives the payment step its colour.
const paymentStatus = statuses => ['Failed', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Paid', 'Refunded', 'Cancelled'].find(status => statuses.includes(status));

// Where a request stands: submitted, decided by the Coordinator, paid.
function Journey({ request }) {
  const decision = request.decision.status;
  const pending = decision === 'pending';
  const payment = request.currentStatuses;
  const steps = [
    { title: 'Submitted', value: dateTime(request.submittedAt), sub: request.advisor?.name && `By ${request.advisor.name}`, tone: 'green', icon: 'check' },
    { title: 'Coordinator decision', value: decisionOf(request), sub: ['approved', 'rejected'].includes(decision) ? dateTime(request.decision.at) : '', tone: toneOf(decisionOf(request)), icon: pending ? 'clock' : decision === 'approved' ? 'check' : 'close' },
    payment.length
      ? { title: 'Payment', value: payment.join(' · '), tone: toneOf(paymentStatus(payment)), icon: { Paid: 'check', 'Deferred to Next Installment': 'calendar', Refunded: 'undo', Failed: 'alert', Cancelled: 'close' }[paymentStatus(payment)] || 'wallet' }
      : { title: 'Payment', value: pending ? 'Awaiting coordinator decision' : 'Payment not required', tone: 'todo', icon: 'wallet' }
  ];
  return <ol className="xj-steps">{steps.map(step => <li className={`is-${step.tone}`} key={step.title}>
    <span aria-hidden="true"><Icon name={step.icon} size={19}/></span><div><small>{step.title}</small><b>{step.value}</b>{step.sub && <em>{step.sub}</em>}</div>
  </li>)}</ol>;
}

// Courses of a request: with their prices once it is approved.
function Courses({ request, approved, onReceipt }) {
  if (!approved) return <div className="xj-courses"><small>Courses</small>{request.courses.length
    ? <div className="fx-chips">{request.courses.map((course, index) => <span key={index}>{course.code}</span>)}</div> : <p>Course details unavailable</p>}</div>;
  const receipts = approved.courses.some(settled);
  const currency = approved.currency || 'EGP';
  return <div className="fx-bill-table"><table>
    <thead><tr><th scope="col">Course</th><th scope="col">Course type</th><th scope="col">Credit hours</th><th scope="col">Price per hour</th><th scope="col">Subtotal</th>{receipts && <th scope="col">Receipt</th>}</tr></thead>
    <tbody>{approved.courses.map((course, index) => <tr key={index}>
      <td><b>{course.code || 'Course'}</b>{course.name && course.name !== course.code && <small>{course.name}</small>}</td>
      <td data-label="Course type">{course.kind === 'repeated' ? 'Repeated course' : 'New course'}</td>
      <td data-label="Credit hours">{course.hours}</td>
      <td data-label="Price per hour">{money(course.pricePerHour, currency)}</td>
      <td data-label="Subtotal"><b>{money(course.subtotal, currency)}</b></td>
      {receipts && <td data-label="Receipt">{settled(course) ? <button type="button" className="fx-bill-receipt" aria-label={'View receipt for ' + (course.code || 'course')} onClick={() => onReceipt(course.settlement.semesterPaymentId
        ? { semesterPaymentId: course.settlement.semesterPaymentId } : { requestId: request.id, courseIndex: index })}><Icon name="receipt" size={16}/>View receipt</button> : '—'}</td>}
    </tr>)}</tbody>
  </table></div>;
}

function Request({ request, approved, base, token, onReceipt }) {
  const [open, setOpen] = useState(false);
  const panelId = `xj-history-${request.id}`;
  const note = request.decision.note || approved?.response;
  return <section className="xj-request" aria-label={`Extra-hours request, ${decisionOf(request)}`}>
    <Journey request={request}/>
    <Courses request={request} approved={approved} onReceipt={onReceipt}/>
    {note && <p className="fx-bill-note"><Icon name="note" size={18}/><span><b>Coordinator response:</b> {note}</span></p>}
    <button type="button" className="xj-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}><Icon name="clock" size={16}/>{open ? 'Hide history' : 'Show history'}<Icon name="chevron" size={17}/></button>
    <div id={panelId} hidden={!open} className="xj-history">
      {open && <>
        <p className="xj-reference"><span>{request.student?.name || 'Student'}{request.student?.studentId ? ` · ${request.student.studentId}` : ''}</span><span>Request reference: {request.id}</span></p>
        <ExtraHoursRequestTimeline base={base} token={token} requestId={request.id}/>
      </>}
    </div>
  </section>;
}

/* Extra hours of the advising student in one place: every request with where it stands, what it costs, its history and its payment.
   One card per semester, because a payment covers the whole semester. */
export default function ExtraHoursJourneyPage({ base, token, onPay, onPaid }) {
  const [state, setState] = useState({ loading: true, error: '', requests: [], approved: [] });
  const [reload, setReload] = useState(0);
  const [decision, setDecision] = useState('');
  const [status, setStatus] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [toast, setToast] = useState(null);
  const notify = useCallback((kind, message) => setToast({ kind, message }), []);
  const dismiss = useCallback(() => setToast(null), []);
  const again = () => setReload(value => value + 1);
  usePaymentReturn({ base, token, notify, onPaid, onDone: again });

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, error: '', requests: [], approved: [] });
    const get = async (path, message) => {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-requests/${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal, cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw Error(body.message || message);
      return body.requests || [];
    };
    Promise.all([get('history', 'Could not load request history.'), get('me', 'Could not load approved extra-hours requests.')])
      .then(([requests, approved]) => { if (!controller.signal.aborted) setState({ loading: false, error: '', requests, approved }); })
      .catch(error => { if (!controller.signal.aborted) setState({ loading: false, error: error.message || 'Could not load request history.', requests: [], approved: [] }); });
    return () => controller.abort();
  }, [base, token, reload]);

  const { loading, error, requests, approved } = state;
  if (loading) return <section className="eh-page"><Loading label="Loading extra-hours requests…"/></section>;
  if (error) return <section className="eh-page"><AcError title="Could not load your extra hours" onRetry={again}>{error}</AcError></section>;
  if (!requests.length) return <section className="eh-page"><AcEmpty icon="coins" title="No extra-hours requests yet">Your requests, their status and their cost will appear here, grouped by semester.</AcEmpty></section>;

  const approvedById = new Map(approved.map(request => [request.id, request]));
  const bills = new Map(semestersFor(approved).map(bill => [bill.key, bill]));
  const visible = requests.filter(request => (!status || request.currentStatuses.includes(status)) && (!decision || request.decision.status === decision));
  const semesters = new Map();
  for (const request of visible) {
    const key = semesterKey(request);
    if (!semesters.has(key)) semesters.set(key, { key, term: request.term, requests: [] });
    semesters.get(key).requests.push(request);
  }
  // A semester waiting for a payment comes first; the others keep their order, newest first.
  const due = semester => Number((bills.get(semester.key)?.duePiasters || 0) > 0);
  const cards = [...semesters.values()].sort((a, b) => due(b) - due(a));
  const clear = () => { setDecision(''); setStatus(''); };

  return <section className="eh-page xj-page">
    <div className="ac-page">
      <SearchBar filtersOnly filterIconOnly activeCount={Number(Boolean(decision)) + Number(Boolean(status))} filterTitle="Filter extra-hours requests">
        <label className="form-field"><span>Coordinator decision</span><select data-native-select value={decision} onChange={event => setDecision(event.target.value)}><option value="">All decisions</option>{Object.entries(DECISIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="form-field"><span>Payment status</span><select data-native-select value={status} onChange={event => setStatus(event.target.value)}><option value="">All payment statuses</option>{STATUSES.map(value => <option key={value}>{value}</option>)}</select></label>
        <ClearButton className="secondary-button" disabled={!status && !decision} onClear={clear}>Clear</ClearButton>
      </SearchBar>
      {!cards.length && <AcEmpty icon="coins" title="No requests match these filters."/>}
      {cards.map(semester => {
        const bill = semester.requests.some(request => approvedById.has(request.id)) ? bills.get(semester.key) : null;
        const billTone = bill && (bill.duePiasters ? 'amber' : /installment/.test(bill.status) ? 'orange' : 'green');
        return <article className={`fx-bill xj-card is-${seasonTone(semester.term?.season)}`} key={semester.key}>
          <header><SeasonTile season={semester.term?.season}/><div><h2>{semester.term ? termLabel(semester.term) : 'Extra-hours request'}</h2><p>{semester.requests.length} {semester.requests.length === 1 ? 'request' : 'requests'}</p></div>{bill && <span className={`fx-pill is-${billTone}`}><i aria-hidden="true"/>{bill.status}</span>}</header>
          {semester.requests.map(request => <Request key={request.id} request={request} approved={approvedById.get(request.id)} base={base} token={token} onReceipt={setReceipt}/>)}
          {bill && <div className="fx-bill-total">
            <div><span>Total cost</span><b>{money(bill.totalCost, bill.currency)}</b>
              {bill.duePiasters > 0 && bill.duePiasters !== Math.round(bill.totalCost * 100) && <small>Remaining balance: {money(bill.duePiasters / 100, bill.currency)}</small>}</div>
            {bill.duePiasters > 0 && <button type="button" className="fx-pay-button" aria-label={'Pay now for ' + termLabel(bill.term)} onClick={() => onPay(bill)}>Pay now<Icon name="arrow" size={18}/></button>}
          </div>}
        </article>;
      })}
    </div>
    {receipt && <ExtraHoursReceiptDialog base={base} token={token} selection={receipt} onClose={() => setReceipt(null)}/>}
    {toast?.kind === 'success' && <LoginSuccessToast topLayer message={toast.message} dismissLabel="Dismiss payment notification" onDismiss={dismiss}/>}
    {toast?.kind === 'error' && <ErrorToast message={toast.message} onDismiss={dismiss}/>}
  </section>;
}

import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';
import './ExtraHoursRequestHistoryPage.css';

const STATUSES = ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'];
const DECISIONS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const date = value => value && Number.isFinite(new Date(value).getTime())
  ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(value)) : 'Date not recorded';
const money = (amount, currency = 'EGP') => amount == null ? 'Amount not recorded'
  : new Intl.NumberFormat('en-EG', { style: 'currency', currency }).format(amount);
const tone = status => ({ Paid: 'paid', Approved: 'paid', Failed: 'failed', Rejected: 'failed', Refunded: 'refunded',
  'Deferred to Next Installment': 'deferred', 'Awaiting Payment Choice': 'awaiting' }[status] || 'neutral');
const Badge = ({ status }) => <span className={`ehr-badge ehr-${tone(status)}`}>{status}</span>;

function useHistory(base, token, path, reload) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, error: '', data: null });
    (async () => {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-requests/${path}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal, cache: 'no-store'
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.message || 'Could not load request history.');
        if (!controller.signal.aborted) setState({ loading: false, error: '', data });
      } catch (err) {
        if (!controller.signal.aborted) setState({ loading: false, error: err.message || 'Could not load request history.', data: null });
      }
    })();
    return () => controller.abort();
  }, [base, token, path, reload]);
  return state;
}

export function ExtraHoursRequestTimeline({ base, token, requestId }) {
  const [reload, setReload] = useState(0);
  const { loading, error, data } = useHistory(base, token, `${requestId}/history`, reload);
  const request = data?.request;
  return <section className="ehr-detail" aria-label="Status and decision history">
    <header><h3>Status and decision history</h3><button type="button" className="quiet-button" disabled={loading} onClick={() => setReload(value => value + 1)}>Refresh history</button></header>
    {loading && <p role="status">Loading request history…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {request && <>
      <dl className="ehr-decision">
        <div><dt>Coordinator decision</dt><dd>{DECISIONS[request.decision.status] || request.decision.status}</dd></div>
        {['approved', 'rejected'].includes(request.decision.status) && <>
          <div><dt>Coordinator</dt><dd>{request.decision.coordinator || 'Name not recorded'}</dd></div>
          <div><dt>Decision date</dt><dd>{date(request.decision.at)}</dd></div>
          <div><dt>Response</dt><dd>{request.decision.note || 'No response note was provided.'}</dd></div>
        </>}
      </dl>
      <h4>Current course status</h4>
      {request.courses.length > 0 ? <ul className="ehr-course-statuses">{request.courses.map((course, index) =>
        <li key={`${course.code}-${index}`}><b>{course.code}</b><Badge status={course.status || 'Not applicable'} /></li>)}</ul> : <p>No course details were recorded.</p>}
      {request.financialRecords.length > 0 && <><h4>Settlement records</h4><ul className="ehr-financial-records">{request.financialRecords.map(record => <li key={record.id}>
        <b>{record.courses.join(', ') || 'Request charge'}</b><Badge status={record.status} />
        <span>{money(record.amount, record.currency)} · {record.settlementOption === 'next-installment' ? 'Next installment' : record.settlementOption === 'pay-now' ? 'Pay now' : 'Payment option not chosen'}</span>
        {record.reference && <small>Reference: {record.reference}</small>}
      </li>)}</ul></>}
      <h4>History</h4><ol className="ehr-timeline">{request.history.map((entry, index) => <li key={`${entry.kind}-${entry.recordId || ''}-${index}`}>
        <div><Badge status={entry.status} /><time>{date(entry.at)}</time></div>
        {entry.kind === 'decision' && <b>Coordinator decision{entry.actor ? ` · ${entry.actor}` : ''}</b>}
        {entry.kind === 'submission' && entry.actor && <b>Submitted by {entry.actor}</b>}
        {entry.courses.length > 0 && <span>{entry.courses.join(', ')}</span>}
        {entry.note && <p>{entry.note}</p>}
      </li>)}</ol>
    </>}
  </section>;
}

export default function ExtraHoursRequestHistoryPage({ base, token }) {
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [status, setStatus] = useState('');
  const [decision, setDecision] = useState('');
  const { loading, error, data } = useHistory(base, token, 'history', reload);
  const requests = data?.requests || [];
  const visible = requests.filter(request => (!status || request.currentStatuses.includes(status)) && (!decision || request.decision.status === decision));
  return <section className="ehr-page">
    <div className="feature-view-head"><div><div className="breadcrumb">University services › Extra hours</div><h1>Extra-hours request history</h1>
      <p>View Coordinator decisions and the status of each course payment.</p></div>
      <button type="button" className="quiet-button" disabled={loading} onClick={() => { setSelectedId(null); setReload(value => value + 1); }}>Refresh</button></div>
    {loading ? <p className="wallet-loading" role="status">Loading extra-hours requests…</p> : error ? <div className="notice error-notice" role="alert"><div><p>{error}</p><button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div></div> : <>
      <div className="ehr-filters">
        <label>Coordinator decision<select value={decision} onChange={event => { setDecision(event.target.value); setSelectedId(null); }}><option value="">All decisions</option>{Object.entries(DECISIONS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <label>Payment status<select value={status} onChange={event => { setStatus(event.target.value); setSelectedId(null); }}><option value="">All statuses</option>{STATUSES.map(value => <option key={value}>{value}</option>)}</select></label>
      </div><p className="ehr-count" role="status">Showing {visible.length} of {requests.length} requests</p>
      {!visible.length && <div className="ehr-empty"><b>{requests.length ? 'No requests match these filters' : 'No extra-hours requests yet'}</b><p>Your accessible requests and their history will appear here.</p>
        {requests.length > 0 && <ClearButton type="button" className="quiet-button" onClear={() => { setStatus(''); setDecision(''); }}>Clear</ClearButton>}</div>}
      <div className="ehr-list">{visible.map(request => <article className="ehr-card" key={request.id}>
        <header><div><h2>{[request.term?.season, request.term?.academicYear].filter(Boolean).join(' ') || 'Extra-hours request'}</h2><p>{request.student.name || 'Student'}{request.student.studentId ? ` · ${request.student.studentId}` : ''}</p></div><Badge status={DECISIONS[request.decision.status] || request.decision.status} /></header>
        <p>{request.courses.map(course => course.code).join(' · ')}</p><div className="ehr-current">{request.currentStatuses.length ? request.currentStatuses.map(value => <Badge key={value} status={value} />) : <span>Settlement not applicable</span>}</div>
        <p className="ehr-meta">Request {request.id} · Submitted {date(request.submittedAt)}</p>
        <button type="button" className="quiet-button" aria-expanded={selectedId === request.id} onClick={() => setSelectedId(selectedId === request.id ? null : request.id)}>{selectedId === request.id ? 'Close history' : 'View history'}</button>
        {selectedId === request.id && <ExtraHoursRequestTimeline key={request.id} base={base} token={token} requestId={request.id} />}
      </article>)}</div>
    </>}
  </section>;
}

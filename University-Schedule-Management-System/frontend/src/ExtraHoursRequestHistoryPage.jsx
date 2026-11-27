import { Directory, Loading, PageHead, initialsOf, markOf, useEnhanced } from './Enhanced.jsx';
import { Icon } from './CourseHubParts.jsx';
import { AcError } from './AcademicParts.jsx';
import './slot-change.css';
import './finance.css';
import ClearButton from './ClearButton.jsx';
import SearchBar from './SearchBar.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
import './ExtraHoursRequestHistoryPage.css';

export const STATUSES = ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'];
export const DECISIONS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn', cancelled: 'Cancelled' };
export const dateTime = value => value && Number.isFinite(new Date(value).getTime())
  ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(value)) : 'Date not recorded';
const money = (amount, currency = 'EGP') => amount == null ? 'Amount not recorded'
  : new Intl.NumberFormat('en-EG', { style: 'currency', currency }).format(amount);
export const tone = status => ({ Paid: 'paid', Approved: 'paid', Failed: 'failed', Rejected: 'failed', Refunded: 'refunded',
  Pending: 'awaiting', 'Deferred to Next Installment': 'deferred', 'Awaiting Payment Choice': 'awaiting' }[status] || 'neutral');
export const TONES = { paid: 'green', failed: 'red', refunded: 'blue', awaiting: 'amber', deferred: 'orange' };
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

// showHistory = false hides the step-by-step "History" list (coordinators see the decision, course
// statuses and settlement records only).
export function ExtraHoursRequestTimeline({ base, token, requestId, onError, showHistory = true }) {
  const enhanced = useEnhanced();
  const [reload, setReload] = useState(0);
  const { loading, error, data } = useHistory(base, token, `${requestId}/history`, reload);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => { if (error && !enhanced) onErrorRef.current?.(error); }, [error, enhanced]);
  const request = data?.request;
  if (enhanced) {
    const decided = request && ['approved', 'rejected'].includes(request.decision.status);
    const decisionTone = request && (TONES[tone(DECISIONS[request.decision.status])] || 'neutral');
    const Status = ({ value }) => <span className={`fx-badge is-${TONES[tone(value)] || 'neutral'}`}>{value}</span>;
    return <section className="fx-history" aria-label="Status and decision history">
      <header className="fx-history-head"><h3>Status and decision history</h3></header>
      {loading && <Loading rows={3} label="Loading request history…"/>}
      {error && <AcError onRetry={() => setReload(value => value + 1)}>{error}</AcError>}
      {request && <>
        <section><h4>Coordinator decision</h4><div className={`sc-response is-${decisionTone}`}>
          {decided && <header><span aria-hidden="true">{initialsOf(request.decision.coordinator || 'Coordinator')}</span><div><b>{request.decision.coordinator || 'Name not recorded'}</b><small>{dateTime(request.decision.at)}</small></div></header>}
          <div><Status value={DECISIONS[request.decision.status] || request.decision.status}/></div>
          {decided && <p>{request.decision.note || 'No response note was provided.'}</p>}
        </div></section>
        <section><h4>Current course status</h4>{request.courses.length > 0 ? <ul className="fx-rows">{request.courses.map((course, index) => <li key={`${course.code}-${index}`}><b>{course.code}</b><Status value={course.status || 'Not applicable'}/></li>)}</ul> : <p className="muted">No course details were recorded.</p>}</section>
        {request.financialRecords.length > 0 && <section><h4>Settlement records</h4><ul className="fx-rows">{request.financialRecords.map(record => <li key={record.id}>
          <div><b>{record.courses.join(', ') || 'Request charge'}</b><small>{money(record.amount, record.currency)} · {record.settlementOption === 'next-installment' ? 'Next installment' : record.settlementOption === 'pay-now' ? 'Pay now' : 'Payment option not chosen'}</small>{record.reference && <small>Reference: {record.reference}</small>}</div>
          <Status value={record.status}/>
        </li>)}</ul></section>}
        {showHistory && <section><h4>History</h4><ol className="fx-steps">{request.history.map((entry, index) => <li className={`is-${TONES[tone(entry.status)] || 'neutral'}`} key={`${entry.kind}-${entry.recordId || ''}-${index}`}>
          <div><Status value={entry.status}/><time>{dateTime(entry.at)}</time></div>
          {entry.kind === 'decision' && <b>Coordinator decision{entry.actor ? ` · ${entry.actor}` : ''}</b>}
          {entry.kind === 'submission' && entry.actor && <b>Submitted by {entry.actor}</b>}
          {entry.courses.length > 0 && <span>{entry.courses.join(', ')}</span>}
          {entry.note && <p>{entry.note}</p>}
        </li>)}</ol></section>}
      </>}
    </section>;
  }
  return <section className="ehr-detail" aria-label="Status and decision history">
    <header><h3>Status and decision history</h3><button type="button" className="quiet-button" disabled={loading} onClick={() => setReload(value => value + 1)}>Refresh history</button></header>
    {loading && <Loading rows={3} label="Loading request history…"><p role="status">Loading request history…</p></Loading>}
    {error && <div className="eh-history-retry" role={onError ? undefined : 'alert'}>{!onError && <p>{error}</p>}<button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {request && <>
      <dl className="ehr-decision">
        <div><dt>Coordinator decision</dt><dd>{DECISIONS[request.decision.status] || request.decision.status}</dd></div>
        {['approved', 'rejected'].includes(request.decision.status) && <>
          <div><dt>Coordinator</dt><dd>{request.decision.coordinator || 'Name not recorded'}</dd></div>
          <div><dt>Decision date</dt><dd>{dateTime(request.decision.at)}</dd></div>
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
      {showHistory && <><h4>History</h4><ol className="ehr-timeline">{request.history.map((entry, index) => <li key={`${entry.kind}-${entry.recordId || ''}-${index}`}>
        <div><Badge status={entry.status} /><time>{dateTime(entry.at)}</time></div>
        {entry.kind === 'decision' && <b>Coordinator decision{entry.actor ? ` · ${entry.actor}` : ''}</b>}
        {entry.kind === 'submission' && entry.actor && <b>Submitted by {entry.actor}</b>}
        {entry.courses.length > 0 && <span>{entry.courses.join(', ')}</span>}
        {entry.note && <p>{entry.note}</p>}
      </li>)}</ol></>}
    </>}
  </section>;
}

function WithdrawConfirmation({ request, onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const modal = ref.current;
    modal.showModal();
    modal.querySelector('[data-cancel]')?.focus();
    return () => { modal.close(); if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus(); };
  }, []);
  return createPortal(<dialog ref={ref} className="sign-out-dialog ehr-withdraw-confirmation" aria-labelledby="ehr-withdraw-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}>
    <button type="button" className="sign-out-close" aria-label="Close withdrawal confirmation" onClick={onCancel}>&times;</button>
    <h2 id="ehr-withdraw-title">Withdraw this request?</h2>
    <p>Withdraw the pending extra-hours request for <strong>{request.student.name || request.student.studentId || 'this student'}</strong>?
      {' '}It will no longer be considered for approval.</p>
    <div className="sign-out-actions"><button type="button" className="secondary-button" data-cancel onClick={onCancel}>No</button>
      <button type="button" className="primary-button" onClick={onConfirm}>Yes, withdraw</button></div>
  </dialog>, document.body);
}

export default function ExtraHoursRequestHistoryPage({ base, token, role, studentCode = '' }) {
  const enhanced = useEnhanced();
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [decision, setDecision] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null);
  const [toast, setToast] = useState(null);
  const submitting = useRef(false);
  const toastId = useRef(0);
  const notify = useCallback((kind, message) => setToast({ kind, message, id: ++toastId.current }), []);
  const { loading, error, data } = useHistory(base, token, 'history', reload);
  useEffect(() => { if (error && !enhanced) notify('error', error); }, [error, enhanced, notify]);
  // A student chosen in the hub scopes the history to that student.
  const requests = (data?.requests || []).filter(request => !studentCode || String(request.student?.studentId) === String(studentCode));
  const searchTerm = query.trim().toLowerCase();
  const visible = requests.filter(request => {
    const searchable = [
      request.student?.name,
      request.student?.studentId,
      request.id,
      request.term?.season,
      request.term?.academicYear,
      ...(request.courses || []).map(course => course.code),
      ...(request.currentStatuses || []),
      DECISIONS[request.decision?.status] || request.decision?.status
    ].join(' ').toLowerCase();
    return (!searchTerm || searchable.includes(searchTerm))
      && (!status || request.currentStatuses.includes(status))
      && (!decision || request.decision.status === decision);
  });
  const clearFilters = () => { setQuery(''); setStatus(''); setDecision(''); setSelectedId(null); };
  const activeFilterCount = Number(Boolean(searchTerm)) + Number(Boolean(status)) + Number(Boolean(decision));
  async function withdraw(request) {
    if (submitting.current) return;
    submitting.current = true;
    setConfirmation(null);
    setWithdrawing(request.id);
    setToast(null);
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/advisors/students/${encodeURIComponent(request.student.studentId)}/sprint2/requests/${encodeURIComponent(request.id)}/withdraw`, {
        method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const body = await response.json();
      if (!response.ok) {
        if (response.status === 409) { setSelectedId(null); setReload(value => value + 1); }
        throw Error(body.message || 'Could not withdraw this request. Please try again.');
      }
      setSelectedId(null);
      setReload(value => value + 1);
      notify('success', 'Extra-hours request withdrawn successfully.');
    } catch (err) {
      notify('error', err.message || 'Could not withdraw this request. Please try again.');
    } finally {
      submitting.current = false;
      setWithdrawing(null);
    }
  }
  if (enhanced) {
    const open = visible.find(request => request.id === selectedId);
    const own = role === 'advising-student'; // the student's own requests are named by term
    const termOf = request => [request.term?.season, request.term?.academicYear].filter(Boolean).join(' ') || 'Extra-hours request';
    const studentOf = request => `${request.student.name || 'Student'}${request.student.studentId ? ` · ${request.student.studentId}` : ''}`;
    const coursesOf = request => request.courses.map(course => course.code).join(' · ') || 'Course details unavailable';
    const settlementOf = request => request.currentStatuses.length ? request.currentStatuses.join(' · ') : request.decision.status === 'pending' ? 'Awaiting coordinator decision' : 'Payment not required';
    const decisionOf = request => DECISIONS[request.decision.status] || request.decision.status;
    return <section className="eh-page ehr-page">
      <SearchBar value={query} onChange={value => { setQuery(value); setSelectedId(null); }} ariaLabel="Search extra-hours requests" placeholder="Search by student, ID, request, term or course" activeCount={activeFilterCount} filterTitle="Filter request history">
        <label className="form-field"><span>Coordinator decision</span><select data-native-select value={decision} onChange={event => { setDecision(event.target.value); setSelectedId(null); }}><option value="">All decisions</option>{Object.entries(DECISIONS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <label className="form-field"><span>Payment status</span><select data-native-select value={status} onChange={event => { setStatus(event.target.value); setSelectedId(null); }}><option value="">All payment statuses</option>{STATUSES.map(value => <option key={value}>{value}</option>)}</select></label>
        <ClearButton className="secondary-button" disabled={!activeFilterCount} onClear={clearFilters}>Clear</ClearButton>
      </SearchBar>
      {error ? <AcError title="Could not load request history" onRetry={() => setReload(value => value + 1)}>{error}</AcError> : <Directory className="fx-list" label="Extra-hours requests" head="Extra-hours requests" note={loading ? 'Loading…' : `Showing ${visible.length} of ${requests.length} requests`} loading={loading} loadingLabel="Loading extra-hours requests…"
        empty={requests.length ? 'No requests match these filters.' : 'No extra-hours requests yet. Your accessible requests and their history will appear here.'}
        columns={[own ? 'Term' : 'Student', ...(own ? [] : ['Student ID', 'Term']), 'Courses', 'Payment', 'Submitted', 'Decision']} template={own ? 'minmax(200px, 1.2fr) minmax(160px, 1fr) minmax(170px, 1fr) minmax(160px, 1fr) minmax(110px, .6fr)' : 'minmax(200px, 1.3fr) minmax(110px, .7fr) minmax(130px, .8fr) minmax(110px, .7fr) minmax(150px, .9fr) minmax(150px, .9fr) minmax(100px, .5fr)'}
        rows={visible.map(request => ({ id: request.id, name: own ? termOf(request) : request.student.name || 'Student', mark: own ? markOf(termOf(request)) : undefined, sub: own ? coursesOf(request) : `${request.student.studentId || ''} · ${termOf(request)}`, cells: [...(own ? [] : [request.student.studentId || '—', termOf(request)]), coursesOf(request), settlementOf(request), dateTime(request.submittedAt)], badge: [decisionOf(request), TONES[tone(decisionOf(request))]] }))}
        selectedId={selectedId} onSelect={row => setSelectedId(selectedId === row.id ? null : row.id)} detailLabel="Extra-hours request"
        detail={open && <div className="sc-details" key={open.id}>
          <header className="sc-hero"><span className="sc-mark" aria-hidden="true">{own ? markOf(termOf(open)) : initialsOf(open.student.name)}</span><div><span>EXTRA-HOURS REQUEST</span><h2>{own ? termOf(open) : open.student.name || 'Student'}</h2><p>{own ? studentOf(open) : `${open.student.studentId || ''} · ${termOf(open)}`}</p></div>
            <button type="button" className="frd-close" aria-label="Close details" onClick={() => setSelectedId(null)}><Icon name="close" size={20}/></button></header>
          <div className="sc-details-body">
            <dl className="sc-facts">
              <div className={`is-status is-${TONES[tone(decisionOf(open))] || 'neutral'}`}><dt>Decision</dt><dd><i aria-hidden="true"/>{decisionOf(open)}</dd></div>
              <div><dt>Payment</dt><dd>{settlementOf(open)}</dd></div>
              <div><dt>Submitted</dt><dd>{dateTime(open.submittedAt)}</dd></div>
              <div><dt>Request reference</dt><dd className="fx-ref">{open.id}</dd></div>
            </dl>
            <section className="sc-block"><h3>Courses</h3>{open.courses.length ? <div className="fx-chips">{open.courses.map((course, index) => <span key={index}>{course.code}</span>)}</div> : <p className="muted">Course details unavailable</p>}</section>
            <ExtraHoursRequestTimeline key={open.id} base={base} token={token} requestId={open.id} showHistory={role !== 'coordinator'}/>
          </div>
          {role === 'advisor' && open.decision.status === 'pending' && <div className="sc-details-foot"><button type="button" className="sc-withdraw" disabled={Boolean(withdrawing) || !open.student.studentId} onClick={() => { setToast(null); setConfirmation(open); }}><Icon name="undo" size={18}/>{withdrawing === open.id ? 'Withdrawing…' : 'Withdraw request'}</button></div>}
        </div>}/>}
      {confirmation && <WithdrawConfirmation request={confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => withdraw(confirmation)}/>}
      {toast?.kind === 'success' && <LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss withdrawal notification" onDismiss={() => setToast(null)}/>}
      {toast?.kind === 'error' && <ErrorToast key={toast.id} message={toast.message} onDismiss={() => setToast(null)}/>}
    </section>;
  }

  return <section className="ehr-page">
    {enhanced ? <PageHead actions={<button type="button" className="secondary-button" disabled={loading || Boolean(withdrawing)} onClick={() => { setSelectedId(null); setReload(value => value + 1); }}>Refresh</button>}/> : <div className="feature-view-head"><div><div className="breadcrumb">University services › Extra hours</div><h1>Extra-hours request history</h1>
      </div>
      <button type="button" className="quiet-button" disabled={loading || Boolean(withdrawing)} onClick={() => { setSelectedId(null); setReload(value => value + 1); }}>Refresh</button></div>}
    {loading ? <Loading label="Loading extra-hours requests…"><p className="wallet-loading" role="status">Loading extra-hours requests…</p></Loading> : error ? <div className="ehr-empty"><b>Could not load request history</b><p>Please try again to reload your requests.</p><button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div> : <>
      <div className="ehr-filter-card">
        <div className="ehr-filter-heading"><h2>Extra-hours requests</h2>
        </div>
        <SearchBar value={query} onChange={value => { setQuery(value); setSelectedId(null); }} ariaLabel="Search extra-hours requests" placeholder="Search by student, ID, request, term or course" activeCount={activeFilterCount} filterTitle="Filter request history">
          <label className="catalogue-field"><span>Coordinator decision</span><select data-native-select value={decision} onChange={event => { setDecision(event.target.value); setSelectedId(null); }}><option value="">All decisions</option>{Object.entries(DECISIONS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
          <label className="catalogue-field"><span>Payment status</span><select data-native-select value={status} onChange={event => { setStatus(event.target.value); setSelectedId(null); }}><option value="">All statuses</option>{STATUSES.map(value => <option key={value}>{value}</option>)}</select></label>
          <ClearButton className="secondary-button catalogue-clear" disabled={!activeFilterCount} onClear={clearFilters}>Clear</ClearButton>
        </SearchBar>
      </div><p className="ehr-count" role="status">Showing {visible.length} of {requests.length} requests</p>
      {!visible.length && <div className="ehr-empty"><b>{requests.length ? 'No requests match these filters' : 'No extra-hours requests yet'}</b><p>Your accessible requests and their history will appear here.</p>
        {requests.length > 0 && <ClearButton type="button" className="quiet-button" onClear={clearFilters}>Clear</ClearButton>}</div>}
      <div className="ehr-list">{visible.map(request => <article className="ehr-card" key={request.id}>
        <header><div><h2>{[request.term?.season, request.term?.academicYear].filter(Boolean).join(' ') || 'Extra-hours request'}</h2><p>{request.student.name || 'Student'}{request.student.studentId ? ` · ${request.student.studentId}` : ''}</p></div><Badge status={DECISIONS[request.decision.status] || request.decision.status} /></header>
        <div className="ehr-card-overview"><p className="ehr-request-courses">{request.courses.map(course => course.code).join(' · ') || 'Course details unavailable'}</p>
          <div className="ehr-current">{request.currentStatuses.length ? request.currentStatuses.map(value => <Badge key={value} status={value} />) : <span className="ehr-settlement-empty">{request.decision.status === 'pending' ? 'Awaiting coordinator decision' : 'Payment not required'}</span>}</div>
        </div>
        <footer className="ehr-card-footer"><p className="ehr-meta">Submitted {dateTime(request.submittedAt)}</p>
          <div className="ehr-card-actions">
            {role === 'advisor' && request.decision.status === 'pending' && <button type="button" className="quiet-button ehr-withdraw-button" disabled={Boolean(withdrawing) || !request.student.studentId} onClick={() => { setToast(null); setConfirmation(request); }}>
              {withdrawing === request.id ? 'Withdrawing…' : 'Withdraw request'}</button>}
            <button type="button" className="quiet-button ehr-history-toggle" aria-expanded={selectedId === request.id} aria-controls={`ehr-history-${request.id}`} onClick={() => setSelectedId(selectedId === request.id ? null : request.id)}>
              {selectedId === request.id ? 'Hide history' : 'Show history'}<span className={`advising-filter-chevron${selectedId === request.id ? ' is-open' : ''}`} aria-hidden="true" /></button>
          </div>
        </footer>
        <div id={`ehr-history-${request.id}`} hidden={selectedId !== request.id}>
          {selectedId === request.id && <><p className="ehr-request-reference">Request reference: {request.id}</p><ExtraHoursRequestTimeline key={request.id} base={base} token={token} requestId={request.id} onError={message => notify('error', message)} showHistory={role !== 'coordinator'} /></>}
        </div>
      </article>)}</div>
    </>}
    {confirmation && <WithdrawConfirmation request={confirmation} onCancel={() => setConfirmation(null)} onConfirm={() => withdraw(confirmation)} />}
    {toast?.kind === 'success' && <LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss withdrawal notification" onDismiss={() => setToast(null)} />}
    {toast?.kind === 'error' && <ErrorToast key={toast.id} message={toast.message} onDismiss={() => setToast(null)} />}
  </section>;
}

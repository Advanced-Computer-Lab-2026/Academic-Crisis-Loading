import { useEffect, useRef, useState } from 'react';
import './advising-slot-change-requests.css';
import './removal-requests-ui.css';

// Req 65-69, ONE page: the list of mandatory-course removal requests (65), a search box (66),
// filters for advisor, request status and submission date (67), a details panel (68), and for a
// pending request the Coordinator's decision: approve or reject (69). A response note is optional
// when approving and required when rejecting.
const STATUSES = ['pending', 'approved', 'rejected'];
const REASON_LABELS = {
  'first-makeup': 'First makeup eligibility (incorrect mandatory designation)',
  'second-makeup': 'Second makeup eligibility (incorrect mandatory designation)',
  'deferral-157-hours': 'Deferral: completed more than 157 credit hours',
  'deferral-restricted-courses': 'Deferral: restricted CS, Math or Physics courses in the same term'
};
const cap = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);
const reasonLabel = (type) => REASON_LABELS[type] || (type ? cap(String(type).replace(/-/g, ' ')) : '—');
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const NO_DETAIL = { loading: false, error: '', data: null, notice: '' };

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can use mandatory-course removal requests.';
  if (status === 404) return 'That removal request could not be found. It may have been withdrawn.';
  return message || 'Please try again.';
}

function Row({ label, children }) {
  return (
    <div className={`rr-row${label.toLowerCase().includes('explanation') || label.toLowerCase() === 'note' ? ' rr-row-wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

// Req 69: approve (note optional), or reject (note required).
function DecisionForm({ onDecide, onConfirm, onNotify, onClose }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(decision) {
    const trimmed = note.trim();
    if (decision === 'rejected' && !trimmed) {
      setError('Write a response note first, so the advisor knows why you rejected it.');
      return;
    }
    const question =
      decision === 'approved'
        ? 'Approve this request? The course is removed from the mandatory list and from any unprocessed draft schedule.'
        : 'Reject this request? The course stays mandatory.';
    onConfirm(question, async () => {
      setBusy(true);
      setError('');
      const result = await onDecide(decision, trimmed);
      if (!result.ok) {
        setError(result.message);
        onNotify('error', result.message);
      } else {
        onNotify('success', decision === 'approved' ? 'Request approved successfully.' : 'Request rejected successfully.');
        onClose();
      }
      setBusy(false);
    });
  }

  return (
    <div className="dx-decision">
      <h4>Your decision</h4>
      <label className="form-field">
        <span>Response note (required only when rejecting)</span>
        <textarea
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            if (error) setError('');
          }}
          placeholder="If you reject, tell the advisor why"
        />
      </label>

      {error && <p className="dx-error">{error}</p>}
      <div className="gp-actions">
        <button type="button" className="action-submit" disabled={busy} onClick={() => submit('approved')}>
          {busy ? 'Please wait…' : 'Approve'}
        </button>
        <button type="button" className="action-submit danger-button" disabled={busy} onClick={() => submit('rejected')}>
          Reject
        </button>
      </div>
    </div>
  );
}

function Details({ state, onClose, onDecide, onConfirm, onNotify }) {
  const d = state.data;
  const dialogRef = useRef(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('button')?.focus();
    return () => { document.body.style.overflow = previousOverflow; previousFocus?.focus?.(); };
  }, []);
  function handleKeyDown(event) {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    if (event.key === 'Tab') {
      const elements = [...dialogRef.current.querySelectorAll('button:not(:disabled), textarea, input, select, [tabindex="0"]')];
      const first = elements[0], last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }
  return <div className="rr-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section ref={dialogRef} className="rr-detail" role="dialog" aria-modal="true" aria-labelledby="rr-detail-title" onKeyDown={handleKeyDown}>
      <header className="rr-detail-head">
        <div><span>MANDATORY-COURSE REMOVAL</span><h2 id="rr-detail-title">Request details</h2>
          {d && <p>{[d.course.code, d.course.name].filter(Boolean).join(' · ')}</p>}
        </div>
        <button type="button" className="rr-modal-x" aria-label="Close request details" onClick={onClose}>&times;</button>
      </header>
      <div className="rr-detail-content">
        {state.loading && <div className="gp-loading"><span className="transcript-spinner" /> Loading details...</div>}
        {state.error && <p className="rr-error" role="alert">{state.error}</p>}
        {state.notice && <p className="notice success-notice" role="status">{state.notice}</p>}
        {d && <>
          <div className="rr-detail-status"><span className={'pill ' + d.status}>{cap(d.status)}</span><span>{d.student.name} · {d.student.studentId}</span></div>
          <section className="rr-detail-section"><h4>Mandatory course</h4><dl>
            <Row label="Course"><b>{d.course.code}</b> {d.course.name}</Row>
            <Row label="Credit hours">{d.course.creditHours}</Row>
            <Row label="Course status">{d.course.status ? cap(d.course.status) : null}</Row>
          </dl></section>
          <section className="rr-detail-section"><h4>Request</h4><dl>
            <Row label="Submitted">{formatDate(d.submittedAt)}</Row>
            <Row label="Reason type">{reasonLabel(d.reasonType)}</Row>
            <Row label="Advisor’s explanation">{d.reason}</Row>
          </dl></section>
          <section className="rr-detail-section"><h4>Student</h4><dl>
            <Row label="Name">{d.student.name}</Row><Row label="Student ID">{d.student.studentId}</Row>
            <Row label="GUC email">{d.student.email}</Row><Row label="Major">{d.student.major}</Row>
            <Row label="Completed hours">{d.student.completedHours}</Row><Row label="GPA">{d.student.gpa}</Row>
            <Row label="Academic standing">{d.student.academicStanding}</Row>
          </dl></section>
          <section className="rr-detail-section"><h4>Advisor</h4><dl>
            <Row label="Name">{d.advisor.name}</Row><Row label="GUC email">{d.advisor.email}</Row>
          </dl></section>
          {d.decision && <section className="rr-detail-section"><h4>Decision</h4><dl>
            <Row label="Decided">{formatDate(d.decision.decidedAt)}</Row>
            <Row label="Decided by">{d.decision.decidedBy?.name}</Row><Row label="Note">{d.decision.note}</Row>
          </dl></section>}
          {d.status === 'pending' && <DecisionForm key={d.id} onDecide={onDecide} onConfirm={onConfirm} onNotify={onNotify} onClose={onClose} />}
        </>}
      </div>
    </section>
  </div>;
}

const EMPTY = { status: '', advisor: '', submittedAt: '' };

export default function RemovalRequestsPage({ base, token, initialSelection = null }) {
  const [filters, setFilters] = useState(EMPTY);
  const [text, setText] = useState(initialSelection?.studentCode || '');
  const [studentScope, setStudentScope] = useState(initialSelection?.studentId || '');
  const [data, setData] = useState(null);
  const [advisors, setAdvisors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(NO_DETAIL);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [toast, setToast] = useState(null);
  const latest = useRef(0); // ignore list answers that arrive after a newer request
  const latestDetail = useRef(0);
  const searchTimer = useRef(null);
  const toastTimer = useRef(null);

  const root = `${base.replace(/\/$/, '')}/api/coordinator/mandatory-course-removal-requests`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  function notify(kind, message) {
    window.clearTimeout(toastTimer.current);
    setToast({ kind, message });
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  }

  function askConfirmation(message, action) {
    setConfirmation({ message, action });
  }

  function closeDetails() {
    latestDetail.current++;
    setSelectedId(null);
    setDetail(NO_DETAIL);
  }

  async function load(url) {
    const ticket = ++latest.current;
    setBusy(true);
    setError('');
    closeDetails();
    try {
      const response = await fetch(url, { headers });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latest.current) return;
      if (!response.ok) {
        setData(null);
        setError(friendlyError(response.status, body.message));
      } else {
        setData(body);
        if (Array.isArray(body.advisors)) setAdvisors(body.advisors);
      }
    } catch {
      if (ticket === latest.current) {
        setData(null);
        setError('We could not reach the server. Check your connection and try again.');
      }
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  // `keep` is a message to keep showing after the reload (for example "already decided").
  async function loadDetails(id, keep = '') {
    const ticket = ++latestDetail.current;
    setSelectedId(id);
    setDetail({ ...NO_DETAIL, loading: true });
    try {
      const response = await fetch(`${root}/${id}`, { headers });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latestDetail.current) return;
      if (!response.ok) setDetail({ ...NO_DETAIL, error: friendlyError(response.status, body.message) });
      else setDetail({ ...NO_DETAIL, data: body, error: keep });
    } catch {
      if (ticket === latestDetail.current) {
        setDetail({ ...NO_DETAIL, error: 'We could not reach the server. Check your connection and try again.' });
      }
    }
  }

  const openDetails = (id) => (id === selectedId ? closeDetails() : loadDetails(id));

  // Req 69. Returns { ok, message } for the form.
  async function decide(decision, note) {
    const id = selectedId;
    try {
      const response = await fetch(`${root}/${id}/decision`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = friendlyError(response.status, body.message);
        if (response.status === 409) loadDetails(id, message); // decided by someone else: show it as it is now
        return { ok: false, message };
      }
      latestDetail.current++;
      setDetail({ ...NO_DETAIL, data: body, notice: body.message });
      setData((current) =>
        current ? { ...current, requests: current.requests.map((r) => (r.id === id ? { ...r, status: body.status } : r)) } : current
      );
      return { ok: true };
    } catch {
      return { ok: false, message: 'We could not reach the server. Check your connection and try again.' };
    }
  }

  // One request carries the search text and every filter together.
  function run(nextText = text, nextFilters = filters) {
    const query = new URLSearchParams();
    if (studentScope && nextText === (initialSelection?.studentCode || '')) query.set('student', studentScope);
    if (nextText.trim()) query.set('q', nextText.trim());
    Object.entries(nextFilters).forEach(([key, value]) => {
      if (!value || key === 'submittedAt') return;
      query.set(key, value);
    });
    if (nextFilters.submittedAt) {
      query.set('submittedFrom', nextFilters.submittedAt);
      query.set('submittedTo', nextFilters.submittedAt);
    }
    const qs = query.toString();
    load(`${root}${qs ? `?${qs}` : ''}`);
  }

  // The page starts by listing every request (and fills the advisor dropdown).
  useEffect(() => {
    run();
    if (initialSelection?.requestId) loadDetails(initialSelection.requestId);
    return () => {
      latest.current++;
      latestDetail.current++;
      window.clearTimeout(searchTimer.current);
      window.clearTimeout(toastTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilter = (key) => (event) => { window.clearTimeout(searchTimer.current); const next = { ...filters, [key]: event.target.value }; setFilters(next); run(text, next); };
  const reset = () => {
    askConfirmation('Are you sure you want to clear all search filters?', () => {
      window.clearTimeout(searchTimer.current);
      setFilters(EMPTY);
      setText('');
      setStudentScope('');
      setError('');
      run('', EMPTY);
      notify('success', 'Search filters cleared.');
    });
  };

  const requests = data?.requests || [];

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Mandatory-course removal requests</div>
          <h1>Mandatory-course removal requests</h1>

        </div>
        <span className="status-chip">Available</span>
      </div>

      <form className="gp-form rr-filter-card" onSubmit={(event)=>{event.preventDefault();window.clearTimeout(searchTimer.current);run();}}>
        <div className="rr-search-line"><label className="form-field rr-search-field"><span>Search requests</span><input value={text} onChange={event=>{const value=event.target.value;setText(value);window.clearTimeout(searchTimer.current);searchTimer.current=window.setTimeout(()=>run(value),300);}} placeholder="Student ID, course code, advisor name or GUC email" /></label><button type="submit" className="action-submit rr-search-button" disabled={busy}>Search</button><button type="button" className="quiet-button advising-filter-toggle rr-filters-toggle" aria-expanded={filtersOpen} aria-controls="removal-request-filters" onClick={()=>setFiltersOpen(open=>!open)}>Filters <span className={`advising-filter-chevron${filtersOpen?' is-open':''}`} aria-hidden="true" /></button></div>
        {filtersOpen&&<div className="rr-filter-fields" id="removal-request-filters"><label className="form-field"><span>Request status</span><select value={filters.status} onChange={setFilter('status')}><option value="">All statuses</option>{STATUSES.map(status=><option key={status} value={status}>{cap(status)}</option>)}</select></label><label className="form-field"><span>Advisor</span><select value={filters.advisor} onChange={setFilter('advisor')}><option value="">All advisors</option>{advisors.map(advisor=><option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}</select></label><label className="form-field"><span>Submitted at</span><input type="date" value={filters.submittedAt} onChange={setFilter('submittedAt')} /></label><div className="rr-filter-actions"><button type="button" className="secondary-button rr-clear-button" disabled={busy} onClick={reset}>Clear</button></div></div>}
      </form>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>We couldn’t complete that request</b>
            <p>{error}</p>
          </div>
        </div>
      )}

      {busy && (
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading removal requests…
        </div>
      )}

      {!busy && data && requests.length === 0 && (
        <div className="gp-empty">{data.message || 'No mandatory-course removal requests found.'}</div>
      )}

      {!busy && requests.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {data.total} {data.total === 1 ? 'request' : 'requests'} · select a row to open its details
            </span>
          </div>
          <div className={`rr-layout ${selectedId ? 'has-detail' : ''}`}>
            <div className="data-table-wrap">
              <table className="data-table gp-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Course</th>
                    <th>Advisor</th>
                    <th>Status</th>
                    <th>Submitted</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr
                      key={request.id}
                      className={`gp-row ${selectedId === request.id ? 'open' : ''}`}
                      tabIndex={0}
                      aria-selected={selectedId === request.id}
                      onClick={() => openDetails(request.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          openDetails(request.id);
                        }
                      }}
                    >
                      <td>
                        {request.student.name || '—'}
                        <small>{request.student.studentId || '—'}</small>
                      </td>
                      <td>
                        {request.course.code || '—'}
                        <small>{request.course.name || ''}</small>
                      </td>
                      <td>
                        {request.advisor.name || '—'}
                        <small>{request.advisor.email || ''}</small>
                      </td>
                      <td>
                        <span className={`pill ${request.status}`}>{cap(request.status)}</span>
                      </td>
                      <td>{formatDate(request.submittedAt)}</td>
                      <td><button type="button" className="secondary-button rr-view-button" onClick={event=>{event.stopPropagation();loadDetails(request.id);}}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedId && <Details state={detail} onClose={closeDetails} onDecide={decide} onConfirm={askConfirmation} onNotify={notify} />}
          </div>
        </>
      )}
      {confirmation&&<div className="rr-confirm-backdrop"><section className="rr-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="rr-confirm-title"><button type="button" className="rr-confirm-x" aria-label="Close confirmation" onClick={()=>setConfirmation(null)}>&times;</button><span className="rr-confirm-kicker">CONFIRM ACTION</span><h2 id="rr-confirm-title">Are you sure?</h2><p>{confirmation.message}</p><div className="rr-confirm-actions"><button type="button" className="secondary-button" onClick={()=>setConfirmation(null)}>No</button><button type="button" className="action-submit" onClick={()=>{const action=confirmation.action;setConfirmation(null);action?.();}}>Yes</button></div></section></div>}
      {toast&&<div className={`rr-toast ${toast.kind}`} role={toast.kind==='error'?'alert':'status'}><span aria-hidden="true">{toast.kind==='error'?'!':<>&#10003;</>}</span><b>{toast.message}</b><button type="button" aria-label="Dismiss message" onClick={()=>setToast(null)}>&times;</button></div>}
    </section>
  );
}

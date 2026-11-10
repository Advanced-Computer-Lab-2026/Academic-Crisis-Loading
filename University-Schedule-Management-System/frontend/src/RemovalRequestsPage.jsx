import { useEffect, useRef, useState } from 'react';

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
    <div className="rr-row">
      <dt>{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

// Req 69: approve (note optional), or reject (note required).
function DecisionForm({ onDecide }) {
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
    if (!window.confirm(question)) return;
    setBusy(true);
    setError('');
    const result = await onDecide(decision, trimmed);
    if (!result.ok) setError(result.message);
    setBusy(false);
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
      <p className="dx-hint">
        Approving removes the course from the mandatory list and from any unprocessed draft schedule. Rejecting leaves it
        mandatory and needs a note.
      </p>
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

function Details({ state, onClose, onDecide }) {
  const d = state.data;
  return (
    <aside className="rr-detail" aria-label="Removal request details">
      <div className="rr-detail-head">
        <h3>Request details</h3>
        <button type="button" className="secondary-button" onClick={onClose}>
          Close
        </button>
      </div>
      {state.loading && (
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading details…
        </div>
      )}
      {state.error && <p className="rr-error">{state.error}</p>}
      {state.notice && (
        <div className="notice success-notice" role="status">
          <span className="notice-icon">✓</span>
          <div>{state.notice}</div>
        </div>
      )}
      {d && (
        <>
          <span className={`pill ${d.status}`}>{cap(d.status)}</span>
          <dl>
            <h4>Mandatory course</h4>
            <Row label="Course">
              <b>{d.course.code}</b> {d.course.name}
            </Row>
            <Row label="Credit hours">{d.course.creditHours}</Row>
            <Row label="Course status">{d.course.status ? cap(d.course.status) : null}</Row>

            <h4>Request</h4>
            <Row label="Submitted">{formatDate(d.submittedAt)}</Row>
            <Row label="Reason type">{reasonLabel(d.reasonType)}</Row>
            <Row label="Advisor’s explanation">{d.reason}</Row>

            <h4>Student</h4>
            <Row label="Name">{d.student.name}</Row>
            <Row label="Student ID">{d.student.studentId}</Row>
            <Row label="GUC email">{d.student.email}</Row>
            <Row label="Major">{d.student.major}</Row>
            <Row label="Completed hours">{d.student.completedHours}</Row>
            <Row label="GPA">{d.student.gpa}</Row>
            <Row label="Academic standing">{d.student.academicStanding}</Row>

            <h4>Advisor</h4>
            <Row label="Name">{d.advisor.name}</Row>
            <Row label="GUC email">{d.advisor.email}</Row>

            {d.decision && (
              <>
                <h4>Decision</h4>
                <Row label="Decided">{formatDate(d.decision.decidedAt)}</Row>
                <Row label="Decided by">{d.decision.decidedBy?.name}</Row>
                <Row label="Note">{d.decision.note}</Row>
              </>
            )}
          </dl>
          {d.status === 'pending' && <DecisionForm key={d.id} onDecide={onDecide} />}
        </>
      )}
    </aside>
  );
}

const EMPTY = { status: '', advisor: '', submittedFrom: '', submittedTo: '' };

export default function RemovalRequestsPage({ base, token }) {
  const [filters, setFilters] = useState(EMPTY);
  const [text, setText] = useState('');
  const [data, setData] = useState(null);
  const [advisors, setAdvisors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(NO_DETAIL);
  const latest = useRef(0); // ignore list answers that arrive after a newer request
  const latestDetail = useRef(0);

  const root = `${base.replace(/\/$/, '')}/api/coordinator/mandatory-course-removal-requests`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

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
    if (nextFilters.submittedFrom && nextFilters.submittedTo && nextFilters.submittedFrom > nextFilters.submittedTo) {
      setError('“From” date must be on or before the “To” date.');
      return;
    }
    const query = new URLSearchParams();
    if (nextText.trim()) query.set('q', nextText.trim());
    Object.entries(nextFilters).forEach(([key, value]) => value && query.set(key, value));
    const qs = query.toString();
    load(`${root}${qs ? `?${qs}` : ''}`);
  }

  // The page starts by listing every request (and fills the advisor dropdown).
  useEffect(() => {
    run();
    return () => {
      latest.current++;
      latestDetail.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => {
    setFilters(EMPTY);
    setText('');
    run('', EMPTY);
  };

  const requests = data?.requests || [];

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Mandatory-course removal requests</div>
          <h1>Mandatory-course removal requests</h1>
          <p>
            Search by student ID, course code, advisor name or GUC email, narrow the list with the filters, then select a
            request to open its details. Approve it to remove the course from the mandatory list and any unprocessed draft
            schedule, or reject it (with a note) to leave the course mandatory.
          </p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <form
        className="gp-form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <label className="form-field rr-search-field">
          <span>Search</span>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Student ID, course code, advisor name or GUC email — e.g. 64-20456, COMM 401, Reda"
          />
        </label>
        <label className="form-field">
          <span>Request status</span>
          <select value={filters.status} onChange={setFilter('status')}>
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {cap(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Advisor</span>
          <select value={filters.advisor} onChange={setFilter('advisor')}>
            <option value="">All advisors</option>
            {advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Submitted from</span>
          <input type="date" value={filters.submittedFrom} onChange={setFilter('submittedFrom')} />
        </label>
        <label className="form-field">
          <span>Submitted to</span>
          <input type="date" value={filters.submittedTo} onChange={setFilter('submittedTo')} />
        </label>
        <div className="gp-actions">
          <button type="submit" className="action-submit" disabled={busy}>
            Apply
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={reset}>
            Reset
          </button>
        </div>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedId && <Details state={detail} onClose={closeDetails} onDecide={decide} />}
          </div>
        </>
      )}
    </section>
  );
}
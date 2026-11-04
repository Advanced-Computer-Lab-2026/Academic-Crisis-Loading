import { Fragment, useEffect, useRef, useState } from 'react';

// Req 65-68, ONE page: the list of mandatory-course removal requests (65), a search box (66),
// filters for advisor, request status and submission date (67), and a details panel that opens
// when a row is selected (68). Search and filters work together.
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

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can view mandatory-course removal requests.';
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

function Details({ state, onClose }) {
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
        </>
      )}
    </aside>
  );
}

export default function RemovalRequestsPage({ base, token }) {
  const emptyFilters = { status: '', advisor: '', submittedFrom: '', submittedTo: '' };
  const [filters, setFilters] = useState(emptyFilters);
  const [text, setText] = useState('');
  const [data, setData] = useState(null);
  const [advisors, setAdvisors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState({ loading: false, error: '', data: null });
  const latest = useRef(0); // ignore list answers that arrive after a newer request
  const latestDetail = useRef(0);

  const root = `${base.replace(/\/$/, '')}/api/coordinator/mandatory-course-removal-requests`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  function closeDetails() {
    latestDetail.current++;
    setSelectedId(null);
    setDetail({ loading: false, error: '', data: null });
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

  async function openDetails(id) {
    if (id === selectedId) return closeDetails();
    const ticket = ++latestDetail.current;
    setSelectedId(id);
    setDetail({ loading: true, error: '', data: null });
    try {
      const response = await fetch(`${root}/${id}`, { headers });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latestDetail.current) return;
      if (!response.ok) setDetail({ loading: false, error: friendlyError(response.status, body.message), data: null });
      else setDetail({ loading: false, error: '', data: body });
    } catch {
      if (ticket === latestDetail.current) {
        setDetail({ loading: false, error: 'We could not reach the server. Check your connection and try again.', data: null });
      }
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
    load(`${root}${query.size ? `?${query}` : ''}`);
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
    setFilters(emptyFilters);
    setText('');
    run('', emptyFilters);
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
            request to open its details.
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
                    <Fragment key={request.id}>
                      <tr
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
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {selectedId && <Details state={detail} onClose={closeDetails} />}
          </div>
        </>
      )}
    </section>
  );
}
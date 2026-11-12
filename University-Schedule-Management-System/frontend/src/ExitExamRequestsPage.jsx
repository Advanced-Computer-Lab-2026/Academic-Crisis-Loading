import { useEffect, useRef, useState } from 'react';

// Req 109, ONE page: the exit-exam requests (search by student ID, course code, advisor name or GUC
// email, and filter by status), and for a pending request the Coordinator's decision:
//   Approve: the course may be represented by an exit exam in the graduation plan.
//   Reject:  the advisor must place the course in a valid term before submitting the plan (note required).
const STATUSES = ['pending', 'approved', 'rejected'];
const cap = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can use exit-exam requests.';
  if (status === 404) return 'That exit-exam request could not be found.';
  return message || 'Please try again.';
}

function Row({ name, children }) {
  return (
    <div className="rr-row">
      <dt>{name}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

function DecisionForm({ onDecide }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(decision) {
    if (decision === 'rejected' && !note.trim()) {
      setError('Write a response note before rejecting, so the advisor knows why.');
      return;
    }
    const question =
      decision === 'approved'
        ? 'Approve this request? The course can then be represented by an exit exam in the graduation plan.'
        : 'Reject this request? The advisor must place the course in a valid term before submitting the plan.';
    if (!window.confirm(question)) return;
    setBusy(true);
    setError('');
    const result = await onDecide(decision, note.trim());
    if (!result.ok) setError(result.message);
    setBusy(false);
  }

  return (
    <div className="dx-decision">
      <h4>Your decision</h4>
      <label className="form-field">
        <span>Response note (required to reject)</span>
        <textarea
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Tell the advisor what you decided and why"
        />
      </label>
      <p className="dx-hint">
        Approving lets the course be represented by an exit exam in the graduation plan. Rejecting means the advisor must place the
        course in a valid term before submitting the plan.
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
    <aside className="rr-detail" aria-label="Exit-exam request details">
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
      {state.error && <p className="dx-error">{state.error}</p>}
      {state.notice && (
        <div className="notice success-notice" role="status">
          <span className="notice-icon">✓</span>
          <div>{state.notice}</div>
        </div>
      )}
      {d && (
        <>
          <span className={`pill ${d.status}`}>{cap(d.status)}</span>

          <h4>Course for the exit exam</h4>
          <dl>
            <Row name="Course">
              <b>{d.course.code}</b> {d.course.name}
            </Row>
            <Row name="Credit hours">{d.course.creditHours}</Row>
          </dl>

          <h4>Request</h4>
          <dl>
            <Row name="Submitted">{formatDateTime(d.submittedAt)}</Row>
            <Row name="Advisor’s explanation">{d.reason}</Row>
          </dl>

          <h4>Student</h4>
          <dl>
            <Row name="Name">{d.student.name}</Row>
            <Row name="Student ID">{d.student.studentId}</Row>
            <Row name="GUC email">{d.student.email}</Row>
            <Row name="Major">{d.student.major}</Row>
            <Row name="Completed hours">{d.student.completedHours}</Row>
            <Row name="GPA">{d.student.gpa}</Row>
            <Row name="Academic standing">{d.student.academicStanding}</Row>
          </dl>

          <h4>Requesting advisor</h4>
          <dl>
            <Row name="Name">{d.advisor.name}</Row>
            <Row name="GUC email">{d.advisor.email}</Row>
          </dl>

          {d.check && (
            <div className={`dx-hintbox ${d.check.courseIsFailed === false ? 'warn' : ''}`}>
              <b>
                {d.check.courseIsFailed === null
                  ? 'Failed courses are not available'
                  : d.check.courseIsFailed
                    ? 'This is one of the student’s failed courses'
                    : 'This is NOT one of the student’s failed courses'}
              </b>
              {d.check.failedCourses && (
                <small>
                  Failed courses on record ({d.check.failedCourses.length}): {d.check.failedCourses.join(', ') || 'none'}
                </small>
              )}
            </div>
          )}

          {d.decision && (
            <>
              <h4>Decision</h4>
              <dl>
                <Row name="Decided">{formatDateTime(d.decision.decidedAt)}</Row>
                <Row name="Decided by">{d.decision.decidedBy?.name}</Row>
                <Row name="Note">{d.decision.note}</Row>
              </dl>
            </>
          )}

          {d.status === 'pending' && <DecisionForm key={d.id} onDecide={onDecide} />}
        </>
      )}
    </aside>
  );
}

const EMPTY = { q: '', status: '' };
const NO_DETAIL = { loading: false, error: '', data: null, notice: '' };

export default function ExitExamRequestsPage({ base, token }) {
  const [filters, setFilters] = useState(EMPTY);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(NO_DETAIL);
  const latest = useRef(0);
  const latestDetail = useRef(0);

  const root = `${base.replace(/\/$/, '')}/api/coordinator/exit-exam-requests`;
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
      } else setData(body);
    } catch {
      if (ticket === latest.current) {
        setData(null);
        setError('We could not reach the server. Check your connection and try again.');
      }
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  // One request carries the search text and the status filter together.
  function run(next = filters) {
    const query = new URLSearchParams();
    if (next.q.trim()) query.set('q', next.q.trim());
    if (next.status) query.set('status', next.status);
    load(`${root}${query.size ? `?${query}` : ''}`);
  }

  // Like the student directory: no Apply button. The list updates as you type (short pause) or change the status.
  const first = useRef(true);
  useEffect(() => {
    const wait = first.current ? 0 : 250;
    first.current = false;
    const timer = setTimeout(() => run(filters), wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);
  useEffect(
    () => () => {
      latest.current++;
      latestDetail.current++;
    },
    []
  );

  // `keep` is a message to keep showing after the reload (for example "already decided").
  async function loadDetail(id, keep = '') {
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
      if (ticket === latestDetail.current) setDetail({ ...NO_DETAIL, error: 'We could not reach the server. Check your connection and try again.' });
    }
  }

  const select = (id) => (id === selectedId ? closeDetails() : loadDetail(id));

  // Req 109. Returns { ok, message } for the form.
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
        if (response.status === 409) loadDetail(id, message); // decided by someone else: show it as it is now, with the reason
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

  const requests = data?.requests || [];
  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => {
    setFilters(EMPTY);
  };

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Exit-exam requests</div>
          <h1>Exit-exam requests</h1>
          <p>
            An exit-exam request asks for a failed course to be represented by an exit exam in the student’s graduation plan.
            Approve it to allow that, or reject it so the advisor places the course in a valid term.
          </p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <form
        className="gp-form"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <div className="rr-search-field">
          <label className="student-search" style={{ margin: 0 }}>
            <span aria-hidden="true">⌕</span>
            <input
              aria-label="Search exit-exam requests"
              value={filters.q}
              onChange={setFilter('q')}
              placeholder="Search by student ID, course code, advisor name or GUC email — e.g. 64-12345, CSEN 401, Reda"
            />
          </label>
        </div>
        <label className="form-field">
          <span>Status</span>
          <select value={filters.status} onChange={setFilter('status')}>
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {cap(status)}
              </option>
            ))}
          </select>
        </label>
        <div className="gp-actions">
          <button type="button" className="secondary-button" onClick={reset}>
            Clear filters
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

      {busy && !data && (
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading exit-exam requests…
        </div>
      )}

      {data && requests.length === 0 && <div className="gp-empty">{data.message || 'There are no exit-exam requests yet.'}</div>}

      {requests.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {data.total} {data.total === 1 ? 'request' : 'requests'} · select a row to open it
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
                  {requests.map((r) => (
                    <tr
                      key={r.id}
                      className={`gp-row ${selectedId === r.id ? 'open' : ''}`}
                      tabIndex={0}
                      aria-selected={selectedId === r.id}
                      onClick={() => select(r.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          select(r.id);
                        }
                      }}
                    >
                      <td>
                        {r.student.name || '—'}
                        <small>{r.student.studentId || '—'}</small>
                      </td>
                      <td>
                        {r.course.code || '—'}
                        <small>{r.course.name || ''}</small>
                      </td>
                      <td>
                        {r.advisor.name || '—'}
                        <small>{r.advisor.email || ''}</small>
                      </td>
                      <td>
                        <span className={`pill ${r.status}`}>{cap(r.status)}</span>
                      </td>
                      <td>{formatDate(r.submittedAt)}</td>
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
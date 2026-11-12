import { useEffect, useRef, useState } from 'react';
import { ExtraHoursRequestTimeline } from './ExtraHoursRequestHistoryPage.jsx';

// Req 84-86, ONE page: every extra credit-hours request with its details (84), a search by student
// ID (85), and filters for the requesting advisor, Coordinator decision, settlement option and
// settlement status (86). Search and filters work together. Select a row to open the full request.
// Req 87: a PENDING request can be approved or rejected from its details. Approving opens it for the
// student to settle (nothing else changes); rejecting needs a response note.
const DECISION_LABELS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const OPTION_LABELS = { wallet: 'Wallet', 'next-installment': 'Next installment' };
const STATUS_LABELS = {
  'not-applicable': 'Not applicable',
  'awaiting-choice': 'Awaiting student choice',
  paid: 'Paid',
  deferred: 'Deferred'
};
const KIND_LABELS = { repeated: 'Repeated course', new: 'New course' };

const label = (map, value) => map[value] || (value ? String(value).replace(/-/g, ' ') : '—');
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
const money = (amount, currency = 'EGP') => `${currency} ${Number(amount ?? 0).toLocaleString('en-US')}`;

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can view extra-hours requests.';
  return message || 'Please try again.';
}

function decisionError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can approve or reject extra-hours requests.';
  if (status === 409) return `${message || 'This request has already been decided.'} Change a filter or clear the filters to refresh the list.`;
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

// Req 87: approve or reject a pending request. Approving re-checks the eligibility rules and the cost
// on the server; if they do not hold the request stays pending and the problems are listed here.
function DecisionPanel({ request: r, root, token, onDecided }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);

  async function decide(decision) {
    const text = note.trim();
    if (decision === 'rejected' && !text) {
      setError({ message: 'Write a response note to reject this request.' });
      return;
    }
    const question =
      decision === 'approved'
        ? `Approve this request? The student will be able to choose how to settle ${money(r.cost.total, r.cost.currency)}. No hours are added and the schedule is not changed.`
        : 'Reject this request? The student will not be charged and this cannot be undone.';
    if (!window.confirm(question)) return;

    setBusy(decision);
    setError(null);
    try {
      const response = await fetch(`${root}/${encodeURIComponent(r.id)}/decision`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ decision, note: text })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const problems = Array.isArray(body.problems) && body.problems.length ? body.problems : null;
        setError({
          message: problems
            ? 'This request cannot be approved. It stays pending, and you can reject it instead.'
            : decisionError(response.status, body.message),
          problems
        });
        return;
      }
      onDecided(body);
    } catch {
      setError({ message: 'We could not reach the server. Check your connection and try again.' });
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="eh-decide">
      <label className="form-field">
        <span>
          Response note<i className="required-mark">Required to reject</i>
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Explain your decision to the advisor and student"
        />
      </label>
      <p className="eh-decide-hint">
        Approving checks the eligibility rules and the cost again, then opens the request for the student to choose how to settle it. No hours are added and the schedule is not changed.
      </p>
      <div className="eh-decide-actions">
        <button type="button" className="action-submit" disabled={Boolean(busy)} onClick={() => decide('approved')}>
          {busy === 'approved' ? 'Approving…' : 'Approve request'}
        </button>
        <button type="button" className="action-submit danger-button" disabled={Boolean(busy)} onClick={() => decide('rejected')}>
          {busy === 'rejected' ? 'Rejecting…' : 'Reject request'}
        </button>
      </div>
      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>{error.message}</b>
            {Array.isArray(error.problems) && error.problems.length > 0 && (
              <ul className="eh-decide-problems">
                {error.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Details({ request: r, onClose, root, token, onDecided, base }) {
  const e = r.eligibility;
  return (
    <aside className="rr-detail" aria-label="Extra-hours request details">
      <div className="rr-detail-head">
        <h3>Request details</h3>
        <button type="button" className="secondary-button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="eh-pills">
        <span className={`pill ${r.decision.status}`}>{label(DECISION_LABELS, r.decision.status)}</span>
        {(r.settlement.statuses?.length ? r.settlement.statuses : [label(STATUS_LABELS, r.settlement.status)]).map(value => <span className="pill" key={value}>{value}</span>)}
      </div>

      <h4>Student</h4>
      <dl>
        <Row name="Name">{r.student.name}</Row>
        <Row name="Student ID">{r.student.studentId}</Row>
        <Row name="GUC email">{r.student.email}</Row>
        <Row name="Major">{r.student.major}</Row>
        <Row name="GPA">{r.student.gpa}</Row>
        <Row name="Academic standing">{r.student.academicStanding}</Row>
        <Row name="Graduating within a year">
          {r.student.graduatingWithinOneYear === null ? null : r.student.graduatingWithinOneYear ? 'Yes' : 'No'}
        </Row>
      </dl>

      <h4>Requesting advisor</h4>
      <dl>
        <Row name="Name">{r.advisor.name}</Row>
        <Row name="GUC email">{r.advisor.email}</Row>
      </dl>

      <h4>Requested courses and hours</h4>
      <dl>
        <Row name="Term">{r.term ? `${r.term.season} ${r.term.academicYear}` : null}</Row>
      </dl>
      <table className="eh-mini">
        <thead>
          <tr>
            <th>Course</th>
            <th>Type</th>
            <th className="num">Hours</th>
          </tr>
        </thead>
        <tbody>
          {r.requestedCourses.map((c) => (
            <tr key={c.code}>
              <td>
                <b>{c.code}</b> {c.name}
              </td>
              <td>{label(KIND_LABELS, c.kind)}</td>
              <td className="num">{c.hours}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Total requested</td>
            <td className="num">{r.requestedHours}</td>
          </tr>
        </tfoot>
      </table>

      <h4>Eligibility</h4>
      <dl>
        <Row name="Result">
          <b className={e.eligible ? 'eh-yes' : 'eh-no'}>{e.eligible === null ? '—' : e.eligible ? 'Eligible' : 'Not eligible'}</b>
        </Row>
        <Row name="Standard allowance">{e.standardAllowance !== null ? `${e.standardAllowance} hours` : null}</Row>
        <Row name="Total hours after">{e.totalHoursAfter !== null ? `${e.totalHoursAfter} hours` : null}</Row>
      </dl>
      <ul className="eh-checks">
        {e.checks.map((c) => (
          <li key={c.key}>
            <span className={`eh-mark ${c.passed ? 'pass' : 'fail'}`} aria-label={c.passed ? 'Passed' : 'Failed'}>
              {c.passed ? '✓' : '✕'}
            </span>
            <div>
              <b>{c.label}</b>
              {c.detail && <small>{c.detail}</small>}
            </div>
          </li>
        ))}
      </ul>

      <h4>Itemized cost</h4>
      <table className="eh-mini">
        <thead>
          <tr>
            <th>Course</th>
            <th className="num">Hours × rate</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {r.cost.items.map((i) => (
            <tr key={i.code}>
              <td>
                <b>{i.code}</b>
                <small>{label(KIND_LABELS, i.kind)}</small>
              </td>
              <td className="num">
                {i.hours} × {Number(i.ratePerHour).toLocaleString('en-US')}
              </td>
              <td className="num">{Number(i.amount).toLocaleString('en-US')}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Total</td>
            <td className="num">{money(r.cost.total, r.cost.currency)}</td>
          </tr>
        </tfoot>
      </table>

      <h4>Coordinator decision</h4>
      <dl>
        <Row name="Decision">{label(DECISION_LABELS, r.decision.status)}</Row>
        <Row name="Decided by">{r.decision.decidedBy?.name}</Row>
        <Row name="Decided on">{r.decision.decidedAt ? formatDateTime(r.decision.decidedAt) : null}</Row>
        <Row name="Note">{r.decision.note}</Row>
      </dl>
      {r.decision.status === 'pending' && (
        <DecisionPanel key={r.id} request={r} root={root} token={token} onDecided={onDecided} />
      )}

      <h4>Settlement</h4>
      <dl>
        <Row name="Option">{r.settlement.option ? label(OPTION_LABELS, r.settlement.option) : 'Not chosen yet'}</Row>
        <Row name="Status">{r.settlement.statuses?.join(' · ') || label(STATUS_LABELS, r.settlement.status)}</Row>
      </dl>

      <ExtraHoursRequestTimeline key={`${r.id}-${r.decision.status}`} base={base} token={token} requestId={r.id} />
      <h4>Submitted</h4>
      <dl>
        <Row name="Submission date">{formatDateTime(r.submittedAt)}</Row>
      </dl>
    </aside>
  );
}

const EMPTY = { studentId: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };

export default function ExtraHoursPage({ base, token }) {
  const [filters, setFilters] = useState(EMPTY);
  const [data, setData] = useState(null);
  const [options, setOptions] = useState({ advisors: [], decisions: [], settlementOptions: [], settlementStatuses: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [notice, setNotice] = useState('');
  const latest = useRef(0); // ignore answers that arrive after a newer request

  const root = `${base.replace(/\/$/, '')}/api/coordinator/extra-hours-requests`;

  async function load(url) {
    const ticket = ++latest.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latest.current) return;
      if (!response.ok) {
        setData(null);
        setError(friendlyError(response.status, body.message));
      } else {
        setData(body);
        setSelectedId((current) => ((body.requests || []).some((r) => r.id === current) ? current : null));
        if (body.filterOptions) setOptions(body.filterOptions);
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

  // One request carries the student ID search and every filter together.
  function run(next = filters) {
    const id = next.studentId.trim();
    if (id) {
      const digits = id.replace(/[\s-]/g, '');
      if (!/^\d[\d\s-]*$/.test(id) || digits.length > 7) {
        setError('Enter a student ID such as 61-10007.');
        return;
      }
    }
    const query = new URLSearchParams();
    Object.entries({ ...next, studentId: id }).forEach(([key, value]) => value && query.set(key, value));
    load(`${root}${query.size ? `?${query}` : ''}`);
  }

  // Results update automatically: dropdowns apply at once, typing in the search waits a moment.
  const lastSearch = useRef(null);
  useEffect(() => {
    const typing = lastSearch.current !== null && lastSearch.current !== filters.studentId;
    lastSearch.current = filters.studentId;
    const timer = setTimeout(() => run(filters), typing ? 350 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);
  useEffect(() => () => {
    latest.current++;
  }, []);

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => setFilters(EMPTY);

  // Req 87: the server returns the updated request; swap it into the list and keep it open.
  function decided(updated) {
    const { message, ...request } = updated;
    setData((current) => current && { ...current, requests: current.requests.map((r) => (r.id === request.id ? request : r)) });
    setNotice(message || 'Decision saved.');
  }

  const requests = data?.requests || [];
  const selected = requests.find((r) => r.id === selectedId) || null;
  const select = (id) => setSelectedId((current) => (current === id ? null : id));

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra credit-hours requests</div>
          <h1>Extra credit-hours requests</h1>
          <p>
            Search by student ID and filter by advisor, decision, settlement option and settlement status, then select a
            request to see its eligibility checks, itemized cost and settlement.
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
        <label className="student-search rr-search-field">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Search by student ID"
            value={filters.studentId}
            onChange={setFilter('studentId')}
            placeholder="Search by student ID, e.g. 61-10007"
            inputMode="numeric"
          />
        </label>
        <label className="form-field">
          <span>Requesting advisor</span>
          <select value={filters.advisor} onChange={setFilter('advisor')}>
            <option value="">All advisors</option>
            {options.advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Coordinator decision</span>
          <select value={filters.decision} onChange={setFilter('decision')}>
            <option value="">All decisions</option>
            {options.decisions.map((value) => (
              <option key={value} value={value}>
                {label(DECISION_LABELS, value)}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Settlement option</span>
          <select value={filters.settlementOption} onChange={setFilter('settlementOption')}>
            <option value="">Any option</option>
            {options.settlementOptions.map((value) => (
              <option key={value} value={value}>
                {label(OPTION_LABELS, value)}
              </option>
            ))}
            <option value="none">Not chosen yet</option>
          </select>
        </label>
        <label className="form-field">
          <span>Settlement status</span>
          <select value={filters.settlementStatus} onChange={setFilter('settlementStatus')}>
            <option value="">Any status</option>
            {options.settlementStatuses.map((value) => (
              <option key={value} value={value}>
                {label(STATUS_LABELS, value)}
              </option>
            ))}
          </select>
        </label>
        <div className="gp-actions">
          <button type="button" className="quiet-button" onClick={reset}>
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

      {notice && (
        <div className="notice success-notice" role="status">
          <span className="notice-icon">✓</span>
          <div>
            <b>{notice}</b>
          </div>
        </div>
      )}

      {busy && !data && (
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading extra-hours requests…
        </div>
      )}

      {data && requests.length === 0 && (
        <div className="gp-empty">{data.message || 'There are no extra-hours requests yet.'}</div>
      )}

      {requests.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {data.total} {data.total === 1 ? 'request' : 'requests'} · select a row to open its details
            </span>
          </div>
          <div className={`rr-layout eh-wide ${selected ? 'has-detail' : ''}`}>
            <div className="data-table-wrap">
              <table className="data-table gp-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Advisor</th>
                    <th>Requested courses</th>
                    <th>Cost</th>
                    <th>Decision</th>
                    <th>Settlement</th>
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
                      <td>{r.advisor.name || '—'}</td>
                      <td>
                        {r.requestedCourses.map((c) => c.code).join(', ')}
                        <small>{r.requestedHours} extra hours</small>
                      </td>
                      <td>{money(r.cost.total, r.cost.currency)}</td>
                      <td>
                        <span className={`pill ${r.decision.status}`}>{label(DECISION_LABELS, r.decision.status)}</span>
                      </td>
                      <td>
                        {(r.settlement.statuses?.length ? r.settlement.statuses : [label(STATUS_LABELS, r.settlement.status)]).map(value => <span className="pill" key={value}>{value}</span>)}
                        {r.settlement.option && <small>{label(OPTION_LABELS, r.settlement.option)}</small>}
                      </td>
                      <td>{formatDate(r.submittedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selected && (
              <Details request={selected} onClose={() => setSelectedId(null)} root={root} token={token} onDecided={decided} base={base} />
            )}
          </div>
        </>
      )}
    </section>
  );
}
import { Directory, DetailHead, FieldError, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import EnhancedDecision from './EnhancedDecision.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import { createPortal } from 'react-dom';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { useEffect, useRef, useState } from 'react';
import { Action, Fact, Facts, Hero, Section, statusTone } from './CoordinatorDetail.jsx';

// Req 109, ONE page: the exit-exam requests (search by student ID, course code, advisor name or GUC
// email, and filter by status), and for a pending request the Coordinator's decision:
//   Approve: the course may be represented by an exit exam in the graduation plan.
//   Reject:  the advisor must place the course in a valid term before submitting the plan (note required).
const TONES = { pending: 'amber', approved: 'green', accepted: 'green', submitted: 'blue', rejected: 'red' };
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
  return <Fact label={name} wide={/explanation|assessment|note/i.test(name)}>{children}</Fact>;
}

function DecisionForm({ onDecide }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(0); // attempts without the required note

  async function submit(decision) {
    if (decision === 'rejected' && !note.trim()) {
      setError('');
      setMissing(count => count + 1);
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
          aria-invalid={missing > 0 || undefined}
          onChange={(event) => { setNote(event.target.value); setMissing(0); }}
          placeholder="Tell the advisor what you decided and why"
        />
        {missing > 0 && <FieldError key={missing}>Write a response note before rejecting, so the advisor knows why.</FieldError>}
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

function Details({ state, onClose, onDecide }) {
  const enhanced = useEnhanced();
  const d = state.data;
  const body = <div className="cd">
      {state.loading && (
        <Loading label="Loading details…"><div className="gp-loading">
          <span className="transcript-spinner" /> Loading details…
        </div></Loading>
      )}
      {state.error && <p className="dx-error">{state.error}</p>}
      {state.notice && !enhanced && (
        <div className="notice success-notice" role="status">
          <span className="notice-icon">✓</span>
          <div>{state.notice}</div>
        </div>
      )}
      {d && (
        <>
          <Hero tone={statusTone(d.status)} pills={<span className={`pill ${d.status}`}>{cap(d.status)}</span>}
            chips={[{ label: 'Student ID', value: d.student.studentId }, { label: 'Course', value: d.course.code }, { label: 'Submitted', value: formatDateTime(d.submittedAt) }]} />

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

          <Section tone="blue" icon="book" title="Course for the exit exam"><Facts>
            <Row name="Course"><b>{d.course.code}</b> {d.course.name}</Row>
            <Row name="Credit hours">{d.course.creditHours}</Row>
          </Facts></Section>

          <Section tone="amber" icon="file" title="Request"><Facts>
            <Row name="Submitted">{formatDateTime(d.submittedAt)}</Row>
            <Row name="Advisor’s explanation">{d.reason}</Row>
            {d.placementEvidence && <Row name="Placement assessment">{d.placementEvidence.explanation}</Row>}
            {d.placementEvidence?.terms?.length > 0 && <Row name="Terms checked">{d.placementEvidence.terms.map(term => [term.season, term.academicYear].filter(Boolean).join(' ')).join(', ')}</Row>}
          </Facts></Section>

          <Section tone="violet" icon="user" title="Student"><Facts>
            <Row name="Name">{d.student.name}</Row>
            <Row name="Student ID">{d.student.studentId}</Row>
            <Row name="GUC email">{d.student.email}</Row>
            <Row name="Major">{d.student.major}</Row>
            <Row name="Completed hours">{d.student.completedHours}</Row>
            <Row name="GPA">{d.student.gpa}</Row>
            <Row name="Academic standing">{d.student.academicStanding}</Row>
          </Facts></Section>

          <Section tone="orange" icon="team" title="Requesting advisor"><Facts>
            <Row name="Name">{d.advisor.name}</Row>
            <Row name="GUC email">{d.advisor.email}</Row>
          </Facts></Section>

          {d.decision && (
            <Section tone={statusTone(d.status)} icon="check" title="Decision" wide><Facts>
              <Row name="Decided">{formatDateTime(d.decision.decidedAt)}</Row>
              <Row name="Decided by">{d.decision.decidedBy?.name}</Row>
              <Row name="Note">{d.decision.note}</Row>
            </Facts></Section>
          )}

          {d.status === 'pending' && <Action>{enhanced
            ? <EnhancedDecision key={d.id} noteLabel="Response note (required to reject)" placeholder="Tell the advisor what you decided and why" missingNote="Write a response note before rejecting, so the advisor knows why." onDecide={onDecide}
              approve={['approved', 'Approve', 'Approve this request? The course can then be represented by an exit exam in the graduation plan.']}
              reject={['rejected', 'Reject', 'Reject this request? The advisor must place the course in a valid term before submitting the plan.']}/>
            : <DecisionForm key={d.id} onDecide={onDecide} />}</Action>}
        </>
      )}
  </div>;
  if (enhanced) return body;
  return (
    <aside className="rr-detail" aria-label="Exit-exam request details">
      <div className="rr-detail-head">
        <h3>Request details</h3>
        <button type="button" className="secondary-button" onClick={onClose}>
          Close
        </button>
      </div>
      {body}
    </aside>
  );
}

const EMPTY = { q: '', status: '' };
const NO_DETAIL = { loading: false, error: '', data: null, notice: '' };

export default function ExitExamRequestsPage({ base, token, studentCode = '' }) {
  const enhanced = useEnhanced();
  // A student chosen in the hub fills the search box and scopes the list to that student.
  const scope = { ...EMPTY, q: studentCode || '' };
  const [filters, setFilters] = useState(scope);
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

  useEffect(() => {
    run();
    return () => {
      latest.current++;
      latestDetail.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const q = studentCode || '';
    setFilters(current => current.q === q ? current : { ...current, q });
  }, [studentCode]);

  useEffect(() => {
    const timer = window.setTimeout(() => run(filters), 250);
    return () => { window.clearTimeout(timer); latest.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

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

  // The search also matches course codes and advisors, so keep only this student's own requests.
  const requests = (data?.requests || []).filter(r => !studentCode || String(r.student?.studentId) === String(studentCode));
  const total = studentCode ? requests.length : data?.total ?? requests.length;
  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => {
    setFilters(scope); // Clear keeps the chosen student
    run(scope);
  };

  const chosen = requests.find(r => r.id === selectedId);
  if (enhanced) return (
    <section className="eh-page coordinator-review-page eh-coordinator-exit-exam-page">
      <PageHead title="Exit-exam requests"/>
      <SearchBar value={filters.q} onChange={v => setFilter('q')({ target: { value: v } })} onSubmit={() => run()} ariaLabel="Search exit-exam requests" placeholder="Student ID, course code, advisor name or GUC email" activeCount={filters.status ? 1 : 0}>
        <label className="form-field">
          <span>Status</span>
          <select data-native-select value={filters.status} onChange={setFilter('status')}>
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {cap(status)}
              </option>
            ))}
          </select>
        </label>
        <ClearButton className="secondary-button" disabled={busy || !Object.entries(filters).some(([key, value]) => value && !(key === 'q' && value === scope.q && studentCode))} onClear={reset}>Clear</ClearButton>
      </SearchBar>
      <Directory label="Exit-exam requests" head={`${total} ${total === 1 ? 'request' : 'requests'}`} loading={busy || !data && !error} loadingLabel="Loading exit-exam requests…" error={error && `We couldn’t complete that request. ${error}`} onRetry={() => run()}
        empty={data?.message || 'There are no exit-exam requests yet.'} columns={['Student', 'Student ID', 'Course', 'Advisor', 'Submitted', 'Status']} template="minmax(200px, 1.3fr) minmax(110px, .7fr) minmax(180px, 1.2fr) minmax(170px, 1.1fr) minmax(110px, .7fr) minmax(100px, .5fr)"
        rows={requests.map(r => ({ id: r.id, name: r.student.name || '—', sub: `${r.student.studentId || '—'} · ${r.course.code || '—'}`, cells: [r.student.studentId || '—', <><b>{r.course.code || '—'}</b> {r.course.name || ''}</>, <>{r.advisor.name || '—'}<small>{r.advisor.email || ''}</small></>, formatDate(r.submittedAt)], badge: [cap(r.status), TONES[r.status]] }))}
        selectedId={selectedId} onSelect={row => select(row.id)} onBackToList={closeDetails} detailLabel="Exit-exam request details"
        detail={selectedId && <>
          <DetailHead name={chosen?.student.name || '—'} kicker="EXIT-EXAM REQUEST" sub={chosen ? [chosen.course.code, chosen.course.name].filter(Boolean).join(' · ') : ''} onClose={closeDetails} closeLabel="Close request details"/>
          <div className="admin-directory-content"><Details state={detail} onClose={closeDetails} onDecide={decide}/></div>
        </>}/>
      {detail.notice && createPortal(<LoginSuccessToast key={detail.notice} message={detail.notice} dismissLabel="Dismiss decision notification" onDismiss={() => setDetail(current => ({ ...current, notice: '' }))}/>, document.body)}
    </section>
  );

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Exit-exam requests</div>
          <h1>Exit-exam requests</h1>

        </div>
        <span className="status-chip">Available</span>
      </div>

      <form
        className="gp-form sb-host"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <SearchBar value={filters.q} onChange={v => setFilter('q')({ target: { value: v } })} onSubmit={() => run()} ariaLabel="Search exit-exam requests" placeholder="Student ID, course code, advisor name or GUC email" activeCount={filters.status ? 1 : 0}>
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
          <ClearButton className="secondary-button" disabled={busy || !Object.entries(filters).some(([key, value]) => value && !(key === 'q' && value === scope.q && studentCode))} onClear={reset}>Clear</ClearButton>
        </div>
        </SearchBar>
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
          <span className="transcript-spinner" /> Loading exit-exam requests…
        </div>
      )}

      {!busy && data && requests.length === 0 && <div className="gp-empty">{data.message || 'There are no exit-exam requests yet.'}</div>}

      {!busy && requests.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {total} {total === 1 ? 'request' : 'requests'} · select a row to open it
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
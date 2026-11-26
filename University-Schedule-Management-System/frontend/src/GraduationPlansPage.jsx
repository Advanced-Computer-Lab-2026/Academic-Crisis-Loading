import { Directory, DetailHead, FieldError, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import EnhancedDecision from './EnhancedDecision.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import { createPortal } from 'react-dom';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Action, Fact, Facts, Hero, Section, TableWrap, statusTone } from './CoordinatorDetail.jsx';

// Req 111 + 112 + 113, ONE page:
//   111/112  filter the submitted graduation plans by status, advisor and submission date, and search
//            them by student ID, advisor name or GUC email (search and filters work together);
//   113      open a plan to see its terms, its exit exam and the completion check, then ACCEPT it, or
//            REJECT it with a note (a rejected plan goes back to its advisor as a private draft).
// Private drafts never reach this page; the server excludes them.
const TONES = { pending: 'amber', approved: 'green', accepted: 'green', submitted: 'blue', rejected: 'red' };
const STATUSES = ['submitted', 'approved'];
const STATUS_LABELS = { submitted: 'Submitted', approved: 'Accepted' };
const label = (status) => STATUS_LABELS[status] || String(status);
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can view submitted graduation plans.';
  return message || 'Please try again.';
}

const SEASON_TONE = { fall: 'orange', spring: 'green', summer: 'amber', winter: 'blue' };
const seasonTone = (season) => SEASON_TONE[String(season || '').toLowerCase()] || 'violet';

function Terms({ terms }) {
  if (!terms?.length) return <p className="muted" style={{ padding: 16 }}>This plan has no terms yet.</p>;
  return (
    <div className="gp-terms">
      {terms.map((term, i) => (
        <div className={`gp-term cd-tone-${seasonTone(term.season)}`} key={`${term.season}-${term.academicYear}-${i}`}>
          <h4>
            {term.season} {term.academicYear}
            <span>{term.totalCreditHours} credit hours</span>
          </h4>
          <ul>
            {term.courses.map((course) => (
              <li key={course.code}>
                <div>
                  <b>{course.code}</b> {course.name}
                </div>
                <span>{course.creditHours} h</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// The exit exam stands in for ONE failed course, so it is shown apart from the terms.
function ExitExam({ exitExam }) {
  if (!exitExam) return null;
  return (
    <div className="dx-exit">
      <span className="dx-exit-tag">Exit exam</span>
      <div>
        <b>{exitExam.course.code}</b> {exitExam.course.name}
        <small>
          {exitExam.course.creditHours} credit hours · represented by an exit exam, so it is not placed in a term
        </small>
      </div>
    </div>
  );
}

const MARKS = { true: ['pass', '✓'], false: ['fail', '✕'], null: ['unknown', '?'] };

function CompletionCheck({ check }) {
  if (!check) return null;
  return (
    <Section tone={check.checks?.some((c) => c.passed === false) ? 'red' : 'green'} icon="list" title="Can the student finish within one year?" wide>
      <ul className="dx-checks">
        {check.checks.map((c) => {
          const [tone, mark] = MARKS[String(c.passed)];
          return (
            <li key={c.key}>
              <span className={`dx-mark ${tone}`} aria-label={tone}>
                {mark}
              </span>
              <div>
                <b>{c.label}</b>
                <small>{c.detail}</small>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// Req 113: accept, or reject with a note. A note is required to reject so the advisor knows what to correct.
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
      decision === 'accepted'
        ? 'Accept this plan? This confirms the student can complete the remaining graduation requirements within one year.'
        : 'Reject this plan? It goes back to the advisor as a private draft with your note.';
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
        {missing > 0 && <FieldError key={missing}>Write a response note before rejecting, so the advisor knows what to correct.</FieldError>}
      </label>

      {error && <p className="dx-error">{error}</p>}
      <div className="gp-actions">
        <button type="button" className="action-submit" disabled={busy} onClick={() => submit('accepted')}>
          {busy ? 'Please wait…' : 'Accept plan'}
        </button>
        <button type="button" className="action-submit danger-button" disabled={busy} onClick={() => submit('rejected')}>
          Reject plan
        </button>
      </div>
    </div>
  );
}

function Review({ plan, state, onDecide }) {
  const enhanced = useEnhanced();
  const d = state.data;
  const status = d?.status ?? plan.status;
  return (
    <div className="dx-panel cd">
      <Hero tone={statusTone(status)} pills={<span className={`pill ${status}`}>{label(status)}</span>}
        chips={[{ label: 'Student ID', value: plan.student?.studentId }, { label: 'Terms', value: (d?.terms ?? plan.terms)?.length }]} />
      <Terms terms={d?.terms ?? plan.terms} />
      {state.loading && (
        <Loading label="Loading the review…"><div className="gp-loading">
          <span className="transcript-spinner" /> Loading the review…
        </div></Loading>
      )}
      {state.error && <p className="dx-error">{state.error}</p>}
      {d && (
        <>
          <ExitExam exitExam={d.exitExam} />
          {d.earlierRejection && (
            <Section tone="orange" icon="clock" title="Returned before" wide>
              <p className="dx-note">
                This plan was rejected on {formatDate(d.earlierRejection.decidedAt)} and has been corrected and resubmitted.
                {d.earlierRejection.note ? ` Your note then: “${d.earlierRejection.note}”` : ''}
              </p>
            </Section>
          )}
          <CompletionCheck check={d.completionCheck} />
          {d.decision && (
            <Section tone={statusTone(status)} icon="check" title="Decision" wide>
              <p className="dx-note">
                Accepted by {d.decision.decidedBy?.name || 'the coordinator'} on {formatDateTime(d.decision.decidedAt)}.
                {d.decision.note ? ` Note: “${d.decision.note}”` : ''}
              </p>
            </Section>
          )}
          {status === 'submitted' && <Action>{(enhanced
            ? <EnhancedDecision key={d.id} noteLabel="Response note (required to reject)" placeholder="Tell the advisor what you decided and why" missingNote="Write a response note before rejecting, so the advisor knows what to correct." onDecide={onDecide}
              approve={['accepted', 'Accept plan', 'Accept this plan? This confirms the student can complete the remaining graduation requirements within one year.']}
              reject={['rejected', 'Reject plan', 'Reject this plan? It goes back to the advisor as a private draft with your note.']}/>
            : <DecisionForm key={d.id} onDecide={onDecide} />)}</Action>}
        </>
      )}
    </div>
  );
}

const EMPTY = { status: '', advisor: '', submittedFrom: '', submittedTo: '' };
const NO_DETAIL = { id: null, loading: false, error: '', data: null };

export default function GraduationPlansPage({ base, token, studentCode = '' }) {
  const enhanced = useEnhanced();
  const [filters, setFilters] = useState(EMPTY);
  const [text, setText] = useState(studentCode || ''); // a student chosen in the hub fills the search box
  const [data, setData] = useState(null);
  const [advisors, setAdvisors] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(NO_DETAIL);
  const latest = useRef(0); // ignore answers that arrive after a newer request
  const latestDetail = useRef(0);

  const root = `${base.replace(/\/$/, '')}/api/coordinator/graduation-plans`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  function closeRow() {
    latestDetail.current++;
    setOpenId(null);
    setDetail(NO_DETAIL);
  }

  async function load(url) {
    const ticket = ++latest.current;
    setBusy(true);
    setError('');
    setNotice('');
    closeRow();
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

  // The page starts by listing every submitted plan, and fills the advisor dropdown.
  useEffect(() => {
    run();
    return () => {
      latest.current++;
      latestDetail.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => run(text, filters), 250);
    return () => { window.clearTimeout(timer); latest.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, filters]);

  useEffect(() => { setText(studentCode || ''); }, [studentCode]);

  // Opening a plan loads its exit exam and the completion check.
  // `keep` is a message to keep showing after the reload (for example "already decided").
  async function loadDetail(id, keep = '') {
    const ticket = ++latestDetail.current;
    setOpenId(id);
    setDetail({ id, loading: true, error: '', data: null });
    try {
      const response = await fetch(`${root}/${id}`, { headers });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latestDetail.current) return;
      if (!response.ok) setDetail({ id, loading: false, error: friendlyError(response.status, body.message), data: null });
      else setDetail({ id, loading: false, error: keep, data: body });
    } catch {
      if (ticket === latestDetail.current) {
        setDetail({ id, loading: false, error: 'We could not reach the server. Check your connection and try again.', data: null });
      }
    }
  }

  const toggle = (id) => (id === openId ? closeRow() : loadDetail(id));

  // Req 113. Returns { ok, message } for the form.
  async function decide(decision, note) {
    const id = openId;
    try {
      const response = await fetch(`${root}/${id}/decision`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = friendlyError(response.status, body.message);
        if (response.status === 409) loadDetail(id, message); // someone else decided it: show it as it is now, with the reason
        return { ok: false, message };
      }
      if (body.returned) {
        // A rejected plan is a private draft again, so it leaves this list.
        closeRow();
        setData((current) =>
          current ? { ...current, total: current.total - 1, plans: current.plans.filter((p) => p.id !== id) } : current
        );
      } else {
        latestDetail.current++;
        setDetail({ id, loading: false, error: '', data: body });
        setData((current) =>
          current ? { ...current, plans: current.plans.map((p) => (p.id === id ? { ...p, status: body.status } : p)) } : current
        );
      }
      setNotice(body.message);
      return { ok: true };
    } catch {
      return { ok: false, message: 'We could not reach the server. Check your connection and try again.' };
    }
  }

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => {
    setFilters(EMPTY);
    setText(studentCode || ''); // Clear keeps the chosen student
    run(studentCode || '', EMPTY);
  };

  // The search also matches advisors, so keep only this student's own plans.
  const plans = (data?.plans || []).filter(plan => !studentCode || String(plan.student?.studentId) === String(studentCode));
  const total = studentCode ? plans.length : data?.total ?? plans.length;

  const chosen = plans.find(plan => plan.id === openId);
  if (enhanced) return (
    <section className="eh-page coordinator-review-page eh-coordinator-graduation-page">
      <PageHead title="Submitted graduation plans"/>
      <SearchBar value={text} onChange={setText} onSubmit={() => run()} ariaLabel="Search graduation plans" placeholder="Student ID, advisor name or GUC email" activeCount={Object.entries(filters).filter(([key, value]) => value).length}>
        <label className="form-field">
          <span>Status</span>
          <select data-native-select value={filters.status} onChange={setFilter('status')}>
            <option value="">All submitted</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Advisor</span>
          <select data-native-select value={filters.advisor} onChange={setFilter('advisor')}>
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
        <ClearButton className="secondary-button" disabled={busy || (!text || text === studentCode) && !Object.values(filters).some(Boolean)} onClear={reset}>Clear</ClearButton>
      </SearchBar>
      <Directory label="Submitted graduation plans" head={`${total} ${total === 1 ? 'plan' : 'plans'}`} loading={busy || !data && !error} loadingLabel="Loading graduation plans…" error={error && `We couldn’t complete that request. ${error}`} onRetry={() => run()}
        empty={data?.message || 'No submitted graduation plans found.'} columns={['Student', 'Student ID', 'Advisor', 'Submitted', 'Terms', 'Courses', 'Credit hours', 'Status']} template="minmax(210px, 1.4fr) minmax(110px, .7fr) minmax(180px, 1.1fr) minmax(110px, .7fr) minmax(60px, .35fr) minmax(70px, .4fr) minmax(90px, .5fr) minmax(100px, .5fr)"
        rows={plans.map(plan => ({ id: plan.id, name: plan.student.name || '—', sub: `${plan.student.studentId || '—'}${plan.student.email ? ` · ${plan.student.email}` : ''}`, cells: [<>{plan.student.studentId || '—'}{plan.student.email && <small>{plan.student.email}</small>}</>, <>{plan.advisor.name || '—'}<small>{plan.advisor.email || ''}</small></>, formatDate(plan.submittedAt), plan.termsCount, plan.coursesCount, plan.totalCreditHours], badge: [label(plan.status), TONES[plan.status]] }))}
        selectedId={openId} onSelect={row => toggle(row.id)} onBackToList={closeRow} detailLabel="Graduation plan review"
        detail={chosen && <>
          <DetailHead name={chosen.student.name || '—'} kicker="GRADUATION PLAN" sub={`${chosen.student.studentId || '—'}${chosen.student.email ? ` · ${chosen.student.email}` : ''}`} onClose={closeRow} closeLabel="Close plan review"/>
          <div className="admin-directory-content"><Review plan={chosen} state={detail} onDecide={decide}/></div>
        </>}/>
      {notice && createPortal(<LoginSuccessToast key={notice} message={notice} dismissLabel="Dismiss decision notification" onDismiss={() => setNotice('')}/>, document.body)}
    </section>
  );

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Submitted graduation plans</div>
          <h1>Submitted graduation plans</h1>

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
        <SearchBar value={text} onChange={setText} onSubmit={() => run()} ariaLabel="Search graduation plans" placeholder="Student ID, advisor name or GUC email" activeCount={Object.entries(filters).filter(([key, value]) => value).length}>
        <label className="form-field">
          <span>Status</span>
          <select value={filters.status} onChange={setFilter('status')}>
            <option value="">All submitted</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {label(status)}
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
          <ClearButton className="secondary-button" disabled={busy || (!text || text === studentCode) && !Object.values(filters).some(Boolean)} onClear={reset}>Clear</ClearButton>
        </div>
        </SearchBar>
      </form>

      {notice && (
        <div className="notice success-notice" role="status">
          <span className="notice-icon">✓</span>
          <div>{notice}</div>
        </div>
      )}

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
          <span className="transcript-spinner" /> Loading graduation plans…
        </div>
      )}

      {!busy && data && plans.length === 0 && (
        <div className="gp-empty">{data.message || 'No submitted graduation plans found.'}</div>
      )}

      {!busy && plans.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {total} {total === 1 ? 'plan' : 'plans'} · select a row to review it
            </span>
          </div>
          <div className="data-table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Advisor</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Terms</th>
                  <th>Courses</th>
                  <th>Credit hours</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.map((plan) => {
                  const open = openId === plan.id;
                  return (
                    <Fragment key={plan.id}>
                      <tr className={`gp-row ${open ? 'open' : ''}`} onClick={() => toggle(plan.id)}>
                        <td>
                          {plan.student.name || '—'}
                          <small>
                            {plan.student.studentId || '—'}
                            {plan.student.email ? ` · ${plan.student.email}` : ''}
                          </small>
                        </td>
                        <td>
                          {plan.advisor.name || '—'}
                          <small>{plan.advisor.email || ''}</small>
                        </td>
                        <td>
                          <span className={`pill ${plan.status}`}>{label(plan.status)}</span>
                        </td>
                        <td>{formatDate(plan.submittedAt)}</td>
                        <td>{plan.termsCount}</td>
                        <td>{plan.coursesCount}</td>
                        <td>{plan.totalCreditHours}</td>
                        <td className="gp-toggle">{open ? 'Hide ▴' : 'Review ▾'}</td>
                      </tr>
                      {open && (
                        <tr className="gp-detail">
                          <td colSpan={8}>
                            <Review plan={plan} state={detail} onDecide={decide} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
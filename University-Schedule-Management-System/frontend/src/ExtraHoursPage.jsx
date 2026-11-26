import { Directory, DetailHead, FieldError, PageHead, useEnhanced } from './Enhanced.jsx';
import EnhancedDecision from './EnhancedDecision.jsx';
import SearchBar from './SearchBar.jsx';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ClearButton from './ClearButton.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';
import './removal-requests-ui.css';
import './extra-hours-requests.css';
import { ExtraHoursRequestTimeline } from './ExtraHoursRequestHistoryPage.jsx';
import { Action, Fact, Facts, Hero, Section, TableWrap, statusTone } from './CoordinatorDetail.jsx';

// Req 84-86, ONE page: every extra credit-hours request with its details (84), a search by student
// ID (85), and filters for the requesting advisor, Coordinator decision, settlement option and
// settlement status (86). Search and filters work together. View opens the full request in a dialog.
// Req 87: a PENDING request can be approved or rejected from its details. Approving opens it for the
// student to settle (nothing else changes); rejecting needs a response note.
const TONES = { pending: 'amber', approved: 'green', rejected: 'red' };
const DECISION_LABELS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const OPTION_LABELS = { wallet: 'Wallet', 'pay-now': 'Pay now', 'next-installment': 'Next installment' };
const STATUS_LABELS = {
  'not-applicable': 'Not applicable',
  'awaiting-choice': 'Awaiting student choice',
  paid: 'Paid',
  deferred: 'Deferred',
  unpaid: 'Unpaid',
  refunded: 'Refunded',
  cancelled: 'Cancelled'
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
  if (status === 409) return `${message || 'This request has already been decided.'} Use Search to refresh the list.`;
  return message || 'Please try again.';
}

function Row({ name, children }) {
  return <Fact label={name} wide={/note|reason/i.test(name)}>{children}</Fact>;
}

function DecisionConfirmation({ message, onConfirm, onCancel }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => { dialog.close(); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  return createPortal(<dialog ref={dialogRef} className="sign-out-dialog eh-decision-confirmation"
    aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onCancel(); }}>
    <button type="button" className="sign-out-close" aria-label="Close decision confirmation" onClick={onCancel}>&times;</button>
    <h2 id={titleId}>Confirm decision</h2><p>{message}</p>
    <div className="sign-out-actions"><button ref={cancelRef} type="button" className="secondary-button" onClick={onCancel}>No</button>
      <button type="button" className="primary-button" onClick={onConfirm}>Yes</button></div>
  </dialog>, document.body);
}

function DecisionPanel({ request: r, root, token, onDecided, onConfirm, onNotify, onBusyChange }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [missing, setMissing] = useState(0); // attempts without the required note
  const submitting = useRef(false);

  function decide(decision) {
    if (submitting.current) return;
    const text = note.trim();
    if (decision === 'rejected' && !text) {
      setMissing(count => count + 1);
      return;
    }
    const question = decision === 'approved'
      ? 'Approve this request for ' + money(r.cost.total, r.cost.currency) + '? The student can then choose how to settle it.'
      : 'Reject this request? The advisor and student will receive your response note.';
    onConfirm(question, async () => {
      if (submitting.current) return;
      submitting.current = true;
      setBusy(decision);
      onBusyChange(true);
      try {
        const response = await fetch(root + '/' + encodeURIComponent(r.id) + '/decision', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
          body: JSON.stringify({ decision, note: text })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          onNotify('error', decisionError(response.status, body.message), Array.isArray(body.problems) ? body.problems : []);
          return;
        }
        onDecided(body);
      } catch {
        onNotify('error', 'We could not reach the server. Check your connection and try again.');
      } finally {
        submitting.current = false;
        setBusy('');
        onBusyChange(false);
      }
    });
  }

  return <footer className="eh-request-decision">
    <label className="form-field"><span>Response note (required to reject)</span>
      <textarea value={note} aria-invalid={missing > 0 || undefined} onChange={event => { setNote(event.target.value); setMissing(0); }} disabled={Boolean(busy)} maxLength={1000} rows={2}
        placeholder="Explain your decision to the advisor and student" />
      {missing > 0 && <FieldError key={missing}>Write a response note to reject this request.</FieldError>}</label>
    <div className="eh-request-decision-actions">
      <button type="button" className="action-submit" disabled={Boolean(busy)} onClick={() => decide('approved')}>
        {busy === 'approved' ? 'Approving…' : 'Approve request'}</button>
      <button type="button" className="action-submit danger-button" disabled={Boolean(busy)} onClick={() => decide('rejected')}>
        {busy === 'rejected' ? 'Rejecting…' : 'Reject request'}</button>
    </div>
  </footer>;
}

function Details({ request: r, onClose, root, token, onDecided, base, onConfirm, onNotify, feedback }) {
  const enhanced = useEnhanced();
  const e = r.eligibility;
  const dialogRef = useRef(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (enhanced) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const dialog = dialogRef.current;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    dialog.querySelector('button')?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  const eligibleTone = e.eligible === false ? 'red' : e.eligible ? 'green' : 'amber';
  const body = <div className="cd">
      <Hero tone={statusTone(r.decision.status)}
        pills={<>
          <span className={`pill ${r.decision.status}`}>{label(DECISION_LABELS, r.decision.status)}</span>
          {(r.settlement.statuses?.length ? r.settlement.statuses : [label(STATUS_LABELS, r.settlement.status)]).map(value => <span className="pill" key={value}>{value}</span>)}
        </>}
        chips={[{ label: 'Student ID', value: r.student.studentId }, { label: 'Term', value: r.term ? `${r.term.season} ${r.term.academicYear}` : null },
          { label: 'Hours requested', value: r.requestedHours }, { label: 'Total cost', value: money(r.cost.total, r.cost.currency) }]} />

      <Section tone="violet" icon="user" title="Student"><Facts>
        <Row name="Name">{r.student.name}</Row>
        <Row name="Student ID">{r.student.studentId}</Row>
        <Row name="GUC email">{r.student.email}</Row>
        <Row name="Major">{r.student.major}</Row>
        <Row name="GPA">{r.student.gpa}</Row>
        <Row name="Academic standing">{r.student.academicStanding}</Row>
        <Row name="Graduating within a year">
          {r.student.graduatingWithinOneYear === null ? null : r.student.graduatingWithinOneYear ? 'Yes' : 'No'}
        </Row>
      </Facts></Section>

      <Section tone="orange" icon="team" title="Requesting advisor"><Facts>
        <Row name="Name">{r.advisor.name}</Row>
        <Row name="GUC email">{r.advisor.email}</Row>
      </Facts></Section>

      <Section tone="blue" icon="book" title="Requested courses and hours" wide>
        <Facts><Row name="Term">{r.term ? `${r.term.season} ${r.term.academicYear}` : null}</Row></Facts>
        <TableWrap><table className="eh-mini">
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
        </table></TableWrap>
      </Section>

      <Section tone={eligibleTone} icon="list" title="Eligibility" wide>
        <Facts>
          <Row name="Result">
            <b className={e.eligible ? 'eh-yes' : 'eh-no'}>{e.eligible === null ? '—' : e.eligible ? 'Eligible' : 'Not eligible'}</b>
          </Row>
          <Row name="Standard allowance">{e.standardAllowance !== null ? `${e.standardAllowance} hours` : null}</Row>
          <Row name="Total hours after">{e.totalHoursAfter !== null ? `${e.totalHoursAfter} hours` : null}</Row>
        </Facts>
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
      </Section>

      <Section tone="amber" icon="coin" title="Itemized cost">
        <TableWrap><table className="eh-mini">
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
        </table></TableWrap>
      </Section>

      <Section tone={statusTone(r.decision.status)} icon="check" title="Coordinator decision"><Facts>
        <Row name="Decision">{label(DECISION_LABELS, r.decision.status)}</Row>
        <Row name="Decided by">{r.decision.decidedBy?.name}</Row>
        <Row name="Decided on">{r.decision.decidedAt ? formatDateTime(r.decision.decidedAt) : null}</Row>
        <Row name="Note">{r.decision.note}</Row>
      </Facts></Section>

      <Section tone="blue" icon="wallet" title="Settlement"><Facts>
        <Row name="Option">{r.settlement.option ? label(OPTION_LABELS, r.settlement.option) : 'Not chosen yet'}</Row>
        <Row name="Status">{r.settlement.statuses?.join(' · ') || label(STATUS_LABELS, r.settlement.status)}</Row>
      </Facts></Section>

      <Section tone="violet" icon="clock" title="Submission"><Facts>
        <Row name="Request ID">{r.id}</Row>
        <Row name="Submitted">{formatDateTime(r.submittedAt)}</Row>
        <Row name="Last updated">{formatDateTime(r.updatedAt)}</Row>
        <Row name="Advisor’s reason">{r.reason || 'No reason recorded'}</Row>
      </Facts></Section>

      <ExtraHoursRequestTimeline onError={message => onNotify('error', message)} key={`${r.id}-${r.decision.status}`} base={base} token={token} requestId={r.id} />
  </div>;
  // Same request as DecisionPanel, for the enhanced list.
  async function decide(decision, note) {
    try {
      const response = await fetch(root + '/' + encodeURIComponent(r.id) + '/decision', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify({ decision, note })
      });
      const reply = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, message: decisionError(response.status, reply.message), problems: Array.isArray(reply.problems) ? reply.problems : [] };
      onDecided(reply);
      return { ok: true };
    } catch { return { ok: false, message: 'We could not reach the server. Check your connection and try again.' }; }
  }
  if (enhanced) return <>{body}
    {r.decision.status === 'pending' && <div className="cd"><Action><EnhancedDecision key={r.id} noteLabel="Response note (required to reject)" placeholder="Explain your decision to the advisor and student" missingNote="Write a response note to reject this request." onDecide={decide}
      approve={['approved', 'Approve request', 'Approve this request for ' + money(r.cost.total, r.cost.currency) + '? The student can then choose how to settle it.']}
      reject={['rejected', 'Reject request', 'Reject this request? The advisor and student will receive your response note.']}/></Action></div>}
  </>;
  return createPortal(
    <dialog ref={dialogRef} className="rr-detail eh-request-dialog eh-coordinator-request-detail" aria-labelledby="eh-request-title"
      onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
      <header className="rr-detail-head"><div><span>EXTRA CREDIT-HOURS REQUEST</span>
        <h2 id="eh-request-title">Request details</h2><p>{r.student.name} · {r.student.studentId}</p></div>
        <button type="button" className="rr-modal-x" aria-label="Close request details" disabled={saving} onClick={onClose}>&times;</button>
      </header>
      <div className="rr-detail-content">
        {body}
      </div>
      {r.decision.status === 'pending' && <DecisionPanel key={r.id} request={r} root={root} token={token}
        onDecided={onDecided} onConfirm={onConfirm} onNotify={onNotify} onBusyChange={setSaving} />}
      {feedback}
    </dialog>, document.body
  );
}

const EMPTY = { studentId: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };

export default function ExtraHoursPage({ base, token, studentCode = '' }) {
  // A student chosen in the hub fills the student-ID search and scopes the list.
  const scope = { ...EMPTY, studentId: studentCode || '' };
  const enhanced = useEnhanced();
  const [filters, setFilters] = useState(scope);
  const lastCode = useRef(studentCode);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState(null);
  const [options, setOptions] = useState({ advisors: [], decisions: [], settlementOptions: [], settlementStatuses: [] });
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [toast, setToast] = useState(null);
  const latest = useRef(0);
  const searchTimer = useRef(null);
  const toastId = useRef(0);
  const root = base.replace(/\/$/, '') + '/api/coordinator/extra-hours-requests';

  function notify(kind, message, problems = []) {
    setToast({ id: ++toastId.current, kind, message, problems });
  }

  async function load(url) {
    const ticket = ++latest.current;
    setBusy(true);
    setSelectedId(null);
    try {
      const response = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
      const body = await response.json().catch(() => ({}));
      if (ticket !== latest.current) return;
      if (!response.ok) {
        setData(null);
        notify('error', friendlyError(response.status, body.message));
      } else {
        setData(body);
        if (body.filterOptions) setOptions(body.filterOptions);
      }
    } catch {
      if (ticket === latest.current) {
        setData(null);
        notify('error', 'We could not reach the server. Check your connection and try again.');
      }
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  function run(next = filters) {
    window.clearTimeout(searchTimer.current);
    const id = next.studentId.trim();
    if (id && (!/^\d[\d\s-]*$/.test(id) || id.replace(/[\s-]/g, '').length > 7)) {
      latest.current++;
      setBusy(false);
      setData(null);
      setSelectedId(null);
      notify('error', 'Enter a student ID such as 61-10007.');
      return;
    }
    const query = new URLSearchParams();
    Object.entries({ ...next, studentId: id }).forEach(([key, value]) => value && query.set(key, value));
    load(root + (query.size ? '?' + query : ''));
  }

  useEffect(() => {
    run(scope);
    return () => { latest.current++; window.clearTimeout(searchTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, token]);

  useEffect(() => {
    if (lastCode.current === studentCode) return;
    lastCode.current = studentCode;
    window.clearTimeout(searchTimer.current);
    setToast(null);
    setFilters(scope);
    run(scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentCode]);

  const setFilter = key => event => {
    const next = { ...filters, [key]: event.target.value };
    setFilters(next);
    window.clearTimeout(searchTimer.current);
    latest.current++; // Invalidate any response for the previous input immediately.
    if (key === 'studentId') searchTimer.current = window.setTimeout(() => run(next), 250);
    else run(next);
  };
  function reset() {
    setFilters(scope); // Clear keeps the chosen student
    setToast(null);
    run(scope);
  }
  function decided(updated) {
    setSelectedId(null);
    run();
    notify('success', updated.message || (updated.decision?.status === 'approved' ? 'Request approved successfully.' : 'Request rejected successfully.'));
  }
  const requests = data?.requests || [];
  const selected = requests.find(request => request.id === selectedId) || null;
  const select = id => { setToast(null); setSelectedId(id); };
  const feedback = toast && (toast.kind === 'error'
        ? <ErrorToast key={toast.id} message={toast.message} onDismiss={() => setToast(null)}>
            {toast.problems.length > 0 && <ul>{toast.problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}</ErrorToast>
        : <LoginSuccessToast key={toast.id} topLayer message={toast.message} onDismiss={() => setToast(null)} dismissLabel="Dismiss decision notification" />);

  if (enhanced) return (
    <section className="eh-page">
      <PageHead title="Extra credit-hours requests"/>
      <SearchBar value={filters.studentId} onChange={v => setFilter('studentId')({ target: { value: v } })} onSubmit={() => run()} ariaLabel="Search by student ID" placeholder="Search by student ID, e.g. 61-10007" inputProps={{ inputMode: 'numeric' }} activeCount={Object.entries(filters).filter(([key, value]) => key !== 'studentId' && value).length}>
        <label className="form-field"><span>Requesting advisor</span><select data-native-select value={filters.advisor} onChange={setFilter('advisor')}>
            <option value="">All advisors</option>{options.advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}
          </select></label>
          <label className="form-field"><span>Coordinator decision</span><select data-native-select value={filters.decision} onChange={setFilter('decision')}>
            <option value="">All decisions</option>{options.decisions.map(value => <option key={value} value={value}>{label(DECISION_LABELS, value)}</option>)}
          </select></label>
          <label className="form-field"><span>Settlement option</span><select data-native-select value={filters.settlementOption} onChange={setFilter('settlementOption')}>
            <option value="">Any option</option>{options.settlementOptions.map(value => <option key={value} value={value}>{label(OPTION_LABELS, value)}</option>)}
            <option value="none">Not chosen yet</option>
          </select></label>
          <label className="form-field"><span>Settlement status</span><select data-native-select value={filters.settlementStatus} onChange={setFilter('settlementStatus')}>
            <option value="">Any status</option>{options.settlementStatuses.map(value => <option key={value} value={value}>{label(STATUS_LABELS, value)}</option>)}
          </select></label>
        <ClearButton className="secondary-button" disabled={!Object.entries(filters).some(([key, value]) => value && value !== scope[key])} onClear={reset}>Clear</ClearButton>
      </SearchBar>
      <Directory label="Extra credit-hours requests" head={`${data?.total ?? requests.length} ${data?.total === 1 ? 'request' : 'requests'}`} loading={busy} loadingLabel="Loading extra-hours requests…" empty={data?.message || 'There are no extra-hours requests yet.'}
        columns={['Student', 'Student ID', 'Advisor', 'Requested courses', 'Cost', 'Settlement', 'Submitted', 'Decision']} template="minmax(190px, 1.2fr) minmax(100px, .6fr) minmax(130px, .8fr) minmax(130px, .8fr) minmax(100px, .6fr) minmax(130px, .8fr) minmax(110px, .6fr) minmax(95px, .5fr)"
        rows={requests.map(r => ({ id: r.id, name: r.student.name || '—', sub: `${r.student.studentId || '—'} · ${money(r.cost.total, r.cost.currency)}`, cells: [r.student.studentId || '—', r.advisor.name || '—', <>{r.requestedCourses.map(c => c.code).join(', ')}<small>{r.requestedHours} extra hours</small></>, money(r.cost.total, r.cost.currency), <>{(r.settlement.statuses?.length ? r.settlement.statuses : [label(STATUS_LABELS, r.settlement.status)]).join(' · ')}{r.settlement.option && <small>{label(OPTION_LABELS, r.settlement.option)}</small>}</>, formatDate(r.submittedAt)], badge: [label(DECISION_LABELS, r.decision.status), TONES[r.decision.status]], label: 'View request for ' + (r.student.name || r.student.studentId) }))}
        selectedId={selectedId} onSelect={row => row.id === selectedId ? setSelectedId(null) : select(row.id)} onBackToList={() => setSelectedId(null)} detailLabel="Extra credit-hours request details"
        detail={selected && <>
          <DetailHead name={selected.student.name || '—'} kicker="EXTRA CREDIT-HOURS REQUEST" sub={`${selected.student.studentId || '—'} · ${selected.student.email || ''}`} onClose={() => setSelectedId(null)} closeLabel="Close request details"/>
          <div className="admin-directory-content"><Details key={selected.id} request={selected} onClose={() => setSelectedId(null)} root={root} token={token} onDecided={decided} base={base} onNotify={notify}/></div>
        </>}/>
      {feedback}
    </section>
  );

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra credit-hours requests</div>
          <h1>Extra credit-hours requests</h1>

        </div>
        <span className="status-chip">Available</span>
      </div>

      <form className="gp-form rr-filter-card eh-filter-card sb-host" onSubmit={event => { event.preventDefault(); run(); }}>
        <SearchBar value={filters.studentId} onChange={v => setFilter('studentId')({ target: { value: v } })} onSubmit={() => run()} ariaLabel="Search by student ID" placeholder="Search by student ID, e.g. 61-10007" inputProps={{ inputMode: 'numeric' }} activeCount={Object.entries(filters).filter(([key, value]) => key !== 'studentId' && value).length}>
        <div className="rr-filter-fields eh-filter-fields" id="extra-hours-request-filters">
          <label className="form-field"><span>Requesting advisor</span><select data-native-select value={filters.advisor} onChange={setFilter('advisor')}>
            <option value="">All advisors</option>{options.advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}
          </select></label>
          <label className="form-field"><span>Coordinator decision</span><select data-native-select value={filters.decision} onChange={setFilter('decision')}>
            <option value="">All decisions</option>{options.decisions.map(value => <option key={value} value={value}>{label(DECISION_LABELS, value)}</option>)}
          </select></label>
          <label className="form-field"><span>Settlement option</span><select data-native-select value={filters.settlementOption} onChange={setFilter('settlementOption')}>
            <option value="">Any option</option>{options.settlementOptions.map(value => <option key={value} value={value}>{label(OPTION_LABELS, value)}</option>)}
            <option value="none">Not chosen yet</option>
          </select></label>
          <label className="form-field"><span>Settlement status</span><select data-native-select value={filters.settlementStatus} onChange={setFilter('settlementStatus')}>
            <option value="">Any status</option>{options.settlementStatuses.map(value => <option key={value} value={value}>{label(STATUS_LABELS, value)}</option>)}
          </select></label>
          <div className="rr-filter-actions"><ClearButton className="secondary-button rr-clear-button" disabled={!Object.entries(filters).some(([key, value]) => value && value !== scope[key])} onClear={reset}>Clear</ClearButton></div>
        </div>
        </SearchBar>
      </form>

      {busy && (
        <div className="gp-loading">
          <span className="transcript-spinner" /> Loading extra-hours requests…
        </div>
      )}

      {!busy && data && requests.length === 0 && (
        <div className="gp-empty">{data.message || 'There are no extra-hours requests yet.'}</div>
      )}

      {!busy && requests.length > 0 && (
        <>
          <div className="gp-summary">
            <b>Results</b>
            <span>
              {data.total} {data.total === 1 ? 'request' : 'requests'} · view a request for details
            </span>
          </div>
          <div className="eh-requests-results">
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
                    <th>Details</th>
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
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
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
                      <td><button type="button" className="secondary-button rr-view-button" aria-label={'View request for ' + (r.student.name || r.student.studentId)} onClick={event => { event.stopPropagation(); select(r.id); }}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

          </div>
        </>
      )}
      {selected && <Details key={selected.id} request={selected} onClose={() => setSelectedId(null)} root={root} token={token}
        onDecided={decided} base={base} feedback={feedback} onConfirm={(message, action) => setConfirmation({ message, action })} onNotify={notify} />}
      {confirmation && <DecisionConfirmation message={confirmation.message} onCancel={() => setConfirmation(null)}
        onConfirm={() => { const action = confirmation.action; setConfirmation(null); action(); }} />}

      {!selected && feedback}
    </section>
  );
}
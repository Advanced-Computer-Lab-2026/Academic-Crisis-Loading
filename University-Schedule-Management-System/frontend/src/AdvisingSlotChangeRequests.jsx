import { Directory, DetailHead, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';
import CourseSelect from './CourseSelect.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';
import './slot-change-details.css';

const EMPTY_FILTERS = { search: '', status: '', course: '', advisorId: '', submittedAt: '' };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

export default function AdvisingSlotChangeRequests({ base, token, user, studentId = '' }) {
  const enhanced = useEnhanced();
  const API = `${String(base || '').replace(/\/$/, '')}/api/advising-slot-changes`;
  const isCoordinator = String(user?.role || '').replace(/_/g, '-') === 'coordinator';
  const isAdvisor = String(user?.role || '').replace(/_/g, '-') === 'advisor';
  const advisorName = user?.fullName || user?.name || user?.email || 'Advisor';

  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [courseOptions, setCourseOptions] = useState([]); // every course in the requests this user can see, for the Course code filter
  const [selectedId, setSelectedId] = useState(null);
  const [selectedRow, setSelectedRow] = useState(null);
  const [details, setDetails] = useState(null);
  const [replacementGroupNumber, setReplacementGroupNumber] = useState('');
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS, search: studentId || '' });
  // A student chosen in the hub fills the search box straight away.
  useEffect(() => { setFilters(f => ({ ...f, search: studentId || '' })); }, [studentId]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [responseNote, setResponseNote] = useState('');
  const [decisionToConfirm, setDecisionToConfirm] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null); // { type: 'error' | 'success', text }

  async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers
      }
    });
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) throw new Error('The server returned a non-JSON response. Check the API route and backend connection.');
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Request failed');
    return data;
  }

  // Always pass the filters explicitly so "Clear" never uses stale state.
  async function loadRequests(f = filters) {
    try {
      setLoading(true);
      setNotice(null);
      const params = new URLSearchParams();
      Object.entries(f).forEach(([k, v]) => {
        if (!v || (k === 'advisorId' && !isCoordinator)) return;
        if (k === 'submittedAt') {
          const localNoon = new Date(`${v}T12:00:00`);
          params.append('submittedAt', v);
          params.append('timezoneOffset', String(localNoon.getTimezoneOffset()));
        } else {
          params.append(k, v);
        }
      });
      const data = await apiRequest(`${API}?${params}`);
      setRequests((data.requests || []).filter(r => !studentId || r.student?.studentId === studentId));
      if (data.advisors) setAdvisors(data.advisors);
    } catch (error) {
      setNotice({ type: 'error', text: error.message });
    } finally {
      setLoading(false);
    }
  }

  // Course code filter: built once from all visible requests, so the list does not shrink while other filters are applied.
  useEffect(() => {
    let cancelled = false;
    apiRequest(API).then(data => {
      if (cancelled) return;
      const byCode = new Map();
      for (const r of data.requests || []) if (r.course?.code && !byCode.has(r.course.code)) byCode.set(r.course.code, r.course.name || '');
      setCourseOptions([...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })));
    }).catch(() => { if (!cancelled) setCourseOptions([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, token]);

  async function openRequest(request) {
    try {
      setLoading(true);
      setNotice(null);
      setSelectedId(request._id);
      setSelectedRow(request);
      setDetails(null);
      const data = await apiRequest(`${API}/${request._id}`);
      setDetails(data);
      setResponseNote('');
      setReplacementGroupNumber(''); // the approver picks the replacement; the student only gives a preference note
    } catch (error) {
      setSelectedId(null);
      setSelectedRow(null);
      setNotice({ type: 'error', text: error.message });
    } finally {
      setLoading(false);
    }
  }

  function closeDetails() {
    setSelectedId(null);
    setSelectedRow(null);
    setDetails(null);
    setResponseNote('');
    setReplacementGroupNumber('');
  }

  async function submitDecision(decision) {
    if (!selectedId || !details) return;
    try {
      setLoading(true);
      setNotice(null);
      const body = { decision, responseNote };
      if (decision === 'approve') {
        body.replacementGroupNumber = Number(replacementGroupNumber); // the group chosen in the window
      }
      const data = await apiRequest(`${API}/${selectedId}/decision`, { method: 'PATCH', body: JSON.stringify(body) });
      closeDetails();
      await loadRequests();
      setSuccessMessage(data.message || `Request ${decision === 'approve' ? 'approved' : 'rejected'} successfully.`);
    } catch (error) {
      setNotice({ type: 'error', text: error.message });
      // capacity / clashes may have changed: refresh the comparison
      if (selectedId) {
        try { setDetails(await apiRequest(`${API}/${selectedId}`)); } catch { /* keep old details */ }
      }
    } finally {
      setLoading(false);
    }
  }

  function confirmDecision() {
    const decision = decisionToConfirm;
    setDecisionToConfirm('');
    if (decision) submitDecision(decision);
  }

  const setFilter = (key) => (e) => setFilters((old) => ({ ...old, [key]: e.target.value }));

  useEffect(() => {
    const timer = setTimeout(() => loadRequests(filters), 300);
    return () => clearTimeout(timer);
    // Requests update as the search text is entered or edited, and when filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const isPending = details?.request?.status === 'pending';
  // Approved: the group that was given. Pending: the group being chosen in this window. Rejected / withdrawn: none.
  const recordedReplacementGroup = details?.request?.status === 'approved' ? details.request.replacementSlot?.groupNumber : null;
  const selectedReplacementGroup = recordedReplacementGroup ?? replacementGroupNumber;
  const requestedAlternative = details?.alternatives?.find(
    (a) => Number(a.groupNumber) === Number(selectedReplacementGroup)
  );
  const canApprove =
    !loading && isPending && requestedAlternative && requestedAlternative.remainingSeats > 0 &&
    !requestedAlternative.hasClashes && details.request.offeringPublished && !details.request.currentGroupChanged;

  const filterFields = <>
          <label className="form-field"><span>Request status</span>
            <select data-native-select value={filters.status} onChange={setFilter('status')}>
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="withdrawn">Withdrawn</option>
            </select>
          </label>
          <CourseSelect label="Course code" options={filters.course && !courseOptions.some(([code]) => code === filters.course) ? [...courseOptions, [filters.course, '']] : courseOptions}
            value={filters.course} onChange={course => setFilters(old => ({ ...old, course }))}/>
          {isCoordinator && (
            <label className="form-field"><span>Advisor</span>
              <select data-native-select value={filters.advisorId} onChange={setFilter('advisorId')}>
                <option value="">All advisors</option>
                {advisors.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.email})</option>)}
              </select>
            </label>
          )}
          {isAdvisor && (
            <label className="form-field"><span>Advisor</span>
              <select data-native-select value="me" disabled title="Advisors see the requests of their own students only">
                <option value="me">{advisorName}</option>
              </select>
            </label>
          )}
          <label className="form-field"><span>Submitted at</span>
            <input type="date" value={filters.submittedAt} onChange={setFilter('submittedAt')} />
          </label>
          <ClearButton className="secondary-button" disabled={loading || !Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY_FILTERS)}>Clear</ClearButton>
  </>;
  const STATUS_TONES = { pending: 'amber', approved: 'green', rejected: 'red', withdrawn: 'neutral' };
  // Requirements 40 / 47: the student asks for a change (with an optional preference note); approval selects the exact replacement.
  const choosingReplacement = isPending;
  const decidedWithoutReplacement = !isPending && details?.request?.status !== 'approved';
  const approveBlocker = !details || !isPending ? '' :
    details.request.currentGroupChanged ? 'The student’s group changed since this request was submitted.' :
    !details.request.offeringPublished ? 'The course offering is no longer published.' :
    !requestedAlternative ? 'Choose a replacement group to approve.' :
    requestedAlternative.remainingSeats <= 0 ? 'The replacement group has no seats left.' :
    requestedAlternative.hasClashes ? 'The replacement group clashes with the student’s timetable.' : '';
  const SlotRows = ({ slots }) => slots?.length ? <ul className="scr-slots">{slots.map(slot => <li key={slot.id}>
    <span className="scr-day">{String(slot.day || '').slice(0, 3)}</span>
    <span className="scr-time">{slot.startTime} – {slot.endTime}</span>
    <span className="scr-room">{slot.room || 'Room not specified'}</span>
  </li>)}</ul> : <p className="scr-muted">No meeting times recorded.</p>;

  const requestDetails = !details ? <Loading label="Loading request details…"><div className="workflow-state">Loading request details…</div></Loading> : <div className="scr">
    <section className="scr-summary" aria-label="Request summary">
      <div className="scr-summary-top">
        <span className={`admin-directory-badge ${STATUS_TONES[details.request.status] || 'neutral'}`}>{cap(details.request.status)}</span>
        <span className="scr-activity">{cap(details.request.activityType)}</span>
      </div>
      <dl className="scr-facts">
        <div><dt>Student ID</dt><dd>{details.student?.studentId || 'N/A'}</dd></div>
        <div><dt>Advisor</dt><dd>{selectedRow?.advisor?.name || '—'}</dd></div>
        <div><dt>Submitted</dt><dd>{details.request.submittedAt ? new Date(details.request.submittedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</dd></div>
      </dl>
    </section>

    {details.request.preferenceNote && <blockquote className="scr-quote"><span>Student’s preference</span><p>{details.request.preferenceNote}</p></blockquote>}

    {isPending && details.request.currentGroupChanged && <div className="scr-alert" role="alert"><b>The student’s group changed since this request was submitted</b><p>This request can no longer be approved. You can reject it.</p></div>}
    {isPending && !details.request.offeringPublished && <div className="scr-alert" role="alert"><b>The course offering is no longer published</b></div>}

    <section className="scr-compare" aria-label="Current slot and replacement">
      <article className="scr-slot-card is-current">
        <header><span className="scr-label">Current</span><b>Group {details.currentSlot?.groupNumber ?? 'N/A'}</b></header>
        <SlotRows slots={details.currentSlot?.slots}/>
      </article>
      <span className="scr-arrow" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
      <article className={`scr-slot-card is-replacement${requestedAlternative ? (requestedAlternative.hasClashes || requestedAlternative.remainingSeats <= 0 ? ' is-bad' : ' is-good') : ''}`}>
        <header><span className="scr-label">{details.request.status === 'approved' ? 'Approved replacement' : 'Replacement'}</span><b>{selectedReplacementGroup === '' || selectedReplacementGroup == null ? (decidedWithoutReplacement ? 'None' : 'Not chosen') : `Group ${selectedReplacementGroup}`}</b></header>
        {choosingReplacement && <label className="scr-select"><span className="sr-only">Replacement group</span>
          <select data-native-select required value={replacementGroupNumber} onChange={event => setReplacementGroupNumber(event.target.value)}>
            <option value="">Choose an available group</option>
            {details.alternatives?.map(alternative => <option key={alternative.groupNumber} value={alternative.groupNumber}>Group {alternative.groupNumber} · {alternative.remainingSeats} seats{alternative.hasClashes ? ' · clash' : ''}</option>)}
          </select>
        </label>}
        {selectedReplacementGroup === '' || selectedReplacementGroup == null ? <p className="scr-muted">{decidedWithoutReplacement ? `No replacement: the request was ${details.request.status}.` : 'Pick a group from the alternatives below.'}</p>
          : requestedAlternative ? <>
            <div className="scr-pills">
              <span className={`scr-pill ${requestedAlternative.remainingSeats > 0 ? 'is-good' : 'is-bad'}`}>{requestedAlternative.remainingSeats} {requestedAlternative.remainingSeats === 1 ? 'seat' : 'seats'} left</span>
              <span className={`scr-pill ${requestedAlternative.hasClashes ? 'is-bad' : 'is-good'}`}>{requestedAlternative.hasClashes ? 'Timetable clash' : 'No clashes'}</span>
            </div>
            <SlotRows slots={requestedAlternative.slots}/>
            {requestedAlternative.hasClashes && <ul className="scr-clashes">{requestedAlternative.clashes.map((c, i) => <li key={i}><b>{c.first.courseCode}</b> ({c.first.type}) overlaps <b>{c.second.courseCode}</b> ({c.second.type}) on {c.first.day}, {c.first.startTime}–{c.first.endTime} / {c.second.startTime}–{c.second.endTime}</li>)}</ul>}
          </> : <p className="scr-alert-inline">The requested replacement group no longer exists.</p>}
      </article>
    </section>

    {details.alternatives?.length > 0 && <section className="scr-section" aria-labelledby="scr-alt-title">
      <h3 id="scr-alt-title">Available alternatives <span>{details.alternatives.length}</span></h3>
      <div className="scr-alts">{details.alternatives.map(a => {
        const chosen = Number(a.groupNumber) === Number(selectedReplacementGroup);
        const body = <>
          <span className="scr-alt-group">Group {a.groupNumber}</span>
          <span className="scr-alt-times">{a.slots.map(s => `${String(s.day || '').slice(0, 3)} ${s.startTime}–${s.endTime}`).join(' · ') || 'No meetings recorded'}</span>
          <span className={`scr-pill ${a.remainingSeats > 0 ? 'is-good' : 'is-bad'}`}>{a.remainingSeats} seats</span>
          <span className={`scr-pill ${a.hasClashes ? 'is-bad' : 'is-good'}`}>{a.hasClashes ? 'Clash' : 'No clash'}</span>
        </>;
        return choosingReplacement
          ? <button type="button" key={a.groupNumber} className={`scr-alt${chosen ? ' is-chosen' : ''}`} aria-pressed={chosen} onClick={() => setReplacementGroupNumber(current => current === String(a.groupNumber) ? '' : String(a.groupNumber))}>{body}</button>
          : <div key={a.groupNumber} className={`scr-alt${chosen ? ' is-chosen' : ''}`}>{body}{chosen && <span className="scr-alt-tag">Approved</span>}</div>;
      })}</div>
    </section>}

    <section className="scr-section scr-decision" aria-labelledby="scr-decision-title">
      <h3 id="scr-decision-title">{isPending ? 'Your decision' : 'Decision'}</h3>
      {isPending ? <>
        <label className="scr-note"><span>Response note <i>optional</i></span>
          <textarea rows="3" maxLength={500} placeholder="Add a note the student will see with your decision…" value={responseNote} onChange={e => setResponseNote(e.target.value)}/>
          <small>{responseNote.length} / 500</small>
        </label>
        {approveBlocker && <p className="scr-blocker"><span aria-hidden="true">!</span>{approveBlocker}</p>}
        <div className="scr-actions">
          <button type="button" className="scr-btn is-reject" onClick={() => setDecisionToConfirm('reject')} disabled={loading}>Reject</button>
          <button type="button" className="scr-btn is-approve" onClick={() => setDecisionToConfirm('approve')} disabled={!canApprove}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>Approve{selectedReplacementGroup !== '' && selectedReplacementGroup != null ? ` group ${selectedReplacementGroup}` : ''}</button>
        </div>
      </> : <div className={`scr-outcome tone-${STATUS_TONES[details.request.status] || 'neutral'}`}>
        <b>{cap(details.request.status)}</b>
        <p>{details.request.responseNote || 'No response note provided.'}</p>
      </div>}
    </section>
  </div>;
  const decisionDialog = decisionToConfirm && details && (
        <AccountStatusConfirmation
          message={`Are you sure you want to ${decisionToConfirm} the request for ${details.student?.name || 'this student'} (${details.course?.code || 'this course'})?`}
          dismissLabel="Close request decision confirmation"
          onCancel={() => setDecisionToConfirm('')}
          onConfirm={confirmDecision}
        />
      );
  const successToast = successMessage && (
        <LoginSuccessToast
          key={successMessage}
          topLayer
          message={successMessage}
          onDismiss={() => setSuccessMessage('')}
          dismissLabel="Dismiss request decision message"
        />
      );
  const TONES = { pending: 'amber', approved: 'green', rejected: 'red' };

  if (enhanced) return (
    <section className="eh-page slot-change-page coordinator-review-page">
      <PageHead title="Slot change requests"/>
      <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search requests" placeholder="Search by student ID, student name or course code" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>{filterFields}</SearchBar>
      <Directory label="Submitted requests" head={`${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`} loading={loading} loadingLabel="Loading requests…" empty="There are no slot-change requests matching your search and filters."
        columns={['Student', 'Student ID', 'Course', 'Submitted', 'Status']} template="minmax(220px, 1.4fr) minmax(120px, .8fr) minmax(200px, 1.4fr) minmax(110px, .7fr) minmax(110px, .6fr)"
        rows={requests.map(r => ({ id: r._id, request: r, name: r.student?.name || 'N/A', sub: `${r.student?.studentId || 'N/A'} · ${r.course?.code || 'N/A'}`, cells: [r.student?.studentId || 'N/A', <><b>{r.course?.code || 'N/A'}</b> {r.course?.name || cap(r.activityType)}</>, r.submittedAt ? new Date(r.submittedAt).toLocaleDateString() : '—'], badge: [cap(r.status), TONES[r.status]], label: `View ${r.course?.code || 'course'} request from ${r.student?.name || 'student'}` }))}
        selectedId={selectedId} onSelect={row => openRequest(row.request)} onBackToList={() => !loading && closeDetails()} detailLabel="Request details"
        detail={selectedId && <>
          <DetailHead name={selectedRow?.student?.name || 'N/A'} kicker="REQUEST DETAILS" sub={details ? `${details.course?.code} · ${details.course?.name}` : selectedRow?.student?.studentId} onClose={() => !loading && closeDetails()} closeLabel="Close request details"/>
          <div className="admin-directory-content" aria-busy={loading}>{requestDetails}</div>
        </>}/>
      {notice?.type === 'error' && <ErrorDialog message={notice.text} onClose={() => setNotice(null)}/>}
      {decisionDialog}{successToast}
    </section>
  );

  return (
    <div className="feature-view slot-change-page">
      <div className="feature-view-head">
        <div>
          <div className="eyebrow">{isCoordinator ? 'COORDINATOR WORKSPACE' : 'ADVISOR WORKSPACE'}</div>
          <h1>Slot change requests</h1>

        </div>
      </div>

      {notice && !selectedId && (
        <div className={`notice ${notice.type === 'error' ? 'error-notice' : 'success-notice'}`} role={notice.type === 'error' ? 'alert' : 'status'}>
          <span className="notice-icon">{notice.type === 'error' ? '!' : '✓'}</span>
          <div><b>{notice.type === 'error' ? 'We couldn’t complete that' : 'Done'}</b><p>{notice.text}</p></div>
        </div>
      )}

      {/* Search and filters (reqs 44, 45) */}
      <section className="action-card advising-request-search sb-host" style={{ marginTop: 20 }}>
        <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search requests" placeholder="Search by student ID, student name or course code" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>
        {filterFields}
        </SearchBar>
      </section>

      {/* Requests list (req 43, 46) */}
      <section className="action-card" style={{ marginTop: 18 }}>
        <div className="result-heading">
          <h3>Submitted requests</h3>
          <span>{requests.length} {requests.length === 1 ? 'request' : 'requests'}</span>
        </div>

        {loading && !requests.length && <div className="workflow-state">Loading requests…</div>}

        {!loading && requests.length === 0 && (
          <div className="empty-feature">
            <div className="empty-icon">i</div>
            <div><b>No requests found</b><p>There are no slot-change requests matching your search and filters.</p></div>
          </div>
        )}

        {requests.length > 0 && (
          <div className="advising-request-list">
            {requests.map((r) => (
              <div className="advising-request-item" key={r._id}>
                <button type="button" className="advising-request-row" onClick={() => openRequest(r)} disabled={loading} aria-label={`View ${r.course?.code || 'course'} request from ${r.student?.name || 'student'}`}>
                  <span className="advising-request-person"><b>{r.student?.name || 'N/A'}</b><small>{r.student?.studentId || 'N/A'}</small></span>
                  <span className="advising-request-course"><b>{r.course?.code || 'N/A'}</b><small>{r.course?.name || cap(r.activityType)}</small></span>
                  <span className="advising-request-status-cell"><small>Status</small><span className={`status-chip advising-status status-${String(r.status || '').toLowerCase()}`}>{cap(r.status)}</span></span>
                  <span className="advising-request-date-cell"><small>Submitted</small><b className="advising-request-date">{r.submittedAt ? new Date(r.submittedAt).toLocaleDateString() : '—'}</b></span>
                  <span className="advising-request-chevron" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Details + comparison (reqs 46, 47, 48) */}
      {selectedId && (
        <div className="schedule-change-backdrop advising-details-backdrop" onClick={() => !loading && closeDetails()}>
        <section className="schedule-change-modal advising-request-modal" role="dialog" aria-modal="true" aria-labelledby="advising-request-modal-title" onClick={event => event.stopPropagation()}>
          <button type="button" className="modal-close" aria-label="Close request details" onClick={closeDetails} disabled={loading}>×</button>
          <div className="action-card-head">
            <div><h2 id="advising-request-modal-title">Request details</h2>{details && <p>{details.course?.code} · {details.course?.name}</p>}</div>
          </div>
          {notice?.type === 'error' && <div className="notice error-notice advising-modal-error" role="alert"><span className="notice-icon">!</span><p>{notice.text}</p></div>}
          {requestDetails}
        </section>
        </div>
      )}
      {decisionDialog}{successToast}
    </div>
  );
}
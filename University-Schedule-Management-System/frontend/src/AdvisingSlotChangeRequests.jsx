import { Directory, DetailHead, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';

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
      setReplacementGroupNumber(data.request?.toGroupNumber == null ? '' : String(data.request.toGroupNumber));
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
        body.replacementGroupNumber = details.request.toGroupNumber ?? Number(replacementGroupNumber);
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
  const recordedReplacementGroup = details?.request?.status === 'approved'
    ? details.request.replacementSlot?.groupNumber
    : details?.request?.toGroupNumber;
  const selectedReplacementGroup = recordedReplacementGroup ?? replacementGroupNumber;
  const requestedAlternative = details?.alternatives?.find(
    (a) => Number(a.groupNumber) === Number(selectedReplacementGroup)
  );
  const canApprove =
    !loading && isPending && requestedAlternative && requestedAlternative.remainingSeats > 0 &&
    !requestedAlternative.hasClashes && details.request.offeringPublished && !details.request.currentGroupChanged;

  const SlotCards = ({ slots, title }) => (
    <div className="data-cards">
      {slots.map((slot) => (
        <div className="data-card" key={slot.id}>
          <h3>{title}</h3>
          <div className="data-pair"><span>Day</span><b>{slot.day}</b></div>
          <div className="data-pair"><span>Time</span><b>{slot.startTime} - {slot.endTime}</b></div>
          <div className="data-pair"><span>Room</span><b>{slot.room || 'Not specified'}</b></div>
        </div>
      ))}
    </div>
  );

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
          <label className="form-field"><span>Course code</span>
            <input type="text" placeholder="e.g. CSEN 701" value={filters.course} onChange={setFilter('course')} />
          </label>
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
              <input type="text" value={advisorName} readOnly aria-readonly="true" />
            </label>
          )}
          <label className="form-field"><span>Submitted at</span>
            <input type="date" value={filters.submittedAt} onChange={setFilter('submittedAt')} />
          </label>
          <ClearButton className="secondary-button" disabled={loading || !Object.values(filters).some(Boolean)} onClear={() => setFilters(EMPTY_FILTERS)}>Clear</ClearButton>
  </>;
  const requestDetails = !details ? <Loading label="Loading request details…"><div className="workflow-state">Loading request details…</div></Loading> : <>

          <div className="data-cards">
            <div className="data-card">
              <h3>Student</h3>
              <div className="data-pair"><span>Name</span><b>{details.student?.name || 'N/A'}</b></div>
              <div className="data-pair"><span>Student ID</span><b>{details.student?.studentId || 'N/A'}</b></div>
              <div className="data-pair"><span>Advisor</span><b>{selectedRow?.advisor?.name || '—'}</b></div>
              <div className="data-pair"><span>Submitted</span><b>{details.request.submittedAt ? new Date(details.request.submittedAt).toLocaleString() : '—'}</b></div>
            </div>
            <div className="data-card">
              <h3>Course</h3>
              <div className="data-pair"><span>Course</span><b>{details.course?.code} - {details.course?.name}</b></div>
                <div className="data-pair"><span>Activity</span><b>{cap(details.request.activityType)}</b></div>
              <div className="data-pair"><span>Status</span><b>{cap(details.request.status)}</b></div>
            </div>
          </div>
          {details.request.preferenceNote && (
              <div className="notice" role="note"><b>Student preference:</b> {details.request.preferenceNote}</div>
          )}

          {isPending && details.request.currentGroupChanged && (
            <div className="notice error-notice"><span className="notice-icon">!</span>
              <div><b>The student’s group changed since this request was submitted</b>
                <p>This request can no longer be approved. You can reject it.</p></div></div>
          )}
          {isPending && !details.request.offeringPublished && (
            <div className="notice error-notice"><span className="notice-icon">!</span>
              <div><b>The course offering is no longer published</b></div></div>
          )}

          <div className="result-panel">
            <div className="result-heading"><h3>Current slot</h3><span>Group {details.currentSlot?.groupNumber ?? 'N/A'}</span></div>
            {details.currentSlot?.slots?.length
              ? <SlotCards slots={details.currentSlot.slots} title="Current schedule" />
              : <p className="muted">No current slot information available.</p>}
          </div>

          <div className="result-panel">
            <div className="result-heading">
              <h3>{selectedReplacementGroup === '' || selectedReplacementGroup == null ? 'Replacement options' : 'Requested replacement'}</h3>
              {selectedReplacementGroup !== '' && selectedReplacementGroup != null && <span>Group {selectedReplacementGroup}</span>}
            </div>
            {isPending && details.request.toGroupNumber == null && (
              <label className="form-field">
                <span>Replacement group</span>
                <select
                  required
                  value={replacementGroupNumber}
                  onChange={(event) => setReplacementGroupNumber(event.target.value)}
                >
                  <option value="">Choose an available group</option>
                  {details.alternatives?.map((alternative) => (
                    <option key={alternative.groupNumber} value={alternative.groupNumber}>
                      Group {alternative.groupNumber} · {alternative.remainingSeats} seats remaining
                      {alternative.hasClashes ? ' · timetable clash' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selectedReplacementGroup === '' || selectedReplacementGroup == null ? (
              null
            ) : requestedAlternative ? (
              <>
                <div className="data-cards">
                  <div className="data-card">
                    <h3>Capacity</h3>
                    <div className="data-pair"><span>Remaining seats</span><b>{requestedAlternative.remainingSeats}</b></div>
                  </div>
                </div>
                <SlotCards slots={requestedAlternative.slots} title="Replacement schedule" />

                <div className="result-heading" style={{ marginTop: 14 }}><h3>Timetable clash check</h3></div>
                {requestedAlternative.hasClashes ? (
                  <div className="notice error-notice"><span className="notice-icon">!</span>
                    <div><b>Timetable clash detected</b>
                      {requestedAlternative.clashes.map((c, i) => (
                        <p key={i}>
                          {c.first.courseCode} ({c.first.type}) conflicts with {c.second.courseCode} ({c.second.type}) on {c.first.day}:{' '}
                          {c.first.startTime}-{c.first.endTime} / {c.second.startTime}-{c.second.endTime}
                        </p>
                      ))}
                    </div></div>
                ) : (
                  <div className="notice success-notice"><span className="notice-icon">✓</span>
                    <div><b>No timetable clashes detected</b></div></div>
                )}
              </>
            ) : (
              <div className="notice error-notice"><span className="notice-icon">!</span>
                <div><b>Replacement unavailable</b><p>The requested replacement group no longer exists.</p></div></div>
            )}

            {details.alternatives?.length > 0 && (
              <>
                <div className="result-heading" style={{ marginTop: 14 }}><h3>All available alternatives</h3></div>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Group</th><th>Meetings</th><th>Remaining seats</th><th>Clashes</th></tr></thead>
                    <tbody>
                      {details.alternatives.map((a) => (
                        <tr key={a.groupNumber}>
                          <td>{a.groupNumber}{Number(a.groupNumber) === Number(selectedReplacementGroup) ? ' (requested)' : ''}</td>
                          <td>{a.slots.map((s) => `${s.day} ${s.startTime}-${s.endTime}`).join(', ')}</td>
                          <td>{a.remainingSeats}</td>
                          <td>{a.hasClashes ? 'Yes' : 'None'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="result-panel">
            <div className="result-heading"><h3>Advisor response</h3></div>
            {isPending ? (
              <>
                <label className="form-field"><span>Response note (optional)</span>
                  <textarea rows="3" maxLength={500} placeholder="Enter an optional response note…" value={responseNote} onChange={(e) => setResponseNote(e.target.value)} />
                </label>
                <div className="advising-decision-actions">
                  <button type="button" className="advising-approve-button" onClick={() => setDecisionToConfirm('approve')} disabled={!canApprove}>Approve request</button>
                  <button type="button" className="advising-reject-button" onClick={() => setDecisionToConfirm('reject')} disabled={loading}>Reject request</button>
                </div>
              </>
            ) : (
              <div className="data-card">
                <div className="data-pair"><span>Decision</span><b>{cap(details.request.status)}</b></div>
                <div className="data-pair"><span>Response note</span><b>{details.request.responseNote || 'No response note provided.'}</b></div>
              </div>
            )}
          </div>

          </>;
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
    <section className="eh-page slot-change-page">
      <PageHead title="Slot change requests"/>
      <SearchBar value={filters.search} onChange={v => setFilter('search')({ target: { value: v } })} ariaLabel="Search requests" placeholder="Search by student ID, student name or course code" activeCount={Object.entries(filters).filter(([key, value]) => key !== 'search' && value).length}>{filterFields}</SearchBar>
      <Directory label="Submitted requests" head={`${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`} loading={loading} loadingLabel="Loading requests…" empty="There are no slot-change requests matching your search and filters."
        actions={<button type="button" className="secondary-button" onClick={() => loadRequests()} disabled={loading}>Refresh</button>}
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
          <button type="button" className="quiet-button" onClick={() => loadRequests()} disabled={loading}>Refresh</button>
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
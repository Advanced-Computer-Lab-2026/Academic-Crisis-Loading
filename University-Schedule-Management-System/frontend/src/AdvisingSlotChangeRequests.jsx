import { Fragment, useEffect, useRef, useState } from 'react';

const EMPTY_FILTERS = { search: '', status: '', course: '', advisorId: '', fromDate: '', toDate: '' };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

export default function AdvisingSlotChangeRequests({ base, token, user }) {
  const API = `${String(base || '').replace(/\/$/, '')}/api/advising-slot-changes`;
  const isCoordinator = String(user?.role || '').replace(/_/g, '-') === 'coordinator';

  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [details, setDetails] = useState(null);
  const [replacementGroupNumber, setReplacementGroupNumber] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [responseNote, setResponseNote] = useState('');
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
        if (v && (k !== 'advisorId' || isCoordinator)) params.append(k, v);
      });
      const data = await apiRequest(`${API}?${params}`);
      setRequests(data.requests || []);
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
      const data = await apiRequest(`${API}/${request._id}`);
      setSelectedId(request._id);
      setDetails(data);
      setResponseNote('');
      setReplacementGroupNumber(data.request?.toGroupNumber == null ? '' : String(data.request.toGroupNumber));
    } catch (error) {
      setNotice({ type: 'error', text: error.message });
    } finally {
      setLoading(false);
    }
  }

  function closeDetails() {
    setSelectedId(null);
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
      setNotice({ type: 'success', text: data.message || 'Request processed successfully.' });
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

  const setFilter = (key) => (e) => setFilters((old) => ({ ...old, [key]: e.target.value }));

  // search and filter as you change them (no Search button), like the student directory
  const first = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => { closeDetails(); loadRequests(filters); }, first.current ? 0 : 300);
    first.current = false;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const isPending = details?.request?.status === 'pending';
  const selectedReplacementGroup = details?.request?.toGroupNumber ?? replacementGroupNumber;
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

  return (
    <div className="feature-view slot-change-page">
      <div className="feature-view-head">
        <div>
          <div className="eyebrow">{isCoordinator ? 'COORDINATOR WORKSPACE' : 'ADVISOR WORKSPACE'}</div>
          <h1>Slot change requests</h1>
          <p>Review advising students’ requests to change an activity group. Compare the current slot, the student’s preference and available alternatives before deciding.</p>
        </div>
      </div>

      {notice && (
        <div className={`notice ${notice.type === 'error' ? 'error-notice' : 'success-notice'}`} role={notice.type === 'error' ? 'alert' : 'status'}>
          <span className="notice-icon">{notice.type === 'error' ? '!' : '✓'}</span>
          <div><b>{notice.type === 'error' ? 'We couldn’t complete that' : 'Done'}</b><p>{notice.text}</p></div>
        </div>
      )}

      {/* Search and filters (reqs 44, 45) */}
      <section className="student-picker" style={{ marginTop: 20 }}>
        <label className="student-search" style={{ marginTop: 0 }}>
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search requests" placeholder="Search by student ID, student name or course code"
            value={filters.search} onChange={setFilter('search')} />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, alignItems: 'end' }}>
          <label className="form-field"><span>Request status</span>
            <select value={filters.status} onChange={setFilter('status')}>
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="withdrawn">Withdrawn</option>
            </select>
          </label>
          {isCoordinator && (
            <label className="form-field"><span>Advisor</span>
              <select value={filters.advisorId} onChange={setFilter('advisorId')}>
                <option value="">All</option>
                {advisors.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.email})</option>)}
              </select>
            </label>
          )}
          <label className="form-field"><span>Submitted from</span>
            <input type="date" value={filters.fromDate} onChange={setFilter('fromDate')} />
          </label>
          <label className="form-field"><span>Submitted to</span>
            <input type="date" value={filters.toDate} onChange={setFilter('toDate')} />
          </label>
        </div>
        <div className="picker-head" style={{ marginTop: 14 }}>
          <p>{loading ? 'Loading…' : `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`}</p>
          <button type="button" className="quiet-button" onClick={() => setFilters(EMPTY_FILTERS)}>Clear filters</button>
        </div>
      </section>

      {/* Requests list (req 43, 46) + inline details (reqs 46, 47, 48) */}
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
          <div className="data-table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>Student</th><th>Advisor</th><th>Course</th><th>Activity</th>
                  <th>Current group</th><th>Requested group</th><th>Submitted</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => {
                  const open = r._id === selectedId;
                  return (
                    <Fragment key={r._id}>
                      <tr className={`gp-row ${open ? 'open' : ''}`} onClick={() => (open ? closeDetails() : openRequest(r))}>
                        <td><b>{r.student?.name || 'N/A'}</b><small>{r.student?.studentId || 'N/A'}</small></td>
                        <td>{r.advisor?.name || '—'}</td>
                        <td>{r.course?.code || 'N/A'}<small>{r.course?.name}</small></td>
                        <td>{cap(r.activityType)}</td>
                        <td>{r.fromGroupNumber ?? 'Not assigned'}</td>
                        <td>{r.toGroupNumber ?? 'Advisor selects'}</td>
                        <td>{r.submittedAt ? new Date(r.submittedAt).toLocaleDateString() : '—'}</td>
                        <td><span className="status-chip">{cap(r.status)}</span></td>
                        <td className="gp-toggle">{open ? 'Hide ▴' : 'Review ▾'}</td>
                      </tr>
                      {open && (
                        <tr className="gp-detail">
                          <td colSpan={9}>
                            <div style={{ padding: '16px 18px' }}>
                              {details ? (
                                <>
          <div className="action-card-head">
            <div className="action-symbol">i</div>
            <div><h2>Request details</h2><p>Compare the student’s current slot with the requested replacement.</p></div>
          </div>

          <div className="data-cards">
            <div className="data-card">
              <h3>Student</h3>
              <div className="data-pair"><span>Name</span><b>{details.student?.name || 'N/A'}</b></div>
              <div className="data-pair"><span>Student ID</span><b>{details.student?.studentId || 'N/A'}</b></div>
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
              <h3>{details.request.toGroupNumber == null ? 'Replacement options' : 'Requested replacement'}</h3>
              {details.request.toGroupNumber != null && <span>Group {details.request.toGroupNumber}</span>}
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
            {details.request.toGroupNumber == null && !replacementGroupNumber ? (
              <p className="muted">Choose an available group above to compare it with the student’s current schedule.</p>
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
                          <td>{a.groupNumber}{Number(a.groupNumber) === Number(details.request.toGroupNumber) ? ' (requested)' : ''}</td>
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
                <div className="slot-change-actions" style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                  <button type="button" className="action-submit" onClick={() => submitDecision('approve')} disabled={!canApprove}>Approve request</button>
                  <button type="button" className="quiet-button danger-button" onClick={() => submitDecision('reject')} disabled={loading}>Reject request</button>
                </div>
              </>
            ) : (
              <div className="data-card">
                <div className="data-pair"><span>Decision</span><b>{cap(details.request.status)}</b></div>
                <div className="data-pair"><span>Response note</span><b>{details.request.responseNote || 'No response note provided.'}</b></div>
              </div>
            )}
          </div>
                                </>
                              ) : (
                                <div className="workflow-state">Loading request…</div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
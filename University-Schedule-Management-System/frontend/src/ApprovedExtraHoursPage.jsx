import { useCallback, useEffect, useState } from 'react';

const money = (value, currency = 'EGP') =>
  new Intl.NumberFormat('en-EG', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2
  }).format(Number(value) || 0);

const date = value => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? '—'
    : new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium' }).format(parsed);
};

const courseKind = value => ({
  new: 'New course',
  repeated: 'Repeated course'
}[value] || 'Extra-hours course');

export default function ApprovedExtraHoursPage({ base, token }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-requests/me`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message || 'Could not load approved extra-hours requests.');
      setRequests(body.requests || []);
    } catch (err) {
      setRequests([]);
      setError(err.message || 'Could not load approved extra-hours requests.');
    } finally {
      setLoading(false);
    }
  }, [base, token]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests, reload]);

  return (
    <section className="approved-extra-hours-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra hours</div>
          <h1>Extra hours</h1>
          <p>Review approved courses, credit hours, price per hour, subtotals and total cost.</p>
        </div>
        <span className="status-chip">Read only</span>
      </div>

      {error && (
        <div className="notice error-notice approved-extra-hours-error" role="alert">
          <span className="notice-icon">!</span>
          <div>
            <b>We couldn’t load your approved requests</b>
            <p>{error}</p>
            <button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="wallet-loading" role="status">
          <span className="transcript-spinner" />
          <span>Loading approved extra-hours requests…</span>
        </div>
      ) : !error && requests.length === 0 ? (
        <div className="approved-extra-hours-empty">
          <span>EGP</span>
          <b>No approved extra-hours requests yet</b>
          <p>Coordinator-approved requests will appear here with their course-by-course cost breakdown.</p>
        </div>
      ) : !error && (
        <div className="approved-extra-hours-list">
          {requests.map(request => (
            <article className="approved-extra-hours-card" key={request.id}>
              <header className="approved-extra-hours-header">
                <div>
                  <span className="approved-extra-hours-eyebrow">COORDINATOR APPROVED</span>
                  <h2>{request.term?.season || 'Academic term'} {request.term?.academicYear || ''}</h2>
                  <p>Approved {date(request.approvedAt)}</p>
                </div>
                <span className="approved-extra-hours-badge">Approved</span>
              </header>

              <div className="approved-extra-hours-table-wrap">
                <table className="approved-extra-hours-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Course type</th>
                      <th>Credit hours</th>
                      <th>Price per hour</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {request.courses.map((course, index) => (
                      <tr key={`${request.id}-${course.code || index}`}>
                        <td>
                          <b>{course.code || 'Course'}</b>
                          {course.name && <small>{course.name}</small>}
                        </td>
                        <td>{courseKind(course.kind)}</td>
                        <td>{course.hours}</td>
                        <td>{money(course.pricePerHour, request.currency)} / hour</td>
                        <td><b>{money(course.subtotal, request.currency)}</b></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4}>Total cost</td>
                      <td>{money(request.totalCost, request.currency)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {request.response && (
                <div className="approved-extra-hours-response">
                  <b>Coordinator response</b>
                  <p>{request.response}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

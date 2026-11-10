import { useEffect, useState } from 'react';
import './MyExitExamRequestsPage.css';

const statuses = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
function dateLabel(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

export default function MyExitExamRequestsPage({ base, token }) {
  const [state, setState] = useState({ loading: true, requests: [], error: '' });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, requests: [], error: '' });
    async function load() {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/exit-exam-requests/mine`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal
        });
        const data = await response.json();
        if (response.status === 401) throw new Error('Your session is unavailable or has expired. Please sign in again.');
        if (!response.ok) throw new Error(data.message || 'Please try again.');
        if (!controller.signal.aborted) setState({ loading: false, requests: data.requests, error: '' });
      } catch (err) {
        if (!controller.signal.aborted) setState({ loading: false, requests: [], error: err.message || 'Please try again.' });
      }
    }
    load();
    return () => controller.abort();
  }, [base, token, refresh]);

  const { loading, requests, error } = state;
  return <section className="my-exit-exams-page">
    <div className="feature-view-head">
      <div><div className="breadcrumb">University services &rsaquo; Exit-exam requests</div>
        <h1>My exit-exam requests</h1>
        <p>View the status and Coordinator response for requests submitted for you, newest first.</p>
      </div>
      <button type="button" className="secondary-button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button>
    </div>
    {loading && <div className="gp-loading" role="status"><span className="transcript-spinner" />Loading your exit-exam requests...</div>}
    {error && <div className="notice error-notice" role="alert"><div><b>We couldn't load your exit-exam requests</b><p>{error}</p>
      <button type="button" className="secondary-button" onClick={() => setRefresh(value => value + 1)}>Try again</button>
    </div></div>}
    {!loading && !error && !requests.length && <div className="gp-empty" role="status">
      <h2>No exit-exam requests yet</h2><p>Requests submitted for you will appear here with their status and Coordinator response.</p>
    </div>}
    {!loading && !error && requests.length > 0 && <div className="my-exit-exams-list">
      {requests.map(request => <article className="my-exit-exam-card" key={request.id}>
        <header><div><span className="eyebrow">EXIT-EXAM REQUEST</span><h2>{request.course.code || 'Course not recorded'}</h2><p>{request.course.name || 'Course name not recorded'}</p></div>
          <span className={`pill ${request.status}`}>{statuses[request.status] || 'Unknown status'}</span>
        </header>
        <dl className="my-exit-exam-facts">
          <div><dt>Submitted</dt><dd>{dateLabel(request.submittedAt)}</dd></div>
          <div><dt>Submitted by advisor</dt><dd>{request.advisor?.name || request.advisor?.email || 'Not recorded'}</dd></div>
          <div><dt>Credit hours</dt><dd>{request.course.creditHours ?? 'Not recorded'}</dd></div>
        </dl>
        {request.reason && <section className="my-exit-exam-reason"><h3>Request reason</h3><p>{request.reason}</p></section>}
        <section className={`my-exit-exam-response ${request.status}`}>
          <h3>Coordinator response</h3>
          {request.decision ? <>
            <p className="my-exit-exam-decision"><b>{statuses[request.status]}</b> by {request.decision.decidedBy?.name || request.decision.decidedBy?.email || 'the Coordinator'}</p>
            <p className="my-exit-exam-decision-date">Decision date: {dateLabel(request.decision.decidedAt)}</p>
            <p className="my-exit-exam-note">{request.decision.note || 'No response note was provided.'}</p>
          </> : <p>Awaiting Coordinator review. No response yet.</p>}
        </section>
      </article>)}
    </div>}
  </section>;
}

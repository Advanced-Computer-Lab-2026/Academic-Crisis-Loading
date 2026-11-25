import { Directory, Loading, PageHead, initialsOf, markOf, useEnhanced } from './Enhanced.jsx';
import { Icon } from './CourseHubParts.jsx';
import { AcBanner, AcEmpty, AcError } from './AcademicParts.jsx';
import './slot-change.css';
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
  const enhanced = useEnhanced();
  const [state, setState] = useState({ loading: true, requests: [], error: '' });
  const [refresh, setRefresh] = useState(0);
  const [openId, setOpenId] = useState(null);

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
  if (enhanced) {
    const TONES = { pending: 'amber', approved: 'green', rejected: 'red' };
    const open = requests.find(request => request.id === openId);
    const again = () => setRefresh(value => value + 1);
    const banner = <AcBanner icon="edit" kicker="EXIT EXAMS" title="My exit-exam requests" sub={loading ? undefined : `${requests.length} ${requests.length === 1 ? 'request' : 'requests'}`}/>;
    if (error) return <section className="eh-page my-exit-exams-page"><AcError title="We couldn't load your exit-exam requests" onRetry={again}>{error}</AcError></section>;
    if (!loading && !requests.length) return <section className="eh-page my-exit-exams-page"><div className="ac-page">{banner}<AcEmpty icon="edit" title="No exit-exam requests yet">Requests submitted for you will appear here with their status and Coordinator response.</AcEmpty></div></section>;
    return <section className="eh-page my-exit-exams-page">
      <div className="ac-page">{banner}</div>
      <Directory label="Exit-exam requests" head="Your requests" loading={loading} loadingLabel="Loading your exit-exam requests..."
        columns={['Course', 'Submitted by advisor', 'Credit hours', 'Submitted', 'Status']} template="minmax(240px, 1.6fr) minmax(170px, 1fr) minmax(110px, .6fr) minmax(150px, .9fr) minmax(110px, .6fr)"
        rows={requests.map(request => ({ id: request.id, name: `${request.course.code || 'Course not recorded'} · ${request.course.name || 'Course name not recorded'}`, mark: markOf(request.course.code), sub: dateLabel(request.submittedAt), cells: [request.advisor?.name || request.advisor?.email || 'Not recorded', request.course.creditHours ?? 'Not recorded', dateLabel(request.submittedAt)], badge: [statuses[request.status] || 'Unknown status', TONES[request.status]] }))}
        selectedId={openId} onSelect={row => setOpenId(openId === row.id ? null : row.id)} detailLabel="Exit-exam request"
        detail={open && <div className="sc-details" key={open.id}>
          <header className="sc-hero">
            <span className="sc-mark" aria-hidden="true">{markOf(open.course.code)}</span>
            <div><span>EXIT-EXAM REQUEST</span><h2>{open.course.code || 'Course not recorded'}</h2><p>{open.course.name || 'Course name not recorded'}</p></div>
            <button type="button" className="frd-close" aria-label="Close details" onClick={() => setOpenId(null)}><Icon name="close" size={20}/></button>
          </header>
          <div className="sc-details-body">
            <dl className="sc-facts is-four">
              <div className={`is-status is-${TONES[open.status]}`}><dt>Status</dt><dd><i aria-hidden="true"/>{statuses[open.status] || 'Unknown status'}</dd></div>
              <div><dt>Submitted</dt><dd>{dateLabel(open.submittedAt)}</dd></div>
              <div><dt>Submitted by advisor</dt><dd>{open.advisor?.name || open.advisor?.email || 'Not recorded'}</dd></div>
              <div><dt>Credit hours</dt><dd>{open.course.creditHours ?? 'Not recorded'}</dd></div>
            </dl>
            {open.reason && <section className="sc-block"><h3>Request reason</h3><blockquote>{open.reason}</blockquote></section>}
            <section className="sc-block"><h3>Coordinator response</h3>
              <div className={`sc-response is-${TONES[open.status]}`}>
                {open.decision ? <>
                  <header><span aria-hidden="true">{initialsOf(open.decision.decidedBy?.name || open.decision.decidedBy?.email || 'Coordinator')}</span><div><b>{statuses[open.status]} by {open.decision.decidedBy?.name || open.decision.decidedBy?.email || 'the Coordinator'}</b><small>Decision date: {dateLabel(open.decision.decidedAt)}</small></div></header>
                  <p>{open.decision.note || 'No response note was provided.'}</p>
                </> : <p>Awaiting Coordinator review. No response yet.</p>}
              </div>
            </section>
          </div>
        </div>}/>
    </section>;
  }

  return <section className="my-exit-exams-page">
    {enhanced ? <PageHead actions={<button type="button" className="secondary-button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button>}/> : <div className="feature-view-head">
      <div><div className="breadcrumb">University services &rsaquo; Exit-exam requests</div>
        <h1>My exit-exam requests</h1>

      </div>
      <button type="button" className="secondary-button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button>
    </div>}
    {loading && <Loading label="Loading your exit-exam requests..."><div className="gp-loading" role="status"><span className="transcript-spinner" />Loading your exit-exam requests...</div></Loading>}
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

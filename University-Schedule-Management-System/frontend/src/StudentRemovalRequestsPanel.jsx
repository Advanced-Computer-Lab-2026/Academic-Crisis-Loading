import { useEffect, useState } from 'react';

const reasonLabels = {
  'first-makeup': 'First makeup eligibility', 'second-makeup': 'Second makeup eligibility',
  'deferral-157-hours': 'Completed more than 157 hours', 'deferral-restricted-courses': 'Restricted course pair',
  'completed-hours': 'Completed more than 157 hours', 'restricted-pair': 'Restricted course pair'
};

export default function StudentRemovalRequestsPanel({ api, student, role, tick, onOpenRequest }) {
  const [state, setState] = useState({ loading: true, requests: [], error: '' });
  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, requests: [], error: '' });
    api('GET', `/api/advising-schedules/students/${encodeURIComponent(student.id)}/removal-requests`)
      .then(data => { if (!cancelled) setState({ loading: false, requests: data.requests || [], error: '' }); })
      .catch(error => { if (!cancelled) setState({ loading: false, requests: [], error: error.message }); });
    return () => { cancelled = true; };
  }, [api, student.id, tick]);
  const date = value => value ? new Date(value).toLocaleDateString('en-GB') : 'Not recorded';
  return <details className="assigned-advisor-card asb-prefs asb-removal-history">
    <summary><b>Mandatory course removal requests</b><span className="asb-summary-end">
      <span className="assignment-indicator">{state.loading ? 'Loading' : state.requests.length}</span><span className="asb-chevron" aria-hidden="true" />
    </span></summary>
    {state.error ? <p className="asb-warn" role="alert">{state.error}</p> : state.loading ? <p className="muted">Loading requests...</p>
      : !state.requests.length ? <p className="muted">{role === 'advisor' ? 'You have not submitted any mandatory-course removal requests for this student.' : 'No mandatory-course removal requests for this student.'}</p>
      : <div className="asb-removal-requests">{state.requests.map(request => {
        const heading = <><span><b>{request.course?.code} {request.course?.name}</b><small>{request.advisor.name} · {date(request.submittedAt)}</small></span>
          <span className={`pill ${request.status}`}>{request.status}</span><span className="asb-chevron" aria-hidden="true" /></>;
        return role === 'coordinator' ? <button key={request.id} type="button" className="asb-removal-request-link"
          onClick={() => onOpenRequest?.({ studentId: student.id, studentCode: student.studentId, requestId: request.id })}>{heading}</button>
          : <details key={request.id} className="asb-removal-request"><summary>{heading}</summary><dl>
            <div><dt>Removal basis</dt><dd>{reasonLabels[request.reasonType] || request.reasonType || 'Not recorded'}</dd></div>
            <div><dt>Reason</dt><dd>{request.reason || 'Not recorded'}</dd></div>
            {request.term?.season && <div><dt>Term</dt><dd>{request.term.season} {request.term.academicYear}</dd></div>}
            {request.decidedAt && <div><dt>Decision date</dt><dd>{date(request.decidedAt)}</dd></div>}
            {request.decisionNote && <div><dt>Coordinator response</dt><dd>{request.decisionNote}</dd></div>}
          </dl></details>;
      })}</div>}
  </details>;
}

import { useEffect, useState } from 'react';
import './AcceptedGraduationPlanPage.css';

function dateLabel(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric'
  });
}

export default function AcceptedGraduationPlanPage({ base, token }) {
  const [state, setState] = useState({ loading: true, plan: null, error: '' });
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, plan: null, error: '' });
    async function load() {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/graduation-plans/mine`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal
        });
        const data = await response.json();
        if (response.status === 401) throw new Error('Your session is unavailable or has expired. Please sign in again.');
        if (!response.ok) throw new Error(data.message || 'Please try again.');
        if (!controller.signal.aborted) setState({ loading: false, plan: data.plan, error: '' });
      } catch (err) {
        if (!controller.signal.aborted) setState({ loading: false, plan: null, error: err.message || 'Please try again.' });
      }
    }
    load();
    return () => controller.abort();
  }, [base, token, refresh]);

  const { loading, plan, error } = state;
  return (
    <section className="accepted-plan-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services &rsaquo; Graduation plan</div>
          <h1>My accepted graduation plan</h1>
          <p>Your most recently accepted plan becomes available here after Coordinator acceptance.</p>
        </div>
        <button type="button" className="secondary-button" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button>
      </div>

      {loading && <div className="gp-loading" role="status"><span className="transcript-spinner" />Loading your graduation plan...</div>}
      {error && <div className="notice error-notice" role="alert"><div>
        <b>We couldn't load your graduation plan</b><p>{error}</p>
        <button type="button" className="secondary-button" onClick={() => setRefresh(value => value + 1)}>Try again</button>
      </div></div>}
      {!loading && !error && !plan && <div className="gp-empty" role="status">
        <h2>No accepted graduation plan yet</h2>
        <p>Your plan will appear here after the Coordinator accepts it.</p>
      </div>}

      {!loading && !error && plan && <article className="accepted-plan-document">
        <header className="accepted-plan-heading">
          <div><span className="eyebrow">GRADUATION PLAN</span><h2>Accepted by the Coordinator</h2><p>Accepted on {dateLabel(plan.acceptedAt)}</p></div>
          <span className="pill approved">Accepted</span>
        </header>
        <dl className="accepted-plan-summary">
          <div><dt>Advisor</dt><dd>{plan.advisor?.name || plan.advisor?.email || 'Not available'}</dd></div>
          <div><dt>Planned terms</dt><dd>{plan.terms.length}</dd></div>
          <div><dt>Planned courses</dt><dd>{plan.coursesCount}</dd></div>
          <div><dt>Planned credit hours</dt><dd>{plan.totalCreditHours}</dd></div>
        </dl>
        {plan.acceptanceNote && <section className="accepted-plan-note"><h3>Coordinator's note</h3><p>{plan.acceptanceNote}</p></section>}
        <div className="accepted-plan-terms">
          {plan.terms.length ? plan.terms.map((term, index) => <section className="accepted-plan-term" key={`${term.season}-${term.academicYear}-${index}`}>
            <header><h3>{term.season || 'Term'} {term.academicYear}</h3><span>{term.totalCreditHours} credit hours</span></header>
            {term.courses.length ? <div className="accepted-plan-table-wrap"><table>
              <caption className="accepted-plan-sr-only">Courses for {term.season} {term.academicYear}</caption>
              <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th></tr></thead>
              <tbody>{term.courses.map((course, courseIndex) => <tr key={`${course.code}-${courseIndex}`}><td>{course.code || '\u2014'}</td><td>{course.name || '\u2014'}</td><td>{course.creditHours ?? '\u2014'}</td></tr>)}</tbody>
            </table></div> : <p className="accepted-plan-no-courses">No courses listed for this term.</p>}
          </section>) : <p className="accepted-plan-no-courses">No terms are listed in this accepted plan.</p>}
        </div>
        {plan.exitExam && <section className="accepted-plan-note accepted-plan-exam"><h3>Exit exam</h3>
          <p><b>{plan.exitExam.course.code}</b> {plan.exitExam.course.name}</p>
          <p>{plan.exitExam.course.creditHours ?? '\u2014'} credit hours, represented by an exit exam rather than a planned term.</p>
        </section>}
      </article>}
    </section>
  );
}

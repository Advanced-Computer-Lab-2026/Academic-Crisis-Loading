import { Fragment, useEffect, useRef, useState } from 'react';

// Req 111 + 112, ONE page: filter submitted graduation plans by status, advisor and submission date,
// and search them by student ID, advisor name or GUC email. Search and filters work together.
// Private drafts never reach this page; the server excludes them.
const STATUSES = ['submitted', 'approved', 'rejected'];
const cap = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

function friendlyError(status, message) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Only coordinators can view submitted graduation plans.';
  return message || 'Please try again.';
}

function Terms({ terms }) {
  if (!terms?.length) return <p className="muted" style={{ padding: 16 }}>This plan has no terms yet.</p>;
  return (
    <div className="gp-terms">
      {terms.map((term, i) => (
        <div className="gp-term" key={`${term.season}-${term.academicYear}-${i}`}>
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

export default function GraduationPlansPage({ base, token }) {
  const [filters, setFilters] = useState({ status: '', advisor: '', submittedFrom: '', submittedTo: '' });
  const [text, setText] = useState('');
  const [data, setData] = useState(null);
  const [advisors, setAdvisors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(null);
  const latest = useRef(0); // ignore answers that arrive after a newer request

  const root = `${base.replace(/\/$/, '')}/api/coordinator/graduation-plans`;

  async function load(url) {
    const ticket = ++latest.current;
    setBusy(true);
    setError('');
    setOpenId(null);
    try {
      const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const reset = () => {
    const cleared = { status: '', advisor: '', submittedFrom: '', submittedTo: '' };
    setFilters(cleared);
    setText('');
    run('', cleared);
  };

  const plans = data?.plans || [];

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Submitted graduation plans</div>
          <h1>Submitted graduation plans</h1>
          <p>
            Search by student ID, advisor name or GUC email and narrow the list by status, advisor and submission date.
            Private drafts are not shown because only the advisor who created them can see them.
          </p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <form
        className="gp-form"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <label className="form-field rr-search-field">
          <span>Search</span>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Student ID, advisor name or GUC email — e.g. 64-20456, Reda, or name@guc.edu.eg"
          />
        </label>
        <label className="form-field">
          <span>Status</span>
          <select value={filters.status} onChange={setFilter('status')}>
            <option value="">All submitted</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {cap(status)}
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
          <button type="submit" className="action-submit" disabled={busy}>
            Apply
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={reset}>
            Reset
          </button>
        </div>
      </form>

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
              {data.total} {data.total === 1 ? 'plan' : 'plans'} · select a row to see its terms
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
                      <tr
                        className={`gp-row ${open ? 'open' : ''}`}
                        onClick={() => setOpenId(open ? null : plan.id)}
                      >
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
                          <span className={`pill ${plan.status}`}>{cap(plan.status)}</span>
                        </td>
                        <td>{formatDate(plan.submittedAt)}</td>
                        <td>{plan.termsCount}</td>
                        <td>{plan.coursesCount}</td>
                        <td>{plan.totalCreditHours}</td>
                        <td className="gp-toggle">{open ? 'Hide ▴' : 'View ▾'}</td>
                      </tr>
                      {open && (
                        <tr className="gp-detail">
                          <td colSpan={8}>
                            <Terms terms={plan.terms} />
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
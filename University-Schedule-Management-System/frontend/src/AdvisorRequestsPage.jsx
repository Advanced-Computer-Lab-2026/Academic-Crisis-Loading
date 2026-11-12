import {useEffect, useMemo, useState} from 'react';

// Coordinator: every request the advisors have sent (mandatory-course removal, extra credit hours,
// exit exam). Search, filter, and open any row with "View more" to see the whole request.
const TYPES = {
  'mandatory-removal': 'Mandatory-course removal',
  'extra-hours': 'Extra credit hours',
  'exit-exam': 'Exit exam',
};
const STATUSES = ['pending', 'approved', 'rejected', 'paid', 'deferred', 'withdrawn'];
const cap = (v) => String(v ?? '').replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const fmt = (v) => (v ? new Date(v).toLocaleString('en-GB', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '—');
const day = (v) => (v ? new Date(v).toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric'}) : '—');

async function api(base, token, path) {
  const r = await fetch(`${base.replace(/\/$/, '')}${path}`, {headers: token ? {Authorization: `Bearer ${token}`} : {}});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.message || d.error || `Request failed (${r.status})`);
  return d;
}

const idOf = (v) => String(v && typeof v === 'object' ? v._id || v.id || '' : v || '');
const when = (r) => r.submittedAt || r.createdAt;
const courseOf = (r) => r.courseCode || r.course?.code || '';
const termOf = (r) => (r.term && typeof r.term === 'object' ? [r.term.season, r.term.academicYear].filter(Boolean).join(' ') : '');

function Row({name, children}) {
  return <div className="rr-row"><dt>{name}</dt><dd>{children === undefined || children === null || children === '' ? '—' : children}</dd></div>;
}

function Detail({r, person, onClose}) {
  const courses = Array.isArray(r.courses) ? r.courses : [];
  const student = person(r.student, 'student');
  const advisor = person(r.advisor, 'advisor');
  return (
    <aside className="rr-detail" aria-label="Advisor request details">
      <div className="rr-detail-head">
        <h3>{TYPES[r.type] || cap(r.type)}</h3>
        <button type="button" className="secondary-button" onClick={onClose}>Close</button>
      </div>
      <span className={`pill ${r.status}`}>{cap(r.status)}</span>
      <dl>
        <h4>Request</h4>
        <Row name="Student">{student.name}{student.sub ? <><br /><small>{student.sub}</small></> : null}</Row>
        <Row name="Advisor">{advisor.name}{advisor.sub ? <><br /><small>{advisor.sub}</small></> : null}</Row>
        <Row name="Submitted">{fmt(when(r))}</Row>
        {termOf(r) && <Row name="Term">{termOf(r)}</Row>}
        {courseOf(r) && <Row name="Course">{courseOf(r)}{r.course?.name ? ` · ${r.course.name}` : ''}{r.course?.creditHours ? ` (${r.course.creditHours} credit hours)` : ''}</Row>}
        {r.courseStatus && <Row name="Course status">{cap(r.courseStatus)}</Row>}
        {r.reasonType && <Row name="Reason type">{cap(r.reasonType)}</Row>}
        <Row name="Advisor’s reason">{r.reason}</Row>

        {(r.type === 'extra-hours' || courses.length > 0) && (
          <>
            <h4>Extra credit hours</h4>
            <Row name="Requested hours">{r.requestedHours}</Row>
            <Row name="Total hours after">{r.totalHours}</Row>
            <Row name="Fee">{r.feeEGP !== undefined && r.feeEGP !== null ? `${r.feeEGP} EGP` : undefined}</Row>
            {r.settlementStatus && <Row name="Payment">{cap(r.settlementStatus)}</Row>}
            {courses.length > 0 && (
              <Row name="Courses">
                {courses.map((c, i) => <div key={c.code || i}>{typeof c === 'string' ? c : `${c.code}${c.hours ? ` · ${c.hours}h` : ''}${c.repeated ? ' · repeated' : ''}`}</div>)}
              </Row>
            )}
          </>
        )}

        {(r.decidedAt || r.decisionNote || r.decision) && (
          <>
            <h4>Coordinator decision</h4>
            {r.decision && <Row name="Decision">{cap(r.decision)}</Row>}
            <Row name="Decided">{fmt(r.decidedAt)}</Row>
            <Row name="Response note">{r.decisionNote}</Row>
          </>
        )}
      </dl>
    </aside>
  );
}

export default function AdvisorRequestsPage({base, token}) {
  const [requests, setRequests] = useState([]);
  const [people, setPeople] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const [req, stu, usr] = await Promise.allSettled([
        api(base, token, '/api/advisors/requests'),
        api(base, token, '/api/students'),
        api(base, token, '/api/users'),
      ]);
      if (!live) return;
      if (req.status === 'fulfilled') {
        const list = (req.value.requests || []).map((r, i) => ({...r, _key: idOf(r) || `${r.type}-${i}`}));
        list.sort((a, b) => new Date(when(b) || 0) - new Date(when(a) || 0));
        setRequests(list);
        setError('');
      } else setError(req.reason.message);
      const map = {};
      if (stu.status === 'fulfilled') (stu.value.students || []).forEach((s) => { [s.id, s._id].filter(Boolean).forEach((k) => { map[String(k)] = {name: s.fullName || s.name || s.studentId, sub: [s.studentId, s.email].filter(Boolean).join(' · ')}; }); });
      if (usr.status === 'fulfilled') (usr.value.users || []).forEach((u) => { [u.id, u._id].filter(Boolean).forEach((k) => { map[String(k)] = {name: u.fullName || u.name || u.email, sub: [u.studentId, u.email].filter(Boolean).join(' · ')}; }); });
      setPeople(map);
      setLoading(false);
    })();
    return () => { live = false; };
  }, [base, token]);

  const person = (ref, kind) => {
    const id = idOf(ref);
    if (ref && typeof ref === 'object' && (ref.fullName || ref.name)) return {name: ref.fullName || ref.name, sub: [ref.studentId, ref.email].filter(Boolean).join(' · ')};
    return people[id] || {name: id ? `${cap(kind)} ${id.slice(-6)}` : '—', sub: ''};
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return requests.filter((r) => {
      if (type && r.type !== type) return false;
      if (status && r.status !== status) return false;
      if (!t) return true;
      const s = person(r.student, 'student');
      const a = person(r.advisor, 'advisor');
      return [s.name, s.sub, a.name, a.sub, courseOf(r), r.reason].some((v) => String(v || '').toLowerCase().includes(t));
    });
  }, [requests, people, q, type, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = requests.find((r) => r._key === openId) || null;
  const reset = () => { setQ(''); setType(''); setStatus(''); };

  return (
    <section className="feature-view gp-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Advisor requests</div>
          <h1>Advisor requests</h1>
          <p>Every request your advisors have sent. Search or filter, then open a request with “View more”.</p>
        </div>
        <span className="status-chip">Available</span>
      </div>

      <form className="gp-form" onSubmit={(e) => e.preventDefault()}>
        <label className="form-field rr-search-field">
          <span>Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Student ID or name, advisor name or email, course code, reason" />
        </label>
        <label className="form-field">
          <span>Request type</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
        </label>
        <div className="gp-actions">
          <button type="button" className="secondary-button" onClick={reset}>Clear filters</button>
        </div>
      </form>

      {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div><b>{error}</b></div></div>}
      {loading && <div className="gp-loading"><span className="transcript-spinner" /> Loading advisor requests…</div>}
      {!loading && !error && !shown.length && <div className="gp-empty">{requests.length ? 'No requests match these filters.' : 'There are no advisor requests yet.'}</div>}

      {!loading && shown.length > 0 && (
        <>
          <div className="gp-summary"><span><b>{shown.length}</b> request{shown.length === 1 ? '' : 's'}</span></div>
          <div className={`rr-layout ${open ? 'has-detail' : ''}`}>
            <div className="data-table-wrap">
              <table className="data-table gp-table">
                <thead>
                  <tr><th>Student</th><th>Type</th><th>Course / hours</th><th>Advisor</th><th>Status</th><th>Submitted</th><th /></tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const s = person(r.student, 'student');
                    const a = person(r.advisor, 'advisor');
                    return (
                      <tr key={r._key} className={`gp-row ${openId === r._key ? 'open' : ''}`} onClick={() => setOpenId(openId === r._key ? '' : r._key)}>
                        <td><b>{s.name}</b><small>{s.sub}</small></td>
                        <td>{TYPES[r.type] || cap(r.type)}</td>
                        <td>{courseOf(r) || (r.requestedHours ? `${r.requestedHours} hours` : '—')}</td>
                        <td>{a.name}</td>
                        <td><span className={`pill ${r.status}`}>{cap(r.status)}</span></td>
                        <td>{day(when(r))}</td>
                        <td><span className="gp-toggle">{openId === r._key ? 'Hide' : 'View more'}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {open && <Detail r={open} person={person} onClose={() => setOpenId('')} />}
          </div>
        </>
      )}
    </section>
  );
}
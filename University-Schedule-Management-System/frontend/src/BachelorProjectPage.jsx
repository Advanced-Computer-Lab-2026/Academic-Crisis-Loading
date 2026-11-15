import { useCallback, useEffect, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './bachelor-project-page.css';

export default function BachelorProjectPage({ base, token, role }) {
  const [search, setSearch] = useState('');
  const [students, setStudents] = useState([]);
  const [addedIds, setAddedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [student, setStudent] = useState(null);
  const [term, setTerm] = useState('');
  const [confirmation, setConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [addErrorToast, setAddErrorToast] = useState('');
  const requestId = useRef(0);
  const normalizedBase = String(base || '').replace(/\/$/, '');

  const load = useCallback(async (query = search) => {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('search', query.trim());
      const response = await fetch(`${normalizedBase}/api/advising-summary?${params}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not load eligible students.');
      if (request !== requestId.current) return;
      let rows = (data.students || []).filter(item => item.bachelorProject?.eligible && !addedIds.includes(String(item.id)));
      setStudents(rows);
    } catch (err) {
      if (request === requestId.current) setError(err.message || 'Could not load eligible students.');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [addedIds, normalizedBase, search, token]);

  useEffect(() => {
    const timer = window.setTimeout(() => load(search), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [search, load]);

  function openTermDialog(target) {
    setStudent(target);
    setTerm('');
    setError('');
    setAddErrorToast('');
  }

  async function addProject() {
    if (!student || !term || busy) return;
    setBusy(true);
    setError('');
    setAddErrorToast('');
    try {
      const response = await fetch(`${normalizedBase}/api/schedule-draft/${encodeURIComponent(student.studentId)}/bachelor-project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ season: term })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not add the bachelor project.');
      setConfirmation(false);
      setStudent(null);
      setTerm('');
      setAddedIds(current => [...current, String(student.id)]);
      setStudents(current => current.filter(item => String(item.id) !== String(student.id)));
      setToast(data.message || `Bachelor project added for ${student.fullName} in ${term}.`);
    } catch (err) {
      setConfirmation(false);
      setAddErrorToast(err.message || 'Could not add the bachelor project.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="feature-view bachelor-project-page">
    {toast && <LoginSuccessToast key={toast} message={toast} onDismiss={() => setToast('')} dismissLabel="Dismiss bachelor project confirmation" />}
    {addErrorToast && <ErrorToast key={addErrorToast} message={addErrorToast} onDismiss={() => setAddErrorToast('')} dismissLabel="Dismiss bachelor project error" />}
    <div className="feature-view-head"><div><div className="breadcrumb">University services › Add bachelor project</div><h1>Add bachelor project</h1></div><span className="status-chip">Available</span></div>

    <article className="action-card bachelor-project-browser">
      <div className="transcript-staff-search-head"><div><h2>Eligible students</h2><p>Search by student name, ID, or GUC email, then choose a term for the bachelor project.</p></div><span>{students.length} {students.length === 1 ? 'student' : 'students'}</span></div>
      <form className="bachelor-project-search" onSubmit={event => { event.preventDefault(); load(search); }}>
        <label className="transcript-student-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><span className="sr-only">Search eligible students</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by student name, GUC email or ID" /></label>
        <button type="submit" className="action-submit" disabled={loading}>Search</button>
      </form>

      {error && !student && <div className="notice error-notice bachelor-page-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
      {loading && !students.length ? <div className="workflow-state">Loading eligible students…</div> : null}
      {!loading && !error && !students.length && <div className="empty-feature bachelor-empty"><div className="empty-icon">i</div><div><b>No eligible students found</b><p>{search ? 'Try a different name, email, or student ID.' : role === 'advisor' ? 'There are currently no eligible students assigned to your advising list.' : 'There are currently no students who meet the bachelor-project requirements.'}</p></div></div>}
      {!!students.length && <div className="bachelor-eligible-list">{students.map(item => <article className="bachelor-eligible-row" key={item.id}>
        <div className="bachelor-eligible-avatar" aria-hidden="true">{String(item.fullName || 'S').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</div>
        <div className="bachelor-eligible-info"><strong>{item.fullName}</strong><span>{item.studentId} · {item.email || 'No university email'}</span><small>{item.advisingReason || 'No advising reason recorded'}{item.major ? ` · ${item.major}` : ''}</small></div>
        <span className="bachelor-eligible-badge">Eligible</span>
        <button type="button" className="action-submit bachelor-add-button" onClick={() => openTermDialog(item)}>Add bachelor project</button>
      </article>)}</div>}
    </article>

    {student && <div className="bachelor-term-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setStudent(null); }}>
      <section className="bachelor-term-dialog" role="dialog" aria-modal="true" aria-labelledby="bachelor-term-title">
        <header><div><span>ADD BACHELOR PROJECT</span><h2 id="bachelor-term-title">Choose a term</h2><p>{student.fullName} · {student.studentId}</p></div><button type="button" aria-label="Close" disabled={busy} onClick={() => setStudent(null)}>×</button></header>
        <form onSubmit={event => { event.preventDefault(); if (term) setConfirmation(true); }}>
          <label className="form-field"><span>Term<i className="required-mark">Required</i></span><select required value={term} onChange={event => setTerm(event.target.value)}><option value="">Choose a term</option><option value="Winter">Winter</option><option value="Spring">Spring</option></select></label>
          <footer><button type="button" className="quiet-button" disabled={busy} onClick={() => setStudent(null)}>Cancel</button><button type="submit" className="action-submit" disabled={!term || busy}>Continue</button></footer>
        </form>
      </section>
    </div>}

    {confirmation && student && <AccountStatusConfirmation className="bachelor-project-confirmation" message={`Are you sure you want to add the bachelor project to ${student.fullName} for ${term}?`} dismissLabel="Close bachelor project confirmation" onCancel={() => { if (!busy) setConfirmation(false); }} onConfirm={addProject} />}
  </section>;
}

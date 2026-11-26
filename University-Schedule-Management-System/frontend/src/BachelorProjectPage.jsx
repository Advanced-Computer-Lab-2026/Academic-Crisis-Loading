import { Directory, PageHead, useEnhanced } from './Enhanced.jsx';
import SearchBar from './SearchBar.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './bachelor-project-page.css';

export default function BachelorProjectPage({ base, token, role, studentId = '' }) {
  const enhanced = useEnhanced();
  const [search, setSearch] = useState(studentId || '');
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
  const autoOpenedStudentId = useRef('');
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
      let rows = (data.students || []).filter(item => item.bachelorProject?.eligible && !addedIds.includes(String(item.id)) && (!studentId || item.studentId === studentId));
      setStudents(rows);
    } catch (err) {
      if (request === requestId.current) setError(err.message || 'Could not load eligible students.');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [addedIds, normalizedBase, search, token, studentId]);

  // A student chosen in the hub fills the search box straight away.
  useEffect(() => { setSearch(studentId || ''); }, [studentId]);

  useEffect(() => {
    const timer = window.setTimeout(() => load(search), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [search, load]);

  useEffect(() => {
    const id = String(studentId || '');
    if (!id) {
      autoOpenedStudentId.current = '';
      return;
    }
    if (loading || autoOpenedStudentId.current === id) return;
    const match = students.find(item => String(item.studentId) === id);
    if (!match) return;
    autoOpenedStudentId.current = id;
    setStudent(match);
    setTerm('');
    setConfirmation(false);
  }, [loading, studentId, students]);

  function openTermPanel(target) {
    setStudent(target);
    setTerm('');
    setConfirmation(false);
    setError('');
    setAddErrorToast('');
  }

  function closeTermPanel() {
    if (busy) return;
    setStudent(null);
    setTerm('');
    setConfirmation(false);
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

  const termPanel = student && <section className="bachelor-term-panel" aria-labelledby="bachelor-term-title">
    <header><div><span>ADD BACHELOR PROJECT</span><h2 id="bachelor-term-title">Choose a term</h2><p>{student.fullName} · {student.studentId}</p></div><button type="button" aria-label="Close" disabled={busy} onClick={closeTermPanel}>×</button></header>
    {confirmation
      ? <div className="bachelor-project-confirm-step" role="group" aria-label="Confirm bachelor project">
        <p>Are you sure you want to add the bachelor project to <b>{student.fullName}</b> for <b>{term}</b>?</p>
        <footer><button type="button" className="quiet-button" disabled={busy} onClick={() => setConfirmation(false)}>Back</button><button type="button" className="action-submit" disabled={busy} onClick={addProject}>Add bachelor project</button></footer>
      </div>
      : <form onSubmit={event => { event.preventDefault(); if (term) setConfirmation(true); }}>
        <label className="form-field"><span>Term<i className="required-mark">Required</i></span><select required value={term} onChange={event => setTerm(event.target.value)}><option value="">Choose a term</option><option value="Winter">Winter</option><option value="Spring">Spring</option></select></label>
        <footer><button type="button" className="quiet-button" disabled={busy} onClick={closeTermPanel}>Cancel</button><button type="submit" className="action-submit" disabled={busy}>Continue</button></footer>
      </form>}
  </section>;

  if (enhanced) return <section className="eh-page bachelor-project-page">
    {toast && <LoginSuccessToast key={toast} topLayer message={toast} onDismiss={() => setToast('')} dismissLabel="Dismiss bachelor project confirmation"/>}
    {addErrorToast && <ErrorToast key={addErrorToast} message={addErrorToast} onDismiss={() => setAddErrorToast('')}/>}
    <PageHead title="Add bachelor project"/>
    <SearchBar value={search} onChange={setSearch} onSubmit={value => load(value)} disabled={false} ariaLabel="Search eligible students" placeholder="Search by student name, GUC email or ID"/>
    <Directory label="Eligible students" head={<>Eligible students</>} note={`${students.length} ${students.length === 1 ? 'student' : 'students'}`} loading={loading} loadingLabel="Loading eligible students…" error={error && !student ? error : ''} onRetry={() => load(search)}
      empty={<><b>No eligible students found.</b> {search ? 'Try a different name, email, or student ID.' : role === 'advisor' ? 'There are currently no eligible students assigned to your advising list.' : 'There are currently no students who meet the bachelor-project requirements.'}</>} columns={['Student', 'Student ID', 'GUC email', 'Advising reason', 'Status', '']} template="minmax(200px, 1.3fr) minmax(100px, .6fr) minmax(190px, 1.1fr) minmax(170px, 1fr) minmax(80px, .4fr) minmax(190px, .9fr)"
      selectedId={student?.id} onSelect={row => openTermPanel(row.student)} detailLabel="Add bachelor project" detail={termPanel}
      rows={students.map(item => ({ id: item.id, name: item.fullName, sub: item.studentId, cells: [item.studentId, item.email || 'No university email', `${item.advisingReason || 'No advising reason recorded'}${item.major ? ` · ${item.major}` : ''}`], badge: ['Eligible', 'green'], student: item, action: <button type="button" className="secondary-button" onClick={() => openTermPanel(item)}>Add bachelor project</button> }))}/>
  </section>;

  return <section className="feature-view bachelor-project-page">
    {toast && <LoginSuccessToast key={toast} message={toast} onDismiss={() => setToast('')} dismissLabel="Dismiss bachelor project confirmation" />}
    {addErrorToast && <ErrorToast key={addErrorToast} message={addErrorToast} onDismiss={() => setAddErrorToast('')} dismissLabel="Dismiss bachelor project error" />}
    <div className="feature-view-head"><div><div className="breadcrumb">University services › Add bachelor project</div><h1>Add bachelor project</h1></div><span className="status-chip">Available</span></div>

    <div className="ssl-search gp-form sb-host">
      <SearchBar value={search} onChange={setSearch} onSubmit={value => load(value)} disabled={false} ariaLabel="Search eligible students" placeholder="Search by student name, GUC email or ID" />
    </div>

    <div className={`bachelor-inline-layout${student ? ' has-detail' : ''}`}>
    <article className="action-card bachelor-project-browser">
      <div className="transcript-staff-search-head"><div><h2>Eligible students</h2></div><span>{students.length} {students.length === 1 ? 'student' : 'students'}</span></div>

      {error && !student && <div className="notice error-notice bachelor-page-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
      {loading && !students.length ? <div className="workflow-state">Loading eligible students…</div> : null}
      {!loading && !error && !students.length && <div className="empty-feature bachelor-empty"><div className="empty-icon">i</div><div><b>No eligible students found</b><p>{search ? 'Try a different name, email, or student ID.' : role === 'advisor' ? 'There are currently no eligible students assigned to your advising list.' : 'There are currently no students who meet the bachelor-project requirements.'}</p></div></div>}
      {!!students.length && <div className="bachelor-eligible-list">{students.map(item => <article className="bachelor-eligible-row" key={item.id}>
        <div className="bachelor-eligible-avatar" aria-hidden="true">{String(item.fullName || 'S').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</div>
        <div className="bachelor-eligible-info"><strong>{item.fullName}</strong><span>{item.studentId} · {item.email || 'No university email'}</span><small>{item.advisingReason || 'No advising reason recorded'}{item.major ? ` · ${item.major}` : ''}</small></div>
        <span className="bachelor-eligible-badge">Eligible</span>
        <button type="button" className="action-submit bachelor-add-button" onClick={() => openTermPanel(item)}>Add bachelor project</button>
      </article>)}</div>}
    </article>
    {termPanel && <aside className="bachelor-term-side-panel" aria-label="Add bachelor project">{termPanel}</aside>}
    </div>

  </section>;
}

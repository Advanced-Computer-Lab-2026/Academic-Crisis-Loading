import { Directory, PageHead, useEnhanced } from './Enhanced.jsx';
import SearchBar from './SearchBar.jsx';
import { useEffect, useRef, useState } from 'react';
import AdvisingSummaryDetailsDialog from './AdvisingSummaryDetailsDialog.jsx';

export default function AdvisingSummaryPage({ base, token }) {
  const enhanced = useEnhanced();
  const API = `${String(base || '').replace(/\/$/, '')}/api/advising-summary`;
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  async function load(text = search) {
    const currentRequest = ++requestId.current;
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (text.trim()) params.set('search', text.trim());
      const response = await fetch(`${API}?${params}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const type = response.headers.get('content-type') || '';
      if (!type.includes('application/json')) throw new Error('The server returned a non-JSON response. Check the API route and backend connection.');
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Request failed');
      if (currentRequest === requestId.current) {
        setStudents(data.students || []);
        setSelected(null);
      }
    } catch (err) {
      if (currentRequest === requestId.current) setError(err.message);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => load(search), search ? 250 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, API, token]);

  if (enhanced) return (
    <section className="eh-page">
      <PageHead title="Advising summary"/>
      <SearchBar value={search} onChange={value => { setSearch(value); setSelected(null); }} onSubmit={value => load(value)} ariaLabel="Search advising students" placeholder="Student ID, full name or GUC email"/>
      <Directory label="Advising students" head={`${students.length} ${students.length === 1 ? 'student' : 'students'}`} loading={loading} loadingLabel="Loading students…" error={error && `We couldn’t load the summary. ${error}`} onRetry={() => load()}
        empty="No advising students found. Try a different search." columns={['Student', 'Student ID', 'Advising reason', 'Details']} template="minmax(240px, 1.4fr) minmax(120px, .8fr) minmax(180px, 1.2fr) minmax(90px, .5fr)"
        rows={students.map(s => ({ id: s.id, student: s, name: s.fullName, sub: s.studentId, cells: [s.studentId, s.advisingReason || '—'], extra: <span className="eh-row-link">View</span>, label: `View the advising summary of ${s.fullName}` }))}
        selectedId={selected?.id} onSelect={row => setSelected(row.student)} onDeselect={() => setSelected(null)}/>
      {selected && <AdvisingSummaryDetailsDialog selected={selected} onClose={() => setSelected(null)}/>}
    </section>
  );

  return (
    <section className="feature-view">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Advising summary</div>
          <h1>Advising summary</h1>

        </div>
        <span className="status-chip">Available</span>
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div><b>We couldn’t load the summary</b><p>{error}</p></div>
        </div>
      )}

      <SearchBar value={search} onChange={value => { setSearch(value); setSelected(null); }} onSubmit={value => load(value)} ariaLabel="Search advising students" placeholder="Student ID, full name or GUC email" />

      <article className="action-card" style={{ marginTop: 18 }}>
        <div className="result-heading">
          <h3>Advising students</h3>
          <span>{students.length} {students.length === 1 ? 'student' : 'students'}</span>
        </div>

        {loading && !students.length && <div className="workflow-state">Loading…</div>}
        {!loading && !students.length && !error && (
          <div className="empty-feature"><div className="empty-icon">i</div>
            <div><b>No advising students found</b><p>Try a different search.</p></div></div>
        )}

        {students.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th><th>Student ID</th><th>Advising reason</th><th>Details</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.fullName}</b></td>
                    <td>{s.studentId}</td>
                    <td>{s.advisingReason || '—'}</td>
                    <td>
                      <button type="button" className="quiet-button" onClick={() => setSelected(current => current?.id === s.id ? null : s)}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      {selected && <AdvisingSummaryDetailsDialog selected={selected} onClose={() => setSelected(null)} />}
    </section>
  );
}
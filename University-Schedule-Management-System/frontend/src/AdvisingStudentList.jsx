import { useEffect, useState } from 'react';

const api = async (base, path, token) => {
  const r = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.message || 'Request failed');
  return d;
};

const formatValue = (value, fallback = '—') => {
  if (value === null || value === undefined || value === '') return fallback;
  return value;
};

const formatLastUpdate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

export default function AdvisingStudentList({ base, token }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await api(base, '/api/advisors/students', token);
        setStudents(data.students || []);
      } catch (e) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [base, token]);

  const filteredStudents = students.filter(s =>
    (s.fullName || '').toLowerCase().includes(search.toLowerCase()) ||
    (s.studentId || '').toLowerCase().includes(search.toLowerCase()) ||
    (s.studentEmail || '').toLowerCase().includes(search.toLowerCase())
  );

  async function choose(student) {
    setSelected(student);
    setDetails(null);
    setDetailError('');
    try {
      const data = await api(base, `/api/students/${encodeURIComponent(student.id)}`, token);
      setDetails(data);
    } catch (e) {
      setDetailError(e.message);
    }
  }

  const d = details || selected;

  const facts = d ? [
    ['Student ID', formatValue(d.studentId)],
    ['Full Name', formatValue(d.fullName)],
    ['Major', formatValue(d.major)],
    ['Workflow status', formatValue(d.workflowStatus)],
    ['Blocking step', formatValue(d.blockingStep, 'None')],
    ['Assigned advisor', formatValue(d.assignedAdvisor?.fullName || d.assignedAdvisor)],
    ['Last update', formatLastUpdate(d.lastUpdate)],
  ] : [];

  // --- New: Transcript view function ---
  const viewTranscript = () => {
    if (!d?.id) return;
    // This is a dummy implementation to show how it would be linked.
    // In a real app, you would use a router (e.g., react-router-dom)
    // to navigate to /transcripts?studentId=...
    window.location.href = `${base}/transcripts?studentId=${encodeURIComponent(d.id)}`;
  };


  return (
    <section className="advisor-workflow">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Advising student list</div>
          <h1>Advising student list</h1>
        </div>
      </div>

      <section className="student-picker" style={{ marginTop: 20 }}>
        <label className="student-search">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Search students"
            placeholder="Search by student ID, full name or GUC email"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <div className="picker-head" style={{ marginTop: 14 }}>
          <p>
            {loading
              ? 'Loading...'
              : `${filteredStudents.length} student${filteredStudents.length === 1 ? '' : 's'}`}
          </p>
        </div>
      </section>

      <div className="advisor-workflow-grid">
        <section className="student-picker">
          {error ? (
            <div className="notice error-notice">
              <span className="notice-icon">!</span>
              <div>{error}</div>
            </div>
          ) : (
            <div className="student-list">
              {filteredStudents.length > 0 ? (
                filteredStudents.map((s, i) => (
                  <button
                    key={s.id || i}
                    className={`student-row ${selected?.id === s.id ? 'selected' : ''}`}
                    onClick={() => choose(s)}
                  >
                    <span className="student-avatar">
                      {(s.fullName || '?')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map(p => p[0])
                        .join('')
                        .toUpperCase()}
                    </span>

                    <span className="student-row-info">
                      <b>{s.fullName}</b>

                      <small className="student-row-meta">
                        <span>
                          <span className="meta-label">Workflow:</span>{' '}
                          {formatValue(s.workflowStatus)}
                        </span>
                        <span>
                          <span className="meta-label">Blocking:</span>{' '}
                          {formatValue(s.blockingStep, 'None')}
                        </span>
                      </small>
                    </span>

                    <span className="assignment-indicator">
                      <span className="meta-label">Updated:</span>{' '}
                      {formatLastUpdate(s.lastUpdate)}
                    </span>
                  </button>
                ))
              ) : (
                <div className="workflow-state">
                  {loading ? 'Loading students...' : 'No students match these filters.'}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="student-detail-panel">
          {!selected ? (
            <div className="detail-placeholder">
              <span className="placeholder-icon">◎</span>
              <h2>Select a student</h2>
              <p>Student details will appear here.</p>
            </div>
          ) : (
            <>
              <div className="detail-title">
                <div>
                  <div className="eyebrow">STUDENT DETAILS</div>
                  <h2>{d.fullName}</h2>
                  <p>{d.email || d.studentEmail}</p>
                </div>
              </div>

              {detailError && (
                <div className="notice error-notice">
                  <span className="notice-icon">!</span>
                  <div>{detailError}</div>
                </div>
              )}

              <div className="student-facts">
                {facts.map(([k, v]) => (
                  <div key={k} className="fact-item">
                    <span className="fact-label">{k}</span>
                    <b className="fact-value">{v}</b>
                  </div>
                ))}
              </div>
             
            </>
          )}
        </section>
      </div>
    </section>
  );
}
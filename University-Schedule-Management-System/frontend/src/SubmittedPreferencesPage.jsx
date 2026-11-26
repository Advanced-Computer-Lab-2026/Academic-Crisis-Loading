import { Directory, DetailHead, Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import SearchBar from './SearchBar.jsx';

const preferenceSections = [
  { key: 'preferredDays', title: 'Preferred days', description: 'Days the student prefers to attend classes.' },
  { key: 'avoidedDays', title: 'Avoided days', description: 'Days the student prefers not to attend classes.' },
  { key: 'preferredTimeRanges', title: 'Preferred time ranges', description: 'Preferred windows for classes.' },
  { key: 'avoidedTimeRanges', title: 'Avoided time ranges', description: 'Times the student prefers to avoid.' },
  { key: 'preferredGroups', title: 'Preferred groups', description: 'Preferred course groups.' },
  { key: 'desiredDaysOff', title: 'Desired days off', description: 'Days the student would ideally keep free.' }
];

function displayPreference(section, item) {
  if (section.key === 'preferredDays' || section.key === 'avoidedDays' || section.key === 'desiredDaysOff') {
    return { value: item.day || '—', priority: item.priority };
  }
  if (section.key === 'preferredTimeRanges' || section.key === 'avoidedTimeRanges') {
    return {
      value: `${item.day || 'Any day'} · ${item.start}–${item.end}`,
      priority: item.priority
    };
  }
  if (section.key === 'rankedPreferences') {
    return { value: item.value || item.day || '—', priority: item.priority };
  }
  return {
    value: `Group ${item.group}${item.courseName ? ` · ${item.courseName}` : ''}${item.courseCode ? ` (${item.courseCode})` : ''}`,
    priority: item.priority
  };
}

function PreferenceSection({ section, entries = [] }) {
  const ordered = [...entries].sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));

  return (
    <section className="submitted-preference-section">
      <header>
        <div>
          <h2>{section.title}</h2>

        </div>
        <span>{entries.length} {entries.length === 1 ? 'preference' : 'preferences'}</span>
      </header>
      {ordered.length ? (
        <ol className="submitted-preference-list">
          {ordered.map((item, index) => {
            const row = displayPreference(section, item);
            return (
              <li key={`${section.key}-${item.priority}-${index}`}>
                <span className="submitted-priority">Priority {item.priority ?? '—'}</span>
                <b>{row.value}</b>
              </li>
            );
          })}
        </ol>
      ) : <p className="submitted-preference-empty">No preferences submitted in this category.</p>}
    </section>
  );
}

export default function SubmittedPreferencesPage({ base, token, fixedStudent = '' }) {
  const enhanced = useEnhanced();
  const root = String(base || '').replace(/\/$/, '');
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(!fixedStudent);
  const [studentsError, setStudentsError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  // Staff pick from the advising students stored in the database.
  useEffect(() => {
    if (fixedStudent) return undefined;
    let cancelled = false;
    fetch(`${root}/api/students?studentType=advising`, { headers })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load the advising students.');
        if (!cancelled) setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));
      })
      .catch((e) => { if (!cancelled) setStudentsError(e.message); })
      .finally(() => { if (!cancelled) setStudentsLoading(false); });
    return () => { cancelled = true; };
  }, [base, token, fixedStudent]);

  async function search(id) {
    const n = ++latest.current;
    setLoading(true);
    setError('');
    setRecord(null);
    try {
      const response = await fetch(`${root}/api/academic/students/${encodeURIComponent(id)}/preferences`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'We couldn’t load submitted preferences.');
      if (n === latest.current) setRecord(data);
    } catch (requestError) {
      if (n === latest.current) setError(requestError.message);
    } finally {
      if (n === latest.current) setLoading(false);
    }
  }

  useEffect(() => { if (fixedStudent) search(fixedStudent); }, [fixedStudent, base, token]);

  const name = (s) => s.fullName || s.name || s.email || s.studentId || 'Student';
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => !q || [s.fullName, s.name, s.email, s.studentId].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => name(a).localeCompare(name(b)));
  }, [query, students]);

  function openStudent(s) { setSelected(s); search(s.studentId); }
  const hoverTimer = useRef(0);
  const leaveTimer = useRef(0);
  useEffect(() => () => { clearTimeout(hoverTimer.current); clearTimeout(leaveTimer.current); }, []);
  function closePanel() { latest.current++; setSelected(null); setRecord(null); setError(''); setLoading(false); }
  // The card opens when the mouse is over a row and closes when the mouse leaves the results and the card.
  function peek(s) {
    clearTimeout(leaveTimer.current);
    clearTimeout(hoverTimer.current);
    if (s.studentId !== selected?.studentId) hoverTimer.current = setTimeout(() => openStudent(s), 120);
  }
  const layoutHover = {
    onMouseEnter: () => clearTimeout(leaveTimer.current),
    onMouseLeave: () => { clearTimeout(hoverTimer.current); leaveTimer.current = setTimeout(closePanel, 250); }
  };

  const student = record?.student;
  const preferences = record?.preferences;

  const details = <>
    {error && <div className="notice error-notice submitted-preferences-error" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
    {loading && <Loading label="Loading preferences…"><div className="workflow-state"><span className="transcript-spinner" /> Loading preferences…</div></Loading>}
    {record && student && (
      <div className="submitted-preferences-record">
        <section className="submitted-student-card">
          {fixedStudent && (
            <div className="submitted-student-heading">
              <span className="submitted-student-avatar">
                {(student.name || '?').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}
              </span>
              <div>
                <span className="submitted-student-eyebrow">ADVISING STUDENT</span>
                <h2>{student.name || 'Name unavailable'}</h2>
                <p>{student.email || 'Email unavailable'}</p>
              </div>
            </div>
          )}
          <div className="submitted-student-details">
            <div><span>Student ID</span><b>{student.studentId || 'Unavailable'}</b></div>
            <div><span>Major</span><b>{student.major || 'Not specified'}</b></div>
            <div><span>Faculty</span><b>{student.faculty || 'Not specified'}</b></div>
            <div><span>Current semester</span><b>{student.currentSemester || 'Not specified'}</b></div>
          </div>
          <div className="submitted-timestamps">
            <span>Submitted {preferences?.submittedAt ? new Date(preferences.submittedAt).toLocaleString() : 'Not submitted'}</span>
            {preferences?.updatedAt && <span>Last updated {new Date(preferences.updatedAt).toLocaleString()}</span>}
          </div>
        </section>

        {!preferences?.submittedAt ? (
          <div className="submitted-preferences-empty">This student has not submitted scheduling preferences.</div>
        ) : (
          <>
            <div className="submitted-preferences-grid">
              {preferenceSections.map(section => (
                <PreferenceSection key={section.key} section={section} entries={preferences[section.key]} />
              ))}
            </div>

            {preferences.rankedPreferences?.length > 0 && (
              <PreferenceSection
                section={{ key: 'rankedPreferences', title: 'Other ranked preferences', description: 'Additional ranked preferences.' }}
                entries={preferences.rankedPreferences.map(item => ({
                  priority: item.priority,
                  day: item.type,
                  value: item.value,
                  group: `${item.type}: ${item.value}`
                }))}
              />
            )}

            <section className="submitted-student-note">
              <h2>Student note</h2>
              <p>{preferences.note || 'No additional note submitted.'}</p>
            </section>
            <div className="preference-policy submitted-preference-policy" role="note">
              <b>Scheduling policy</b>
              <p>{preferences.policyNotice}</p>
            </div>
          </>
        )}
      </div>
    )}
  </>;

  if (fixedStudent) return <section className="submitted-preferences-page">{details}</section>;

  if (enhanced) return (
    <section className="submitted-preferences-page eh-page">
      <PageHead title="Submitted scheduling preferences"/>
      <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID"/>
      <Directory label="Students" head={`${visible.length} ${visible.length === 1 ? 'student' : 'students'}`} loading={studentsLoading} loadingLabel="Loading students…" error={studentsError}
        empty={students.length ? 'No students match your search.' : 'No advising students were found.'} columns={['Student', 'Student ID', 'GUC email']} template="minmax(240px, 1.3fr) minmax(120px, .7fr) minmax(220px, 1.3fr)"
        rows={visible.map(s => ({ id: s.studentId, student: s, name: name(s), sub: s.studentId, cells: [s.studentId, s.email || '—'], label: `View submitted preferences of ${name(s)}` }))}
        selectedId={selected?.studentId} onSelect={row => openStudent(row.student)} onDeselect={closePanel} detailLabel="Submitted preferences"
        detail={selected && <>
          <DetailHead name={name(selected)} kicker="SUBMITTED PREFERENCES" sub={`${selected.studentId} · ${selected.email || '—'}`} onClose={closePanel}/>
          <div className="admin-directory-content" aria-busy={loading}>{details}</div>
        </>}/>
    </section>
  );

  return (
    <section className="submitted-preferences-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Submitted scheduling preferences</div>
          <h1>Submitted scheduling preferences</h1>
        </div>
      </div>

      <div className="ssl-search gp-form sb-host">
        <SearchBar value={query} onChange={setQuery} ariaLabel="Search students" placeholder="Search by student name, GUC email or ID" />
      </div>

      <div className={`ssl-layout${selected ? ' has-panel' : ''}`} {...layoutHover}>
        <div className="ssl-results">
          {studentsError && <div className="notice error-notice submitted-preferences-error" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}
          <div className="gp-summary">
            <b>Results</b>
            <span role="status">{studentsLoading ? 'Loading students…' : `${visible.length} ${visible.length === 1 ? 'student' : 'students'} · hover a row to open it`}</span>
          </div>
          {!studentsLoading && visible.length === 0 ? (
            <div className="gp-empty">{students.length ? 'No students match your search.' : 'No advising students were found.'}</div>
          ) : (
            <div className="data-table-wrap ssl-scroll">
              <table className="data-table gp-table">
                <thead><tr><th>Student</th><th className="ssl-extra">GUC email</th></tr></thead>
                <tbody>
                  {visible.map((s) => (
                    <tr key={s.id || s.studentId} className="ssl-tr" aria-selected={selected?.studentId === s.studentId}
                      onMouseEnter={() => peek(s)} onFocus={() => peek(s)} onClick={() => { clearTimeout(hoverTimer.current); if (selected?.studentId === s.studentId) closePanel(); else openStudent(s); }}>
                      <td><button type="button" className="ssl-name" aria-label={`View submitted preferences of ${name(s)}`}>{name(s)}</button><small>{s.studentId}</small></td>
                      <td className="ssl-extra">{s.email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selected && (
          <aside className="ssl-panel" aria-label={`Submitted preferences of ${name(selected)}`} onKeyDown={(e) => { if (e.key === 'Escape') closePanel(); }}>
            <div className="ssl-panel-head">
              <div><h2>{name(selected)}</h2><p>{selected.studentId} · {selected.email || '—'}</p></div>
              <button type="button" className="ssl-close" onClick={closePanel} aria-label="Close details" title="Close">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>
            {details}
          </aside>
        )}
      </div>
    </section>
  );
}
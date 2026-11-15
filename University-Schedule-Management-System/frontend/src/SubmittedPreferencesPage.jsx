import { useEffect, useState } from 'react';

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

export default function SubmittedPreferencesPage({ base, token }) {
  const [studentId, setStudentId] = useState('');
  const [searchText, setSearchText] = useState('');
  const [studentsOpen, setStudentsOpen] = useState(false);
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');

  // Staff pick from the advising students stored in the database.
  useEffect(() => {
    let cancelled = false;
    async function loadStudents() {
      setStudentsLoading(true);
      setStudentsError('');
      try {
        const response = await fetch(
          `${base.replace(/\/$/, '')}/api/students?studentType=advising`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load the advising students.');
        if (!cancelled) {
          setStudents((data.students || []).filter((s) => s.studentId && s.accountStatus !== 'inactive'));
        }
      } catch (requestError) {
        if (!cancelled) setStudentsError(requestError.message);
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    }
    loadStudents();
    return () => { cancelled = true; };
  }, [base, token]);

  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function search(reference = studentId) {
    if (reference && typeof reference.preventDefault === 'function') {
      reference.preventDefault();
      reference = studentId;
    }
    const id = String(reference || '').trim();
    if (!id) return;
    setStudentId(id);
    setLoading(true);
    setError('');
    setRecord(null);
    try {
      const response = await fetch(
        `${base.replace(/\/$/, '')}/api/academic/students/${encodeURIComponent(id)}/preferences`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'We couldn’t load submitted preferences.');
      setRecord(data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  const matchingStudents = studentsOpen
    ? (searchText.trim()
      ? students.filter(item => [item.fullName, item.name, item.email, item.studentId]
        .some(value => String(value || '').toLocaleLowerCase().includes(searchText.trim().toLocaleLowerCase())))
      : students)
    : [];

  function submitStudentSearch(event) {
    event.preventDefault();
    if (studentId) {
      search(studentId);
      return;
    }
    const query = searchText.trim().toLocaleLowerCase();
    const matches = students.filter(item => [item.fullName, item.name, item.email, item.studentId]
      .some(value => String(value || '').toLocaleLowerCase().includes(query)));
    if (query && matches.length === 1) {
      const selected = matches[0];
      setStudentId(selected.studentId);
      setSearchText(selected.fullName || selected.name || selected.studentId);
      setStudentsOpen(false);
      search(selected.studentId);
    } else {
      setError(!query ? 'Search for a student by name, email or ID.' : matches.length ? 'Select a student from the matching results.' : 'No matching student was found.');
    }
  }

  const student = record?.student;
  const preferences = record?.preferences;

  return (
    <section className="submitted-preferences-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Submitted scheduling preferences</div>
          <h1>Submitted scheduling preferences</h1>

        </div>
      </div>

      <form className="submitted-preferences-search submitted-preferences-searchable" onSubmit={submitStudentSearch}>
        <div className="submitted-student-search-field">
          <label htmlFor="submitted-preferences-student-search">Search students</label>
          <div className="submitted-student-search-input"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="submitted-preferences-student-search" type="search" value={searchText} placeholder={studentsLoading ? 'Loading students…' : 'Search by student name, GUC email or ID'} disabled={studentsLoading} autoComplete="off" aria-autocomplete="list" aria-expanded={studentsOpen} aria-controls="submitted-preferences-student-options" onFocus={() => setStudentsOpen(true)} onChange={event => { setStudentsOpen(true); setSearchText(event.target.value); setStudentId(''); setRecord(null); setError(''); }} /><button type="button" className="submitted-student-search-toggle" aria-label={studentsOpen ? 'Hide student list' : 'Show student list'} aria-expanded={studentsOpen} onClick={() => setStudentsOpen(open => !open)}><svg className={studentsOpen ? 'is-open' : ''} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button></div>
          {studentsOpen && <div className="submitted-student-search-results" id="submitted-preferences-student-options" role="listbox" aria-label="Advising students">{studentsLoading ? <div className="submitted-student-search-empty">Loading students…</div> : matchingStudents.length ? matchingStudents.map(item => <button type="button" role="option" aria-selected={studentId === item.studentId} key={item.id || item.studentId} onClick={() => { setStudentId(item.studentId); setSearchText(item.fullName || item.name || item.studentId); setStudentsOpen(false); setError(''); search(item.studentId); }}><b>{item.fullName || item.name || 'Student'}</b><span>{item.studentId}{item.email ? ` · ${item.email}` : ''}</span></button>) : <div className="submitted-student-search-empty">No matching students found.</div>}</div>}
        </div>
        <button className="action-submit" disabled={loading}>
          {loading ? 'Loading preferences…' : 'View submitted preferences'}
        </button>
      </form>
      {studentsError && <div className="notice error-notice submitted-preferences-error" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}

      {error && <div className="notice error-notice submitted-preferences-error" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}

      {record && student && (
        <div className="submitted-preferences-record">
          <section className="submitted-student-card">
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
                  <PreferenceSection
                    key={section.key}
                    section={section}
                    entries={preferences[section.key]}
                  />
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
    </section>
  );
}

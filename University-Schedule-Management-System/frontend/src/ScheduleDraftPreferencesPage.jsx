import { useEffect, useState } from 'react';

const preferenceSections = [
  { key: 'preferredDays', title: 'Preferred days', description: 'Days the student prefers to attend classes.' },
  { key: 'avoidedDays', title: 'Avoided days', description: 'Days the student prefers not to attend classes.' },
  { key: 'preferredTimeRanges', title: 'Preferred time ranges', description: 'Preferred windows for classes.' },
  { key: 'avoidedTimeRanges', title: 'Avoided time ranges', description: 'Times the student prefers to avoid.' },
  { key: 'preferredGroups', title: 'Preferred groups', description: 'Preferred course groups.' },
  { key: 'desiredDaysOff', title: 'Desired days off', description: 'Days the student would ideally keep free.' }
];

function formatTimeRange(item) {
  if (!item) return '—';
  const day = item.day || 'Any day';
  const start = item.start || '—';
  const end = item.end || '—';
  return `${day} · ${start}–${end}`;
}

function formatGroup(item) {
  if (!item) return '—';
  const group = item.group ? `Group ${item.group}` : '—';
  const course = item.courseCode ? ` (${item.courseCode})` : '';
  return `${group}${course}`;
}

function PreferenceSection({ section, entries = [], showTimeRanges = false }) {
  const ordered = [...entries].sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));

  return (
    <section className="draft-preference-section">
      <header>
        <div>
          <h2>{section.title}</h2>

        </div>
        <span>{entries.length} {entries.length === 1 ? 'preference' : 'preferences'}</span>
      </header>
      {ordered.length ? (
        <ol className="draft-preference-list">
          {ordered.map((item, index) => {
            let value = '—';
            if (section.key === 'preferredDays' || section.key === 'avoidedDays' || section.key === 'desiredDaysOff') {
              value = item.day || '—';
            } else if (section.key === 'preferredTimeRanges' || section.key === 'avoidedTimeRanges') {
              value = formatTimeRange(item);
            } else if (section.key === 'preferredGroups') {
              value = formatGroup(item);
            } else {
              value = item.value || '—';
            }
            return (
              <li key={`${section.key}-${item.priority}-${index}`}>
                <span className="draft-priority">Priority {item.priority ?? '—'}</span>
                <b>{value}</b>
              </li>
            );
          })}
        </ol>
      ) : <p className="draft-preference-empty">No preferences submitted in this category.</p>}
    </section>
  );
}

export default function ScheduleDraftPreferencesPage({ base, token }) {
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

  async function loadPreferences(reference = studentId) {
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
        `${base.replace(/\/$/, '')}/api/schedule-draft/student-preferences/${encodeURIComponent(id)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'We couldn’t load the student preferences for the draft schedule.');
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
      loadPreferences(studentId);
      return;
    }
    const query = searchText.trim().toLocaleLowerCase();
    const matches = students.filter(item => [item.fullName, item.name, item.email, item.studentId]
      .some(value => String(value || '').toLocaleLowerCase().includes(query)));
    if (query && matches.length === 1) {
      setStudentId(matches[0].studentId);
      setSearchText(matches[0].fullName || matches[0].name || matches[0].studentId);
      setStudentsOpen(false);
      loadPreferences(matches[0].studentId);
    } else {
      setError(!query ? 'Search for a student by name, email or ID.' : matches.length ? 'Select a student from the matching results.' : 'No matching student was found.');
    }
  }

  const student = record?.student;
  const preferences = record?.preferences;

  return (
    <section className="schedule-draft-preferences-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Schedule draft</div>
          <h1>View preferences while drafting schedule</h1>
         </div>
      </div>

      <div className="draft-preferences-card">
        <div className="transcript-step">
          <span>1</span>
          <div>
            <h2>Find the student</h2>

          </div>
        </div>
        <form className="transcript-search-form draft-preferences-search" onSubmit={submitStudentSearch}>
          <div className="draft-student-search-field">
            <label htmlFor="draft-preferences-student-search">Search students</label>
            <div className="draft-student-search-input"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><input id="draft-preferences-student-search" type="search" value={searchText} placeholder={studentsLoading ? 'Loading students…' : 'Search by student name, GUC email or ID'} disabled={studentsLoading} autoComplete="off" aria-autocomplete="list" aria-expanded={studentsOpen} aria-controls="draft-preferences-student-options" onFocus={() => setStudentsOpen(true)} onChange={event => { setStudentsOpen(true); setSearchText(event.target.value); setStudentId(''); setRecord(null); setError(''); }} /><button type="button" className="draft-student-search-toggle" aria-label={studentsOpen ? 'Hide student list' : 'Show student list'} aria-expanded={studentsOpen} onClick={() => setStudentsOpen(open => !open)}><svg className={studentsOpen ? 'is-open' : ''} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button></div>
            {studentsOpen && <div className="draft-student-search-results" id="draft-preferences-student-options" role="listbox" aria-label="Advising students">{studentsLoading ? <div className="draft-student-search-empty">Loading students…</div> : matchingStudents.length ? matchingStudents.map(item => <button type="button" role="option" aria-selected={studentId === item.studentId} key={item.id || item.studentId} onClick={() => { setStudentId(item.studentId); setSearchText(item.fullName || item.name || item.studentId); setStudentsOpen(false); setError(''); loadPreferences(item.studentId); }}><b>{item.fullName || item.name || 'Student'}</b><span>{item.studentId}{item.email ? ` · ${item.email}` : ''}</span></button>) : <div className="draft-student-search-empty">No matching students found.</div>}</div>}
          </div>
          <button className="action-submit" disabled={loading}>
            {loading ? 'Loading preferences…' : 'View preferences for draft schedule'}
          </button>
        </form>
        {studentsError && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{studentsError}</div></div>}
      </div>

      {error && (
        <div className="notice error-notice" role="alert">
          <span className="notice-icon">!</span>
          <div>{error}</div>
        </div>
      )}

      {record && student && (
        <div className="draft-preferences-record">
          <section className="draft-student-card">
            <div className="draft-student-heading">
              <span className="draft-student-avatar">
                {(student.name || '?').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
              </span>
              <div>
                <span className="draft-student-eyebrow">ADVISING STUDENT</span>
                <h2>{student.name || 'Name unavailable'}</h2>
                <p>{student.email || 'Email unavailable'}</p>
              </div>
            </div>
            <div className="draft-student-details">
              <div><span>Student ID</span><b>{student.studentId || 'Unavailable'}</b></div>
              <div><span>Major</span><b>{student.major || 'Not specified'}</b></div>
              <div><span>Faculty</span><b>{student.faculty || 'Not specified'}</b></div>
              <div><span>Current semester</span><b>{student.currentSemester || 'Not specified'}</b></div>
            </div>
            <div className="draft-timestamps">
              {preferences?.submittedAt ? (
                <>
                  <span>Submitted {new Date(preferences.submittedAt).toLocaleString()}</span>
                  {preferences?.updatedAt && <span>Last updated {new Date(preferences.updatedAt).toLocaleString()}</span>}
                </>
              ) : (
                <span>No preferences submitted yet</span>
              )}
            </div>
          </section>

          {!preferences?.submittedAt ? (
            <div className="draft-preferences-empty">
              This student has not submitted scheduling preferences yet.
            </div>
          ) : (
            <>
              <div className="draft-preferences-grid">
                {preferenceSections.map((section) => (
                  <PreferenceSection
                    key={section.key}
                    section={section}
                    entries={preferences[section.key]}
                  />
                ))}
              </div>

              {preferences.note && (
                <section className="draft-student-note">
                  <h2>Student note</h2>
                  <p>{preferences.note}</p>
                </section>
              )}


            </>
          )}
        </div>
      )}


    </section>
  );
}

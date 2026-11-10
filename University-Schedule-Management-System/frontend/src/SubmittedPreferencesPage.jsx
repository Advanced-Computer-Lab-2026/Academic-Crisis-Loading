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
          <p>{section.description}</p>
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

  async function search(event) {
    event.preventDefault();
    const id = studentId.trim();
    if (!id) return;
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

  const student = record?.student;
  const preferences = record?.preferences;

  return (
    <section className="submitted-preferences-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Submitted scheduling preferences</div>
          <h1>Submitted scheduling preferences</h1>
          <p>View all schedule preferences submitted by an advising student, ordered by priority.</p>
        </div>
        <span className="status-chip">Advisor view</span>
      </div>

      <form className="submitted-preferences-search" onSubmit={search}>
        <label className="form-field">
          <span>Advising student ID</span>
          <select
              required
              value={studentId}
              onChange={(event) => setStudentId(event.target.value)}
              disabled={studentsLoading}
            >
              <option value="">{studentsLoading ? 'Loading students…' : 'Select an advising student'}</option>
              {students.map((student) => (
                <option key={student.id || student.studentId} value={student.studentId}>
                  {student.studentId} — {student.fullName}
                </option>
              ))}
            </select>
        </label>
        <button className="action-submit" disabled={loading}>
          {loading ? 'Loading preferences…' : 'View submitted preferences'}
        </button>
      </form>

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
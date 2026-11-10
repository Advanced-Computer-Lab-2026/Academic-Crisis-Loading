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
          <p>{section.description}</p>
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

  async function loadPreferences(event) {
    event.preventDefault();
    const id = studentId.trim();
    if (!id) return;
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
            <p>Choose an advising student to view their submitted scheduling preferences alongside your draft schedule work.</p>
          </div>
        </div>
        <form className="transcript-search-form" onSubmit={loadPreferences}>
          <label className="form-field">
            <span>Advising student ID<i className="required-mark">Required</i></span>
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
            {loading ? 'Loading preferences…' : 'View preferences for draft schedule'}
          </button>
        </form>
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
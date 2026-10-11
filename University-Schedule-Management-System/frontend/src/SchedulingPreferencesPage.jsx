import { useEffect, useState } from 'react';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EMPTY_PREFERENCES = {
  preferredDays: [],
  avoidedDays: [],
  preferredTimeRanges: [],
  avoidedTimeRanges: [],
  preferredGroups: [],
  desiredDaysOff: [],
  note: ''
};

const sections = [
  { key: 'preferredDays', title: 'Preferred days', kind: 'day', description: 'Days you would prefer to attend classes.' },
  { key: 'avoidedDays', title: 'Avoided days', kind: 'day', description: 'Days you would prefer not to attend classes.' },
  { key: 'preferredTimeRanges', title: 'Preferred time ranges', kind: 'time', description: 'Preferred time windows; optionally apply a window to one day.' },
  { key: 'avoidedTimeRanges', title: 'Avoided time ranges', kind: 'time', description: 'Time windows you would prefer not to attend.' },
  { key: 'preferredGroups', title: 'Preferred groups', kind: 'group', description: 'Course groups you would prefer, optionally for a specific course.' },
  { key: 'desiredDaysOff', title: 'Desired days off', kind: 'day', description: 'Days you would ideally like to keep free.' }
];

function createEntry(kind, priority) {
  if (kind === 'day') return { day: 'Sunday', priority };
  if (kind === 'time') return { day: '', start: '09:00', end: '10:00', priority };
  return { group: '', courseCode: '', priority };
}

async function request(url, token, options = {}) {
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers };
  const response = await fetch(url, { ...options, headers });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'We couldn’t load scheduling preferences.');
  return data;
}

function PreferenceSection({ section, entries, disabled, onChange }) {
  const orderedEntries = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const priorityA = Number(a.entry.priority);
      const priorityB = Number(b.entry.priority);
      const normalizedA = Number.isFinite(priorityA) && priorityA > 0 ? priorityA : Infinity;
      const normalizedB = Number.isFinite(priorityB) && priorityB > 0 ? priorityB : Infinity;
      return normalizedA - normalizedB || a.index - b.index;
    });

  function update(index, key, value) {
    onChange(entries.map((entry, row) => row === index ? { ...entry, [key]: value } : entry));
  }

  return (
    <section className="preference-section">
      <header className="preference-section-heading">
        <div>
          <h2>{section.title}</h2>
          <p>{section.description}</p>
        </div>
        {!disabled && (
          <button
            type="button"
            className="secondary-button preference-add"
            onClick={() => onChange([...entries, createEntry(section.kind, entries.length + 1)])}
          >
            + Add
          </button>
        )}
      </header>
      {entries.length === 0
        ? <p className="preference-empty">No preferences added.</p>
        : <div className="preference-rows">
          {orderedEntries.map(({ entry, index }) => (
            <div className="preference-row" key={`${section.key}-${index}`}>
              {section.kind === 'day' && (
                <label className="form-field">
                  <span>Day</span>
                  <select disabled={disabled} value={entry.day || ''} onChange={event => update(index, 'day', event.target.value)}>
                    {DAYS.map(day => <option key={day} value={day}>{day}</option>)}
                  </select>
                </label>
              )}
              {section.kind === 'time' && (
                <>
                  <label className="form-field">
                    <span>Day <small>(optional)</small></span>
                    <select disabled={disabled} value={entry.day || ''} onChange={event => update(index, 'day', event.target.value)}>
                      <option value="">Any day</option>
                      {DAYS.map(day => <option key={day} value={day}>{day}</option>)}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>From</span>
                    <input type="time" disabled={disabled} required value={entry.start || ''} onChange={event => update(index, 'start', event.target.value)} />
                  </label>
                  <label className="form-field">
                    <span>To</span>
                    <input type="time" disabled={disabled} required value={entry.end || ''} onChange={event => update(index, 'end', event.target.value)} />
                  </label>
                </>
              )}
              {section.kind === 'group' && (
                <>
                  <label className="form-field">
                    <span>Group</span>
                    <input disabled={disabled} required maxLength={40} value={entry.group || ''} onChange={event => update(index, 'group', event.target.value)} placeholder="e.g. 3" />
                  </label>
                  <label className="form-field">
                    <span>Course code <small>(optional)</small></span>
                    <input disabled={disabled} maxLength={20} value={entry.courseCode || ''} onChange={event => update(index, 'courseCode', event.target.value)} placeholder="e.g. CSEN 101" />
                  </label>
                </>
              )}
              <label className="form-field preference-priority">
                <span>Priority</span>
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  required
                  disabled={disabled}
                  value={entry.priority ?? index + 1}
                  onChange={event => update(index, 'priority', event.target.value === '' ? '' : Number(event.target.value))}
                />
              </label>
              {!disabled && (
                <button
                  type="button"
                  className="preference-remove"
                  aria-label={`Remove ${section.title} preference ${index + 1}`}
                  onClick={() => onChange(entries.filter((_, row) => row !== index))}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>}
    </section>
  );
}

export default function SchedulingPreferencesPage({ base, token }) {
  const [preferences, setPreferences] = useState(EMPTY_PREFERENCES);
  const [deadline, setDeadline] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [submittedAt, setSubmittedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    request(`${base.replace(/\/$/, '')}/api/users/me/scheduling-preferences`, token)
      .then(data => {
        if (!active) return;
        const saved = data.schedulingPreferences || {};
        setPreferences({ ...EMPTY_PREFERENCES, ...saved });
        setDeadline(data.deadline || null);
        setCanEdit(data.canEdit ?? true);        
        setSubmittedAt(saved.submittedAt || null);
        if (data.deadlineMessage) setError(data.deadlineMessage);
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [base, token]);

  function updateSection(key, value) {
    setPreferences(current => ({ ...current, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const data = await request(
        `${base.replace(/\/$/, '')}/api/users/me/scheduling-preferences`,
        token,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(preferences)
        }
      );
      const saved = data.schedulingPreferences || preferences;
      setPreferences({ ...EMPTY_PREFERENCES, ...saved });
      setSubmittedAt(saved.submittedAt || submittedAt);
      setDeadline(data.deadline || deadline);
      setCanEdit(true);
      setSuccess(data.message || 'Scheduling preferences saved.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="preferences-page">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Scheduling preferences</div>
          <h1>Scheduling preferences</h1>
          <p>Tell us which days, times and groups work best for your schedule.</p>
        </div>
        <span className={`status-chip ${canEdit ? '' : 'unavailable'}`}>
          {loading ? 'Loading' : canEdit ? 'Open for updates' : 'Closed'}
        </span>
      </div>

      {deadline && (
        <div className="preference-deadline">
          <span>Advising deadline</span>
          <b>{new Date(deadline).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</b>
          {submittedAt && <small>Last submitted {new Date(submittedAt).toLocaleString()}</small>}
        </div>
      )}

      <div className="preference-policy" role="note">
        <b>Important</b>
        <p>
          Preferences are not guaranteed and cannot override mandatory courses, prerequisites,
          published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.
        </p>
      </div>

      {loading ? (
        <div className="preferences-loading" role="status"><span className="transcript-spinner" />Loading your saved preferences…</div>
      ) : (
        <form className="preferences-form" onSubmit={save}>
          <div className="preferences-intro">
            <h2>{submittedAt ? 'Update your preferences' : 'Set your preferences'}</h2>
            <p>Add preferences and rank them by priority. A lower number means a higher priority.</p>
          </div>
          {sections.map(section => (
            <PreferenceSection
              key={section.key}
              section={section}
              entries={preferences[section.key] || []}
              disabled={!canEdit || saving}
              onChange={value => updateSection(section.key, value)}
            />
          ))}
          <label className="form-field preference-note">
            <span>Optional note</span>
            <textarea
              rows="4"
              maxLength="1000"
              disabled={!canEdit || saving}
              value={preferences.note || ''}
              onChange={event => updateSection('note', event.target.value)}
              placeholder="Add any other scheduling information you would like us to consider."
            />
          </label>
          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
          {success && <div className="notice success-notice" role="status"><span className="notice-icon">✓</span><div>{success}</div></div>}
          <div className="preferences-submit-row">
            <p>{canEdit ? 'You can submit or update these preferences until the advising deadline.' : 'Submissions and updates are unavailable because the advising deadline has passed or is not configured.'}</p>
            <button className="action-submit" disabled={!canEdit || saving}>
              {saving ? 'Saving…' : submittedAt ? 'Update preferences' : 'Submit preferences'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

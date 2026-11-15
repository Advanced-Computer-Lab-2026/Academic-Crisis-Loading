import { useEffect, useState } from 'react';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorToast from './ErrorToast.jsx';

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

function copyPreferences(value = {}) {
  return {
    ...EMPTY_PREFERENCES,
    ...value,
    preferredDays: (value.preferredDays || []).map(entry => ({ ...entry })),
    avoidedDays: (value.avoidedDays || []).map(entry => ({ ...entry })),
    preferredTimeRanges: (value.preferredTimeRanges || []).map(entry => ({ ...entry })),
    avoidedTimeRanges: (value.avoidedTimeRanges || []).map(entry => ({ ...entry })),
    preferredGroups: (value.preferredGroups || []).map(entry => ({ ...entry })),
    desiredDaysOff: (value.desiredDaysOff || []).map(entry => ({ ...entry }))
  };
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

function PreferenceDetails({ preference }) {
  function entryText(section, entry, index) {
    const priority = `Priority ${entry.priority || index + 1}`;
    if (section.kind === 'day') return `${entry.day || 'Day not specified'} · ${priority}`;
    if (section.kind === 'time') return `${entry.day || 'Any day'}, ${entry.start || '—'}–${entry.end || '—'} · ${priority}`;
    return `${entry.courseCode ? `${entry.courseCode}: ` : ''}Group ${entry.group || 'not specified'} · ${priority}`;
  }

  return <div className="preference-details-grid">
    {sections.map(section => {
      const entries = preference[section.key] || [];
      return <section className="preference-detail-section" key={section.key}>
        <h3>{section.title}<span>{entries.length}</span></h3>
        {entries.length ? <ul>{entries.map((entry, index) => <li key={`${section.key}-${index}`}>{entryText(section, entry, index)}</li>)}</ul> : <p>No preferences added.</p>}
      </section>;
    })}
    {preference.note && <section className="preference-detail-note"><h3>Optional note</h3><p>{preference.note}</p></section>}
  </div>;
}

export default function SchedulingPreferencesPage({ base, token }) {
  const [submissions, setSubmissions] = useState([]);
  const [deadline, setDeadline] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [submittedAt, setSubmittedAt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);
  const [draft, setDraft] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [validationToast, setValidationToast] = useState('');
  const [expanded, setExpanded] = useState({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    request(`${base.replace(/\/$/, '')}/api/users/me/scheduling-preferences`, token)
      .then(data => {
        if (!active) return;
        const saved = data.schedulingPreferences || {};
        setSubmissions(saved.submissions || (saved.submittedAt ? [{ ...saved, id: 'legacy' }] : []));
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
    setValidationToast('');
    setDraft(current => ({ ...current, [key]: value }));
  }

  function openAdd() {
    setError('');
    setValidationToast('');
    setDraft(copyPreferences());
    setModal({ mode: 'add' });
  }

  function openUpdate(submission) {
    setError('');
    setValidationToast('');
    setDraft(copyPreferences(submission));
    setModal({ mode: 'update', id: submission.id });
  }

  function requestSave(event) {
    event.preventDefault();
    const hasPreference = sections.some(section => (draft?.[section.key] || []).length > 0);
    if (!hasPreference) {
      setValidationToast('Add at least one scheduling preference before saving.');
      return;
    }
    setError('');
    setConfirming(true);
  }

  async function save() {
    if (!modal || !draft) return;
    setConfirming(false);
    setSaving(true);
    setError('');
    try {
      const data = await request(
        `${base.replace(/\/$/, '')}/api/users/me/scheduling-preferences`,
        token,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...draft,
            submissionAction: modal.mode === 'update' ? 'update' : 'add',
            ...(modal.mode === 'update' ? { submissionId: modal.id } : {})
          })
        }
      );
      const saved = data.schedulingPreferences || {};
      setSubmissions(saved.submissions || []);
      setSubmittedAt(saved.submittedAt || submittedAt);
      setDeadline(data.deadline || deadline);
      setCanEdit(data.canEdit ?? true);
      setModal(null);
      setDraft(null);
      setToastMessage(modal.mode === 'update' ? 'Scheduling preference updated successfully.' : 'Scheduling preference added successfully.');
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

        </div>
        <div className="preferences-page-actions">
          <button type="button" className="action-submit" disabled={loading || !canEdit} onClick={openAdd}>+ Add a scheduling preference</button>
        </div>
      </div>

      {deadline && (
        <div className="preference-deadline">
          <span>Advising deadline</span>
          <b>{new Date(deadline).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</b>
          {submittedAt && <small>Last submitted {new Date(submittedAt).toLocaleString()}</small>}
        </div>
      )}

      {loading ? (
        <div className="preferences-loading" role="status"><span className="transcript-spinner" />Loading your saved preferences…</div>
      ) : (
        <>
          <div className="preference-submissions-title"><div><h2>Submitted scheduling preferences</h2><p>Expand a submission to review its details or update it before the advising deadline.</p></div></div>
          {submissions.length ? <div className="preference-submissions-list">
            {submissions.map((submission, index) => <article className={`preference-submission-card${expanded[submission.id] ? ' is-expanded' : ''}`} key={submission.id || index}>
              <header className="preference-submission-header">
                <div className="preference-submission-title"><b>Scheduling preference {submissions.length > 1 ? `#${index + 1}` : ''}</b><small>{submission.submittedAt ? `Submitted ${new Date(submission.submittedAt).toLocaleString()}` : 'Submission date unavailable'}</small></div>
                <button type="button" className="secondary-button preference-update-button" disabled={!canEdit} onClick={() => openUpdate(submission)}>Update</button>
                <button type="button" className="preference-submission-expand" aria-expanded={Boolean(expanded[submission.id])} aria-label={`${expanded[submission.id] ? 'Collapse' : 'Expand'} scheduling preference ${index + 1}`} onClick={() => setExpanded(current => ({ ...current, [submission.id]: !current[submission.id] }))}><svg className={expanded[submission.id] ? 'is-open' : ''} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
              </header>
              {expanded[submission.id] && <PreferenceDetails preference={submission} />}
            </article>)}
          </div> : <div className="preference-submissions-empty">No scheduling preferences have been submitted yet. Use <b>+ Add a scheduling preference</b> to create one.</div>}
          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
        </>
      )}

      {modal && draft && <div className="preference-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !confirming) { setModal(null); setDraft(null); setError(''); } }}>
        <section className="preference-modal" role="dialog" aria-modal="true" aria-labelledby="preference-modal-title">
          <header className="preference-modal-header"><h2 id="preference-modal-title">{modal.mode === 'add' ? 'Add a scheduling preference' : 'Update scheduling preference'}</h2><button type="button" className="preference-modal-x" aria-label="Close preference window" onClick={() => { if (!confirming && !saving) { setModal(null); setDraft(null); setError(''); } }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
          <form onSubmit={requestSave}>
            <div className="preference-modal-content">
              {sections.map(section => <PreferenceSection key={section.key} section={section} entries={draft[section.key] || []} disabled={!canEdit || saving} onChange={value => updateSection(section.key, value)} />)}
              <label className="form-field preference-note"><span>Optional note</span><textarea rows="4" maxLength="1000" disabled={!canEdit || saving} value={draft.note || ''} onChange={event => updateSection('note', event.target.value)} placeholder="Add any other scheduling information you would like us to consider." /></label>
              {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
            </div>
            <footer className="preference-modal-footer"><button type="button" className="quiet-button" disabled={saving} onClick={() => { setModal(null); setDraft(null); setError(''); }}>Cancel</button><button type="submit" className="action-submit" disabled={!canEdit || saving}>{saving ? 'Saving…' : modal.mode === 'add' ? 'Add preference' : 'Save changes'}</button></footer>
          </form>
        </section>
        {confirming && <div className="preference-confirm-backdrop"><section className="preference-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="preference-confirm-title"><button type="button" className="preference-modal-x" aria-label="Close confirmation" onClick={() => setConfirming(false)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button><h2 id="preference-confirm-title">{modal.mode === 'add' ? 'Add this scheduling preference?' : 'Save these preference changes?'}</h2><p>{modal.mode === 'add' ? 'This preference will be submitted for your advisor to consider.' : 'Your updated preference details will be submitted for your advisor to consider.'}</p><div><button type="button" className="quiet-button" onClick={() => setConfirming(false)}>No</button><button type="button" className="action-submit" disabled={saving} onClick={save}>Yes</button></div></section></div>}
      </div>}
      {toastMessage && <LoginSuccessToast message={toastMessage} dismissLabel="Dismiss scheduling preference confirmation" onDismiss={() => setToastMessage('')} />}
      {validationToast && <ErrorToast message={validationToast} dismissLabel="Dismiss scheduling preference validation" onDismiss={() => setValidationToast('')} />}
    </section>
  );
}

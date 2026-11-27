import { Loading, PageHead, useEnhanced } from './Enhanced.jsx';
import { useEffect, useState } from 'react';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorToast from './ErrorToast.jsx';
import PreferenceEditor from './PreferenceEditor.jsx';
import { Icon } from './CourseHubParts.jsx';
import { DAYS, createEntry, preferenceBody, preferenceSections as sections } from './schedulingPreferences.js';

const EMPTY_PREFERENCES = {
  preferredDays: [],
  avoidedDays: [],
  preferredTimeRanges: [],
  avoidedTimeRanges: [],
  preferredGroups: [],
  desiredDaysOff: [],
  note: ''
};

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

// Details of one submission on the enhanced page.
function PreferenceSummary({ preference }) {
  const order = entries => entries.map((entry, index) => ({ ...entry, priority: entry.priority || index + 1 })).sort((a, b) => a.priority - b.priority);
  const facts = (kind, entry) => kind === 'day' ? [entry.day || 'Day not specified']
    : kind === 'time' ? [`${entry.start || '—'}–${entry.end || '—'}`, entry.day || 'Any day']
    : [`Group ${entry.group || 'not specified'}`, entry.courseCode];
  return <div className="ps-wrap"><div className="ps-body">
    <div className="ps-grid">{sections.map(section => {
      const entries = order(preference[section.key] || []);
      return <section className={`ps-card is-${section.tone}${entries.length ? '' : ' is-empty'}`} key={section.key}>
        <header><span aria-hidden="true"><Icon name={section.icon} size={19}/></span><h3>{section.title}</h3><em>{entries.length}</em></header>
        {entries.length ? <ul>{entries.map((entry, index) => { const [main, sub] = facts(section.kind, entry); return <li key={index}><div><b>{main}</b>{sub && <small>{sub}</small>}</div><span>Priority {entry.priority}</span></li>; })}</ul> : <p>No preferences added.</p>}
      </section>;
    })}</div>
    {preference.note && <section className="ps-note"><span aria-hidden="true"><Icon name="note" size={19}/></span><div><h3>Optional note</h3><p>{preference.note}</p></div></section>}
  </div></div>;
}

export default function SchedulingPreferencesPage({ base, token }) {
  const enhanced = useEnhanced();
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
  const [deadlineClosed, setDeadlineClosed] = useState(false); // closed until the page is opened again
  const [deadlineLeaving, setDeadlineLeaving] = useState(false);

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

  function closeDeadline() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setDeadlineClosed(true);
    else setDeadlineLeaving(true);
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

  async function save(value = draft) {
    if (!modal || !value) return;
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
            ...preferenceBody(value),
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
      if (enhanced) setValidationToast(requestError.message);
      else setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="preferences-page">
      {!enhanced && <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services <span>›</span> Scheduling preferences</div>
          <h1>Scheduling preferences</h1>

        </div>
        {!loading && !submissions.length && <div className="preferences-page-actions">
          <button type="button" className="action-submit" disabled={!canEdit} onClick={openAdd}>+ Add a scheduling preference</button>
        </div>}
      </div>}

      {deadline && !(enhanced && deadlineClosed) && (
        <div className={`preference-deadline${deadlineLeaving ? ' is-leaving' : ''}`} onAnimationEnd={event => { if (deadlineLeaving && event.target === event.currentTarget) setDeadlineClosed(true); }}>
          <span>Advising deadline</span>
          <b>{new Date(deadline).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</b>
          {submittedAt && <small>Last submitted {new Date(submittedAt).toLocaleString()}</small>}
          {enhanced && <button type="button" className="preference-deadline-close" aria-label="Close advising deadline message" title="Close" onClick={closeDeadline}><Icon name="close" size={18}/></button>}
        </div>
      )}
      {/* One scheduling preference per student: "+ Add" only while none exists, then it is updated. */}
      {enhanced && !loading && !submissions.length && <PageHead actions={<button type="button" className="primary-button pe-open" disabled={!canEdit} onClick={openAdd}>+ Add</button>}/>}

      {loading ? (
        <Loading label="Loading your saved preferences…"><div className="preferences-loading" role="status"><span className="transcript-spinner" />Loading your saved preferences…</div></Loading>
      ) : (
        <>
          {!enhanced && <div className="preference-submissions-title"><div><h2>Submitted scheduling preferences</h2><p>Expand a submission to review its details or update it before the advising deadline.</p></div></div>}
          {submissions.length ? <div className="preference-submissions-list">
            {submissions.map((submission, index) => <article className={`preference-submission-card${expanded[submission.id] ? ' is-expanded' : ''}`} key={submission.id || index}>
              <header className="preference-submission-header">
                {enhanced && <span className="ps-icon" aria-hidden="true"><Icon name="sliders" size={22}/></span>}
                <div className="preference-submission-title"><b>Scheduling preference {submissions.length > 1 ? `#${index + 1}` : ''}</b><small>{submission.submittedAt ? `Submitted ${new Date(submission.submittedAt).toLocaleString()}` : 'Submission date unavailable'}</small></div>
                <button type="button" className="secondary-button preference-update-button" disabled={!canEdit} onClick={() => openUpdate(submission)}>Update</button>
                <button type="button" className="preference-submission-expand" aria-expanded={Boolean(expanded[submission.id])} aria-label={`${expanded[submission.id] ? 'Collapse' : 'Expand'} scheduling preference ${index + 1}`} onClick={() => setExpanded(current => ({ ...current, [submission.id]: !current[submission.id] }))}><svg className={expanded[submission.id] ? 'is-open' : ''} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
              </header>
              {expanded[submission.id] && (enhanced ? <PreferenceSummary preference={submission} /> : <PreferenceDetails preference={submission} />)}
            </article>)}
          </div> : <div className="preference-submissions-empty">No scheduling preferences have been submitted yet. Use <b>{enhanced ? '+ Add' : '+ Add a scheduling preference'}</b> to create one.</div>}
          {error && <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>{error}</div></div>}
        </>
      )}

      {enhanced && modal && draft && <PreferenceEditor mode={modal.mode} initial={draft} disabled={!canEdit} saving={saving} onClose={() => { setModal(null); setDraft(null); }} onSave={save}/>}
      {!enhanced && modal && draft && <div className="preference-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !confirming) { setModal(null); setDraft(null); setError(''); } }}>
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
        {confirming && <div className="preference-confirm-backdrop"><section className="preference-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="preference-confirm-title"><button type="button" className="preference-modal-x" aria-label="Close confirmation" onClick={() => setConfirming(false)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button><h2 id="preference-confirm-title">{modal.mode === 'add' ? 'Add this scheduling preference?' : 'Save these preference changes?'}</h2><p>{modal.mode === 'add' ? 'This preference will be submitted for your advisor to consider.' : 'Your updated preference details will be submitted for your advisor to consider.'}</p><div><button type="button" className="quiet-button" onClick={() => setConfirming(false)}>No</button><button type="button" className="action-submit" disabled={saving} onClick={() => save()}>Yes</button></div></section></div>}
      </div>}
      {toastMessage && <LoginSuccessToast topLayer={Boolean(enhanced)} message={toastMessage} dismissLabel="Dismiss scheduling preference confirmation" onDismiss={() => setToastMessage('')} />}
      {validationToast && <ErrorToast message={validationToast} dismissLabel="Dismiss scheduling preference validation" onDismiss={() => setValidationToast('')} />}
    </section>
  );
}

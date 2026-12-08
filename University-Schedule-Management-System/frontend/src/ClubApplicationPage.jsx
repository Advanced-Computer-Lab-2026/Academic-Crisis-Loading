import { useEffect, useId, useState } from 'react';
import SchedulePreview from './SchedulePreview.jsx';
import './clubs.css';

const MAX_CV = 5 * 1024 * 1024;

// The page a student reaches after choosing "Apply" on a club track.
export default function ClubApplicationPage({ request, club, track, termId, onBack, onDone }) {
  const [form, setForm] = useState({ fullName: '', major: '', gpa: '', motivation: '', previousActivities: '' });
  const [cv, setCv] = useState(null);
  const [requestTrackHead, setRequestTrackHead] = useState(false);
  const [preview, setPreview] = useState(null);
  const [showSchedule, setShowSchedule] = useState(true);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const scheduleId = useId();
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    request('/api/clubs/application-defaults')
      .then((d) => setForm((f) => ({ ...f, fullName: d.fullName || '', major: d.major || '', gpa: d.gpa === '' ? '' : String(d.gpa) })))
      .catch(() => {});
    request(`/api/clubs/${club.id}/preview?term=${encodeURIComponent(termId)}&track=${encodeURIComponent(track.id || '')}`)
      .then(setPreview)
      .catch((e) => setError(e.message));
  }, [request, club.id, track.id, termId]);

  function pickFile(event) {
    const file = event.target.files?.[0] || null;
    if (file && file.size > MAX_CV) {
      setError('The CV is too large (5 MB maximum).');
      event.target.value = '';
      setCv(null);
      return;
    }
    setError('');
    setCv(file);
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!cv) { setError('Upload your CV (PDF, DOC or DOCX).'); return; }
    const body = new FormData();
    body.append('term', termId);
    body.append('track', track.id || '');
    body.append('requestTrackHead', String(requestTrackHead));
    Object.entries(form).forEach(([key, value]) => body.append(key, value));
    body.append('cv', cv);
    setSending(true);
    try {
      const result = await request.upload(`/api/clubs/${club.id}/applications`, body);
      onDone(result.message);
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  const canRequestTrackHead = track.canRequestHead === true;
  const trackHeadReason = track.match === 'conflict'
    ? 'This track clashes with your schedule. You can still apply as a member, but cannot request the head role.'
    : track.match === 'unknown'
      ? 'Your schedule is unavailable. A schedule check is required to request the head role.'
      : canRequestTrackHead
        ? 'Track-head requests require no schedule clashes. Only one head request is allowed per term.'
        : 'You already have a pending or approved head request for this term.';

  return (
    <section className="clubs-page clubs-application-page">
      <button type="button" className="clubs-btn secondary clubs-application-back" onClick={onBack}>← Back to clubs</button>
      <header className="clubs-heading">
        <div>
          <span className="clubs-application-kicker">CLUB APPLICATION</span>
          <h1 id="club-application-heading">Apply to {club.name}</h1>
          <div className="clubs-application-header-details">
            <span className="clubs-application-track-chip">
              <small>TRACK</small>
              <strong>{track.name}</strong>
              {track.committee && <span>{track.committee}</span>}
            </span>
            <p>Submit your application for review by the club president.</p>
          </div>
          <p className="club-president-contact">
            <span>President email</span>
            {club.president?.email
              ? <a href={`mailto:${club.president.email}`}>{club.president.email}</a>
              : <span>Not provided</span>}
          </p>
        </div>
      </header>

      {preview?.scheduleAvailable && preview.hasClash && (
        <p className="clubs-warning" role="alert">
          This track clashes with your schedule, but you can still apply.
        </p>
      )}
      <div className="clubs-application-schedule-heading">
        <h2 className="clubs-subtitle">Your week with this track added</h2>
        <button
          type="button"
          className="clubs-btn secondary clubs-application-schedule-toggle"
          aria-expanded={showSchedule}
          aria-controls={scheduleId}
          onClick={() => setShowSchedule((visible) => !visible)}
        >
          {showSchedule ? 'Hide your schedule' : 'Show your schedule'}
        </button>
      </div>
      <div id={scheduleId} hidden={!showSchedule}>
        <SchedulePreview data={preview} />
      </div>

      <h2 className="clubs-subtitle">Application form</h2>
      <form className="clubs-form" onSubmit={submit}>
        <div className="clubs-row">
          <label>Full name
            <input value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required maxLength={100} />
          </label>
          <label>Major
            <input value={form.major} onChange={(e) => set('major', e.target.value)} required maxLength={100} />
          </label>
        </div>
        <label className="narrow">GPA (0 to 4)
          <input type="number" step="0.01" min="0" max="4" value={form.gpa} onChange={(e) => set('gpa', e.target.value)} required />
        </label>
        <label>Why do you want to join this club?
          <textarea rows="5" value={form.motivation} onChange={(e) => set('motivation', e.target.value)} required minLength={20} maxLength={2000} />
        </label>
        <label>Previous extracurricular activities (optional)
          <textarea rows="4" value={form.previousActivities} onChange={(e) => set('previousActivities', e.target.value)} maxLength={2000} placeholder="Clubs, volunteering, competitions, roles…" />
        </label>
        <div className={`clubs-track-head-option${canRequestTrackHead ? '' : ' is-disabled'}`}>
          <label className="clubs-track-head-choice">
            <input
              type="checkbox"
              checked={requestTrackHead}
              onChange={(event) => setRequestTrackHead(event.target.checked)}
              disabled={!canRequestTrackHead || sending}
            />
            <span>Request to be the head of this track</span>
          </label>
          <p>{trackHeadReason}</p>
        </div>
        <label>CV (PDF, DOC or DOCX, up to 5 MB)
          <input type="file" accept=".pdf,.doc,.docx" onChange={pickFile} required />
        </label>
        {cv && <p className="clubs-hint">Selected: {cv.name}</p>}

        {error && <p className="clubs-error" role="alert">{error}</p>}
        <div className="clubs-actions left">
          <button type="submit" className="clubs-btn" disabled={sending}>{sending ? 'Sending…' : 'Submit application'}</button>
          <button type="button" className="clubs-btn secondary" onClick={onBack} disabled={sending}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

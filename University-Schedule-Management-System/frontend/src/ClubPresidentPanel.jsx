import { useCallback, useEffect, useState } from 'react';
import ClubScheduleEditor, { initialScheduleState, schedulePayload, cleanEvents } from './ClubScheduleEditor.jsx';
import { STATUS_TEXT } from './clubsApi.js';
import './clubs.css';

const APPLICATION_TEXT = { pending: 'Waiting for your decision', approved: 'Approved', rejected: 'Rejected' };

function Applications({ club, termId, request, onError, onViewApplication }) {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('pending');

  const load = useCallback(() => {
    request(`/api/clubs/${club.id}/applications?term=${encodeURIComponent(termId)}`)
      .then((d) => setItems(d.applications || []))
      .catch((e) => onError(e.message));
  }, [request, club.id, termId, onError]);

  useEffect(() => { if (open) load(); }, [open, load, club.memberCount, club.pendingApplications]);

  const shown = items.filter((a) => filter === 'all' || a.status === filter);
  return (
    <div className="clubs-applications">
      <button type="button" className="clubs-btn secondary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Hide applications' : `Applications${club.pendingApplications ? ` (${club.pendingApplications} waiting)` : ''}`}
      </button>
      {open && (
        <>
          <div className="clubs-tabs" role="tablist" aria-label="Application filter">
            {['pending', 'approved', 'rejected', 'all'].map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f}
                className={`clubs-tab${filter === f ? ' active' : ''}`} onClick={() => setFilter(f)}>
                {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          {!shown.length && <p className="clubs-empty">No applications here.</p>}
          <ul className="clubs-requests big">
            {shown.map((a) => (
              <li key={a.id}>
                <div className="app-head">
                  <div>
                    <strong>{a.fullName}</strong>
                    <span className="club-tag">{a.trackName || 'General'}</span>
                  </div>
                  <div className="clubs-admin-application-actions">
                    <span className={`club-status ${a.status === 'approved' ? 'on' : a.status === 'rejected' ? 'off' : 'wait'}`}>{APPLICATION_TEXT[a.status]}</span>
                    <button type="button" className="secondary-button clubs-admin-view-application" onClick={() => onViewApplication(a, club)}>
                      View application
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ManagedClub({ club, termId, request, onChanged, onMessage, onError, onViewApplication }) {
  const { status, reviewNote } = club.schedule;
  const editable = status === 'none' || status === 'draft';
  const [state, setState] = useState(() => initialScheduleState(club));
  const [busy, setBusy] = useState(false);

  useEffect(() => { setState(initialScheduleState(club)); }, [club]);

  async function run(path, options, success) {
    setBusy(true);
    onError('');
    try {
      const data = await request(path, options);
      onMessage(success || data.message);
      onChanged();
      return true;
    } catch (e) { onError(e.message); return false; } finally { setBusy(false); }
  }

  const save = () => run(`/api/clubs/${club.id}/schedule`, { method: 'PUT', body: JSON.stringify(schedulePayload(state, termId)) }, 'Draft saved.');
  const saveEvents = () => run(`/api/clubs/${club.id}/events`, { method: 'PUT', body: JSON.stringify({ term: termId, events: cleanEvents(state.events) }) }, 'Events saved.');
  async function submit() {
    // Saves what is on screen first, so the administrator sees exactly that.
    if (await save()) await run(`/api/clubs/${club.id}/schedule/submit`, { method: 'POST', body: JSON.stringify({ term: termId }) });
  }

  return (
    <li className="club-card wide">
      <div className="club-card-head">
        <div>
          <h2>{club.name}</h2>
          <span className="club-tag">{club.category || 'Club'}</span>
        </div>
        <span className={`club-status ${status === 'published' ? 'on' : status === 'submitted' ? 'wait' : ''}`}>{STATUS_TEXT[status]}</span>
      </div>
      {status === 'draft' && reviewNote && <p className="clubs-warning">The administrator sent it back: {reviewNote}</p>}
      {status === 'submitted' && <p className="clubs-hint">Submitted. The administrator will review and publish it. You can still add events.</p>}
      {status === 'published' && <p className="clubs-hint">Published. Students can apply now. Ask the administrator if the sessions must change. You can still add events.</p>}

      <ClubScheduleEditor club={club} state={state} onChange={setState} sessionsDisabled={!editable || busy} eventsDisabled={busy} />

      <p className="club-meta">{club.memberCount} member{club.memberCount === 1 ? '' : 's'} this term</p>
      <div className="clubs-actions left wrap">
        {editable ? (
          <>
            <button type="button" className="clubs-btn secondary" onClick={save} disabled={busy}>Save draft</button>
            <button type="button" className="clubs-btn" onClick={submit} disabled={busy}>Submit to administrator</button>
          </>
        ) : (
          <button type="button" className="clubs-btn secondary" onClick={saveEvents} disabled={busy}>Save events</button>
        )}
        {status === 'submitted' && (
          <button type="button" className="clubs-btn secondary" disabled={busy}
            onClick={() => run(`/api/clubs/${club.id}/schedule/withdraw`, { method: 'POST', body: JSON.stringify({ term: termId }) })}>
            Withdraw to edit sessions
          </button>
        )}
        <button type="button" className="clubs-btn secondary"
          onClick={() => request.download(`/api/clubs/${club.id}/events/pdf?term=${encodeURIComponent(termId)}`, 'events.pdf').catch((e) => onError(e.message))}>
          Download events PDF
        </button>
      </div>

      <Applications club={club} termId={termId} request={request} onError={onError} onViewApplication={onViewApplication} />
    </li>
  );
}

// The "I am a club president" tab: the clubs the student runs.
export default function ClubPresidentPanel({ request, termId, clubs, onReload, onMessage, onError, onViewApplication }) {
  return (
    <div className="clubs-president">
      <ul className="clubs-list single">
        {clubs.map((club) => (
          <ManagedClub key={club.id} club={club} termId={termId} request={request}
            onChanged={onReload} onMessage={onMessage} onError={onError} onViewApplication={onViewApplication} />
        ))}
      </ul>
    </div>
  );
}

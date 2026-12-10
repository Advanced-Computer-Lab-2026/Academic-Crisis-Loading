import { useCallback, useEffect, useMemo, useState } from 'react';
import PageTitleBack from './PageTitleBack.jsx';
import { availableClubTerms, createClubsRequest, defaultClubTerm, isPastTerm, termLabel, formatDate, STATUS_TEXT } from './clubsApi.js';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import EditorDialog, { FormSection } from './EditorDialog.jsx';
import SearchBar from './SearchBar.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import AppConfirmDialog from './AppConfirmDialog.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import useExitValue from './useExitValue.js';
import './clubs.css';

// Dialog: choose the student who will be the president of a club.
function PresidentDialog({ club, request, saving, error, onChoose, onCancel }) {
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chosen, setChosen] = useState('');

  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(() => {
      request(`/api/clubs/students?q=${encodeURIComponent(query.trim())}`)
        .then((d) => setStudents(d.students || []))
        .catch(() => setStudents([]))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [request, query]);

  return (
    <div className="clubs-overlay" role="presentation">
      <div className="clubs-dialog" role="dialog" aria-modal="true" aria-labelledby="president-title">
        <h2 id="president-title">President of {club.name}</h2>
        <p className="clubs-hint">Choose one of the available students (students who do not run another club). He will be able to add the sessions of each track and the club events.</p>
        <label htmlFor="president-student-search">Search by name, email or student ID
          <input id="president-student-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        </label>
        <div className="clubs-student-picker">
          <div className="clubs-student-list-heading">
            <strong>Available students</strong>
            <span>{loading ? 'Searching…' : `${students.length} available`}</span>
          </div>
          {loading
            ? <ListSkeleton inset rows={4} label="Searching available students…" />
            : !students.length
              ? <p className="clubs-student-feedback">No available students found.</p>
              : (
                <ul className="clubs-student-list" role="radiogroup" aria-label="Available students">
                  {students.map((s) => {
                    const studentId = String(s.id);
                    const name = s.name || 'Student';
                    const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
                    const selected = chosen === studentId;
                    return (
                      <li key={studentId} className={`clubs-student-item${selected ? ' selected' : ''}`}>
                        <label className="clubs-student-choice">
                          <input type="radio" name="president" checked={selected} onChange={() => setChosen(studentId)} />
                          <span className="clubs-student-avatar" aria-hidden="true">{initials}</span>
                          <span className="clubs-student-details">
                            <strong>{name}</strong>
                            <span>{s.email || 'Email not provided'}</span>
                            {s.studentId && <small>Student ID · {s.studentId}</small>}
                          </span>
                          {selected && <span className="clubs-student-selected">Selected</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
        </div>
        {error && <p className="clubs-error" role="alert">{error}</p>}
        <div className="clubs-actions">
          <button type="button" className="clubs-btn secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="clubs-btn" disabled={!chosen || saving} onClick={() => onChoose(chosen)}>
            {saving ? 'Saving…' : 'Make president'}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrackSessions({ club }) {
  const { trackSessions } = club.schedule;
  if (!trackSessions.length) return <p className="clubs-hint">No sessions entered for this term yet.</p>;
  return (
    <div className="club-track-sessions">
      {trackSessions.map((ts) => {
        const track = club.tracks.find((t) => t.id === ts.trackId);
        return (
          <div key={ts.trackId || 'none'}>
            <strong>{track ? track.name : 'Club sessions'}</strong>
            <ul className="club-sessions">
              {ts.sessions.map((s) => (
                <li key={s.id}><span><strong>{s.day}</strong> {s.startTime}–{s.endTime}{s.location ? ` · ${s.location}` : ''}</span></li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export default function ClubsAdminPage({ base, token, onBack }) {
  const request = useMemo(() => createClubsRequest(base, token), [base, token]);
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [clubs, setClubs] = useState([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [showPublishOptions, setShowPublishOptions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(null);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [forceConfirmation, setForceConfirmation] = useState(null);
  const [unpublishConfirmation, setUnpublishConfirmation] = useState(null);
  const [publishConfirmation, setPublishConfirmation] = useState(null);
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [presidentRemovalConfirmation, setPresidentRemovalConfirmation] = useState(null);
  const [creatingClub, setCreatingClub] = useState(false);
  const [newClub, setNewClub] = useState({
    name: '', category: 'General', establishedYear: '', about: '', vision: '', mission: '', contactEmail: '', maxMembers: '', tracks: []
  });
  const [createError, setCreateError] = useState('');
  const [createSaving, setCreateSaving] = useState(false);
  const [selectedClubId, setSelectedClubId] = useState(null);
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const term = terms.find((t) => t.id === termId);
  const pastTerm = term ? isPastTerm(term) : false;
  const defaultTermId = terms[0]?.id || '';
  const activeFilters = Number(Boolean(termId && termId !== defaultTermId)) + Number(filter !== 'all');

  useEffect(() => {
    request('/api/terms').then((data) => {
      const list = availableClubTerms(data.terms || []).filter((t) => !isPastTerm(t));
      const defaultTerm = defaultClubTerm(list);
      setTerms(list);
      setTermId((current) => list.some((t) => t.id === current) ? current : defaultTerm?.id || '');
    }).catch((e) => setError(e.message));
  }, [request]);

  useEffect(() => {
    if (!termId) { setLoading(false); return; }
    setLoading(true);
    const params = new URLSearchParams({ term: termId });
    if (query.trim()) params.set('q', query.trim());
    request(`/api/clubs?${params}`)
      .then((data) => setClubs(data.clubs || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [request, termId, query, reload]);

  const report = (message) => { setError(''); setNotice(''); if (message) setToast({ id: Date.now(), message }); };
  const fail = (e) => { setNotice(''); setError(e.message); };

  async function choosePresident(studentId) {
    setSaving(true);
    setDialogError('');
    try {
      const data = await request(`/api/clubs/${picking.id}/president`, { method: 'PUT', body: JSON.stringify({ studentId }) });
      setPicking(null);
      report(data.message);
      refresh();
    } catch (e) { setDialogError(e.message); } finally { setSaving(false); }
  }

  async function createClub(event) {
    event.preventDefault();
    setCreateSaving(true);
    setCreateError('');
    const body = {
      ...newClub,
      establishedYear: newClub.establishedYear ? Number(newClub.establishedYear) : undefined,
      maxMembers: newClub.maxMembers ? Number(newClub.maxMembers) : undefined
    };
    try {
      const data = await request('/api/clubs', { method: 'POST', body: JSON.stringify(body) });
      setCreatingClub(false);
      setNewClub({ name: '', category: 'General', establishedYear: '', about: '', vision: '', mission: '', contactEmail: '', maxMembers: '', tracks: [] });
      setQuery('');
      setFilter('all');
      setSelectedClubId(null);
      report(data.message);
      refresh();
    } catch (e) {
      setCreateError(e.message);
    } finally {
      setCreateSaving(false);
    }
  }

  function removePresident(club) {
    setPresidentRemovalConfirmation(club);
  }

  async function confirmRemovePresident() {
    const club = presidentRemovalConfirmation;
    setPresidentRemovalConfirmation(null);
    if (!club) return;
    try { await request(`/api/clubs/${club.id}/president`, { method: 'DELETE' }); report('President removed.'); refresh(); } catch (e) { fail(e); }
  }

  function deleteUnpublishedClub(club) {
    if (!club.canDelete) return;
    setDeleteConfirmation(club);
  }

  async function confirmDeleteUnpublishedClub() {
    const club = deleteConfirmation;
    setDeleteConfirmation(null);
    if (!club) return;
    try {
      const data = await request(`/api/clubs/${club.id}`, { method: 'DELETE' });
      setSelectedClubId(null);
      report(data.message);
      refresh();
    } catch (e) { fail(e); }
  }

  async function schedulePatch(club, action, body = {}, force = false) {
    try {
      const data = await request(`/api/clubs/${club.id}/${action}${force ? '?force=true' : ''}`, {
        method: 'PATCH', body: JSON.stringify({ term: termId, ...body })
      });
      report(data.message);
      refresh();
    } catch (e) {
      if (e.data?.needsForce) {
        setForceConfirmation({
          message: `${e.message} Continue?`,
          onConfirm: () => schedulePatch(club, action, body, true)
        });
      } else fail(e);
    }
  }

  function sendBack(club) {
    const note = window.prompt(`What should the president of ${club.name} change?`);
    if (note === null) return;
    if (!note.trim()) { setError('Write a note so the president knows what to change.'); return; }
    schedulePatch(club, 'return', { note: note.trim() });
  }

  async function publishAll(publish, force = false) {
    try {
      const data = await request(`/api/clubs/term/${termId}/${publish ? 'publish' : 'unpublish'}${force ? '?force=true' : ''}`, { method: 'PATCH' });
      report(data.message);
      refresh();
    } catch (e) {
      if (e.data?.needsForce) {
        setForceConfirmation({
          message: `${e.message} Continue?`,
          onConfirm: () => publishAll(publish, true)
        });
      } else fail(e);
    }
  }

  async function confirmPublish() {
    const confirmation = publishConfirmation;
    setPublishConfirmation(null);
    if (!confirmation) return;
    if (confirmation.club) await schedulePatch(confirmation.club, 'publish');
    else await publishAll(true);
  }

  async function confirmUnpublish() {
    const confirmation = unpublishConfirmation;
    setUnpublishConfirmation(null);
    if (!confirmation) return;
    if (confirmation.club) await schedulePatch(confirmation.club, 'unpublish');
    else await publishAll(false);
  }

  const counts = useMemo(() => clubs.reduce((acc, c) => ({ ...acc, [c.schedule.status]: (acc[c.schedule.status] || 0) + 1 }), {}), [clubs]);
  const shown = useMemo(() => clubs.filter((c) => filter === 'all' || c.schedule.status === filter), [clubs, filter]);
  const selectedClub = shown.find((club) => club.id === selectedClubId) || null;
  const [detailClub, detailClosing] = useExitValue(selectedClub);
  const submittedCount = counts.submitted || 0;
  const publishedCount = counts.published || 0;

  useEffect(() => {
    if (selectedClubId && !shown.some((club) => club.id === selectedClubId)) setSelectedClubId(null);
  }, [selectedClubId, shown]);

  return (
    <section className="feature-view clubs-page clubs-admin-page">
      <header className="feature-view-head clubs-heading">
        <div>
          {onBack ? <PageTitleBack onBack={onBack} noHelp><h1>Clubs &amp; activities</h1></PageTitleBack> : <h1>Clubs &amp; activities</h1>}
          <p>Manage clubs and activities. Add clubs, choose a student as president, review their sessions and events, then publish the clubs students can apply to.</p>
        </div>
        <div className="clubs-admin-head-actions">
          <div className="clubs-bulk">
            <div className={`clubs-publish-menu${showPublishOptions ? ' open' : ''}`}>
              <button type="button" className="clubs-publish-trigger" aria-expanded={showPublishOptions}
                aria-controls="clubs-publish-options" disabled={!termId} onClick={() => setShowPublishOptions((open) => !open)}>
                <svg className="clubs-publish-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12a15 15 0 0 1 16 0" /><path d="M12 21V11m-4 4 4-4 4 4" />
                </svg>
                <span>Publish or unpublish clubs</span>
                <svg className="clubs-publish-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {showPublishOptions && (
                <div className="clubs-publish-options" id="clubs-publish-options" role="group" aria-label="Club publication options">
                  <button type="button" className="clubs-publish-option" disabled={pastTerm || !submittedCount} onClick={() => { setShowPublishOptions(false); setPublishConfirmation({ all: true }); }}>Publish all submitted ({submittedCount})</button>
                  <button type="button" className="clubs-publish-option" onClick={() => { setShowPublishOptions(false); setUnpublishConfirmation({ all: true }); }} disabled={!publishedCount}>Unpublish all ({publishedCount})</button>
                </div>
              )}
            </div>
          </div>
          <button type="button" className="clubs-add-club" onClick={() => { setCreateError(''); setCreatingClub(true); }}>
            <span className="clubs-add-club-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
            Add new club
          </button>
        </div>
      </header>

      {error && <p className="clubs-error" role="alert">{error}</p>}
      {pastTerm && <p className="clubs-warning" role="status">This term has ended. You can unpublish existing clubs, but you cannot publish them.</p>}

      <div className="clubs-toolbar">
        <SearchBar
          className="clubs-admin-search"
          value={query}
          onChange={setQuery}
          onSubmit={refresh}
          ariaLabel="Search clubs"
          placeholder="Search clubs by name or category"
          activeCount={activeFilters}
          onClearFilters={() => { setTermId(defaultTermId); setFilter('all'); }}
        >
          <label className="form-field"><span>Term</span>
            <select data-native-select value={termId} onChange={(e) => { setSelectedClubId(null); setTermId(e.target.value); }} disabled={!terms.length}>
              {terms.map((t) => <option key={t.id} value={t.id}>{termLabel(t)}</option>)}
              {!terms.length && <option value="">No current or upcoming terms</option>}
            </select>
          </label>
          <label className="form-field"><span>Status</span>
            <select data-native-select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="none">{STATUS_TEXT.none} ({counts.none || 0})</option>
              <option value="draft">{STATUS_TEXT.draft} ({counts.draft || 0})</option>
              <option value="submitted">{STATUS_TEXT.submitted} ({counts.submitted || 0})</option>
              <option value="published">{STATUS_TEXT.published} ({counts.published || 0})</option>
            </select>
          </label>
        </SearchBar>
      </div>

      {!terms.length && !loading && <p className="clubs-empty">No current or upcoming academic terms are available for clubs.</p>}
      <div className={`clubs-admin-layout${selectedClub ? ' has-detail' : ''}`}>
        <section className="clubs-admin-list" aria-label="Clubs">
          <div className="clubs-admin-list-head">
            <h2>{loading ? 'Loading clubs…' : `${shown.length} ${shown.length === 1 ? 'club' : 'clubs'}`}</h2>
          </div>
          <div className="clubs-admin-rows">
            {loading
              ? <ListSkeleton inset rows={6} label="Loading clubs…" />
              : shown.length
                ? shown.map((club) => (
                    <button
                      type="button"
                      key={club.id}
                      className={`clubs-admin-row${selectedClubId === club.id ? ' is-selected' : ''}`}
                      aria-pressed={selectedClubId === club.id}
                      onClick={() => setSelectedClubId((current) => current === club.id ? null : club.id)}
                    >
                      <span className="clubs-admin-row-avatar" aria-hidden="true">{club.name.trim().charAt(0).toUpperCase()}</span>
                      <span className="clubs-admin-row-main">
                        <strong>{club.name}</strong>
                        {club.category && <span className="club-tag" title={club.category}>{club.category}</span>}
                      </span>
                      <span className={`club-status ${club.schedule.status === 'published' ? 'on' : club.schedule.status === 'submitted' ? 'wait' : ''}`}>
                        <i aria-hidden="true" />{STATUS_TEXT[club.schedule.status]}
                      </span>
                      <span className="clubs-admin-row-meta">
                        <span>{club.president?.name ? `President: ${club.president.name}` : 'No president yet'}</span>
                        <span>{club.tracks.length} {club.tracks.length === 1 ? 'track' : 'tracks'}</span>
                        <span>{club.memberCount} {club.memberCount === 1 ? 'member' : 'members'}</span>
                      </span>
                    </button>
                  ))
                : <p className="clubs-empty">No clubs found for this filter.</p>}
          </div>
        </section>

        <aside className={`clubs-admin-detail${selectedClub ? ' is-open' : ''}${detailClosing ? ' is-closing' : ''}`} aria-label="Club details" aria-hidden={!selectedClub}>
          {detailClub && (() => { const selectedClub = detailClub; return (
            <>
              <header className="clubs-admin-profile-head">
                <span className="clubs-admin-profile-avatar" aria-hidden="true">{selectedClub.name.trim().charAt(0).toUpperCase()}</span>
                <div className="clubs-admin-profile-title">
                  <span className="clubs-admin-kicker">CLUB DETAILS</span>
                  <h2>{selectedClub.name}</h2>
                  <p>{selectedClub.category || 'Club & activities'}</p>
                </div>
                <div className="clubs-admin-profile-actions">
                  <span className={`club-status ${selectedClub.schedule.status === 'published' ? 'on' : selectedClub.schedule.status === 'submitted' ? 'wait' : ''}`}>
                    {STATUS_TEXT[selectedClub.schedule.status]}{term ? ` · ${termLabel(term)}` : ''}
                  </span>
                  <button type="button" className="clubs-admin-detail-close" aria-label="Close club details" onClick={() => setSelectedClubId(null)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
              </header>

              <dl className="clubs-admin-profile-stats">
                <div className="is-violet"><dt>Category</dt><dd>{selectedClub.category || 'General'}</dd></div>
                <div className="is-blue"><dt>Tracks</dt><dd>{selectedClub.tracks.length}</dd></div>
                <div className="is-teal"><dt>Members</dt><dd>{selectedClub.memberCount}{selectedClub.maxMembers ? ` / ${selectedClub.maxMembers}` : ''}</dd></div>
                <div className="is-amber"><dt>Established</dt><dd>{selectedClub.establishedYear || '—'}</dd></div>
              </dl>

              {!selectedClub.president && selectedClub.schedule.status !== 'published' && <p className="clubs-hint">Choose a president before publishing this club. The president will prepare its sessions.</p>}
              {selectedClub.schedule.status === 'draft' && selectedClub.schedule.reviewNote && <p className="clubs-warning">Sent back: {selectedClub.schedule.reviewNote}</p>}

              <section className="clubs-admin-profile-section is-violet" aria-labelledby="clubs-admin-mission-title">
                <h3 id="clubs-admin-mission-title">Club mission</h3>
                <p className="clubs-admin-profile-copy">{selectedClub.mission || 'No mission has been added for this club.'}</p>
              </section>

              <section className="clubs-admin-profile-section is-blue" aria-label="Club information">
                <h3>Club information</h3>
                <dl className="clubs-admin-profile-fields">
                  <div><dt>President</dt><dd>{selectedClub.president?.name || 'Not chosen'}</dd></div>
                  {selectedClub.president && <div><dt>President email</dt><dd>{selectedClub.president.email
                    ? <a href={`mailto:${selectedClub.president.email}`}>{selectedClub.president.email}</a>
                    : 'Not provided'}</dd></div>}
                  <div><dt>Contact email</dt><dd>{selectedClub.contactEmail ? <a href={`mailto:${selectedClub.contactEmail}`}>{selectedClub.contactEmail}</a> : 'Not provided'}</dd></div>
                  {selectedClub.maxMembers && <div><dt>Member limit</dt><dd>{selectedClub.maxMembers}</dd></div>}
                </dl>
              </section>

              <section className="clubs-admin-profile-section is-teal" aria-label="About and vision">
                <h3>About &amp; vision</h3>
                <div className="clubs-admin-profile-columns">
                  <div><h4>About</h4><p>{selectedClub.about || 'No club overview has been added.'}</p></div>
                  <div><h4>Vision</h4><p>{selectedClub.vision || 'No vision has been added.'}</p></div>
                </div>
              </section>

              <details className="clubs-admin-profile-section is-amber clubs-admin-disclosure">
                <summary>
                  <h3>Tracks</h3>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                {selectedClub.tracks.length
                  ? <ul className="clubs-admin-track-list">
                      {selectedClub.tracks.map((track) => (
                        <li key={track.id}>
                          <div><strong>{track.name}</strong>{track.committee && <span>{track.committee}</span>}</div>
                          <p>{track.description || 'No additional track details provided.'}</p>
                        </li>
                      ))}
                    </ul>
                  : <p className="clubs-hint">No tracks are listed for this club.</p>}
              </details>

              {selectedClub.achievements.length > 0 && (
                <details className="clubs-admin-profile-section is-violet clubs-admin-disclosure">
                  <summary>
                    <h3>Achievements</h3>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </summary>
                  <ul className="clubs-admin-achievements">
                    {selectedClub.achievements.map((achievement, index) => <li key={`${achievement}-${index}`}>{achievement}</li>)}
                  </ul>
                </details>
              )}

              <details className="clubs-admin-profile-section is-blue clubs-admin-disclosure" aria-label="Sessions and events">
                <summary>
                  <h3>Sessions &amp; events</h3>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <p className="clubs-admin-application-deadline">
                  Application deadline: <strong>{selectedClub.schedule.applicationDeadline ? formatDate(selectedClub.schedule.applicationDeadline) : 'None set; applications remain open through the term.'}</strong>
                </p>
                <h3>Sessions</h3>
                <TrackSessions club={selectedClub} />
                <h3>Important events</h3>
                {selectedClub.schedule.events.length
                  ? <ul className="club-sessions" aria-label="Important events">
                      {selectedClub.schedule.events.map((event) => (
                        <li key={event.id}>
                          <span><strong>{event.name}</strong> · {formatDate(event.date)}{event.startTime && event.endTime ? ` · ${event.startTime}–${event.endTime}` : ''}</span>
                        </li>
                      ))}
                    </ul>
                  : <p className="clubs-hint">No important events for this term.</p>}
              </details>

              <div className="clubs-admin-detail-actions">
                <button type="button" className={`clubs-btn${selectedClub.president ? ' secondary' : ''}`} onClick={() => { setDialogError(''); setPicking(selectedClub); }}>
                  {selectedClub.president ? 'Change president' : 'Choose president'}
                </button>
                {selectedClub.schedule.status === 'submitted' && <button type="button" className="clubs-btn secondary" onClick={() => sendBack(selectedClub)}>Send back</button>}
                {selectedClub.president && <button type="button" className="clubs-btn secondary clubs-admin-remove-president" onClick={() => removePresident(selectedClub)}>Remove president</button>}
                {selectedClub.schedule.status === 'published'
                  ? <button type="button" className="clubs-btn clubs-admin-publish-action" onClick={() => setUnpublishConfirmation({ club: selectedClub })}>Unpublish</button>
                  : <button type="button" className="clubs-btn clubs-admin-publish-action" onClick={() => setPublishConfirmation({ club: selectedClub })} disabled={!selectedClub.president || selectedClub.schedule.status === 'none' || pastTerm}>Publish</button>}
                {selectedClub.canDelete && <button type="button" className="clubs-btn secondary clubs-admin-delete-club" onClick={() => deleteUnpublishedClub(selectedClub)}>Delete club</button>}
              </div>
            </>
          ); })()}
        </aside>
      </div>

      {picking && (
        <PresidentDialog club={picking} request={request} saving={saving} error={dialogError}
          onChoose={choosePresident} onCancel={() => setPicking(null)} />
      )}
      {creatingClub && (
        <EditorDialog kicker="Clubs & Activities" icon="plus" title="Add a new club" closeLabel="Close add club window" busy={createSaving} onClose={() => setCreatingClub(false)}>
          <form className="clubs-create-form" onSubmit={createClub}>
            <fieldset disabled={createSaving}>
              <legend className="header-sr-only">New club details</legend>
              <FormSection title="Club details" icon="book">
                <div className="ed-grid">
                  <label className="clubs-create-field is-wide"><span>Club name</span>
                    <input value={newClub.name} onChange={(e) => setNewClub((current) => ({ ...current, name: e.target.value }))} required maxLength={100} />
                  </label>
                  <label className="clubs-create-field"><span>Category</span>
                    <input value={newClub.category} onChange={(e) => setNewClub((current) => ({ ...current, category: e.target.value }))} maxLength={80} />
                  </label>
                </div>
              </FormSection>
              <FormSection title="Club information" icon="layers">
                <div className="ed-grid">
                  <label className="clubs-create-field"><span>Established year</span>
                    <input type="number" min="1800" max={new Date().getFullYear()} value={newClub.establishedYear} onChange={(e) => setNewClub((current) => ({ ...current, establishedYear: e.target.value }))} />
                  </label>
                  <label className="clubs-create-field"><span>Maximum members <small>Optional</small></span>
                    <input type="number" min="1" step="1" value={newClub.maxMembers} onChange={(e) => setNewClub((current) => ({ ...current, maxMembers: e.target.value }))} />
                  </label>
                  <label className="clubs-create-field is-wide"><span>Contact email</span>
                    <input type="email" value={newClub.contactEmail} onChange={(e) => setNewClub((current) => ({ ...current, contactEmail: e.target.value }))} />
                  </label>
                </div>
              </FormSection>
              <FormSection title="Club profile" icon="book">
                <div className="ed-grid">
                  <label className="clubs-create-field is-wide"><span>About</span>
                    <textarea rows="3" maxLength={2000} value={newClub.about} onChange={(e) => setNewClub((current) => ({ ...current, about: e.target.value }))} />
                  </label>
                  <label className="clubs-create-field is-wide"><span>Vision</span>
                    <textarea rows="3" maxLength={2000} value={newClub.vision} onChange={(e) => setNewClub((current) => ({ ...current, vision: e.target.value }))} />
                  </label>
                  <label className="clubs-create-field is-wide"><span>Mission</span>
                    <textarea rows="3" maxLength={2000} value={newClub.mission} onChange={(e) => setNewClub((current) => ({ ...current, mission: e.target.value }))} />
                  </label>
                </div>
              </FormSection>
              <FormSection title="Tracks" icon="layers" note="Optional · add up to 50 tracks students can apply to">
                <div className="clubs-create-tracks">
                  {newClub.tracks.map((track, index) => (
                    <div className="clubs-create-track" key={index}>
                      <div className="ed-grid">
                        <label className="clubs-create-field"><span>Track name</span>
                          <input value={track.name} onChange={(e) => setNewClub((current) => ({
                            ...current,
                            tracks: current.tracks.map((item, trackIndex) => trackIndex === index ? { ...item, name: e.target.value } : item)
                          }))} required maxLength={100} />
                        </label>
                        <label className="clubs-create-field"><span>Committee <small>Optional</small></span>
                          <input value={track.committee} onChange={(e) => setNewClub((current) => ({
                            ...current,
                            tracks: current.tracks.map((item, trackIndex) => trackIndex === index ? { ...item, committee: e.target.value } : item)
                          }))} maxLength={100} />
                        </label>
                        <label className="clubs-create-field is-wide"><span>Description <small>Optional</small></span>
                          <textarea rows="2" value={track.description} onChange={(e) => setNewClub((current) => ({
                            ...current,
                            tracks: current.tracks.map((item, trackIndex) => trackIndex === index ? { ...item, description: e.target.value } : item)
                          }))} maxLength={2000} />
                        </label>
                      </div>
                      <button type="button" className="clubs-create-remove-track" aria-label={`Remove track ${index + 1}`}
                        onClick={() => setNewClub((current) => ({ ...current, tracks: current.tracks.filter((_, trackIndex) => trackIndex !== index) }))}>
                        Remove track
                      </button>
                    </div>
                  ))}
                  <button type="button" className="clubs-create-add-track" disabled={newClub.tracks.length >= 50}
                    onClick={() => setNewClub((current) => ({ ...current, tracks: [...current.tracks, { name: '', committee: '', description: '' }] }))}>
                    Add track
                  </button>
                </div>
              </FormSection>
            </fieldset>
            {createError && <p className="clubs-error clubs-create-error" role="alert">{createError}</p>}
            <div className="clubs-create-form-actions">
              <button type="button" className="secondary-button" onClick={() => setCreatingClub(false)} disabled={createSaving}>Cancel</button>
              <button type="submit" className="primary-button" disabled={createSaving}>{createSaving ? 'Adding…' : 'Add'}</button>
            </div>
          </form>
        </EditorDialog>
      )}
      {forceConfirmation && (
        <AppConfirmDialog
          title="Are you sure you want to continue?"
          lead={forceConfirmation.message.replace(/\s*Continue\?$/, '')}
          confirmLabel="Yes, continue"
          onClose={() => setForceConfirmation(null)}
          onConfirm={() => {
            const confirm = forceConfirmation.onConfirm;
            setForceConfirmation(null);
            return confirm();
          }}
        />
      )}
      {publishConfirmation && (
        <AppConfirmDialog
          title={publishConfirmation.club
            ? `Are you sure you want to publish ${publishConfirmation.club.name}?`
            : `Are you sure you want to publish all ${submittedCount} submitted ${submittedCount === 1 ? 'club' : 'clubs'}?`}
          points={[
            { text: term ? `For ${termLabel(term)}` : 'For the selected term' },
            { text: publishConfirmation.club ? 'Students can see the club and apply to its tracks.' : 'Students can see these clubs and apply to their tracks.', tone: 'good' },
            { text: 'You can unpublish later.' }
          ]}
          confirmLabel="Yes, publish"
          onClose={() => setPublishConfirmation(null)}
          onConfirm={confirmPublish}
        />
      )}
      {unpublishConfirmation && (
        <AppConfirmDialog
          title={unpublishConfirmation.club
            ? `Are you sure you want to unpublish ${unpublishConfirmation.club.name}?`
            : `Are you sure you want to unpublish all ${publishedCount} published ${publishedCount === 1 ? 'club' : 'clubs'}?`}
          points={[
            { text: term ? `For ${termLabel(term)}` : 'For the selected term' },
            { text: unpublishConfirmation.club ? 'Students can no longer see it or apply to it.' : 'Students can no longer see them or apply to them.', tone: 'warn' },
            { text: 'You can publish again later.' }
          ]}
          confirmLabel="Yes, unpublish"
          danger
          onClose={() => setUnpublishConfirmation(null)}
          onConfirm={confirmUnpublish}
        />
      )}
      {deleteConfirmation && (
        <AccountStatusConfirmation
          message={`Delete "${deleteConfirmation.name}" permanently? This cannot be undone. Its unpublished schedules will also be deleted.`}
          dismissLabel="Close delete club confirmation"
          className="clubs-delete-confirmation"
          onCancel={() => setDeleteConfirmation(null)}
          onConfirm={confirmDeleteUnpublishedClub}
        />
      )}
      {presidentRemovalConfirmation && (
        <AccountStatusConfirmation
          message={`Remove ${presidentRemovalConfirmation.president.name} as president of ${presidentRemovalConfirmation.name}?`}
          dismissLabel="Close president removal confirmation"
          onCancel={() => setPresidentRemovalConfirmation(null)}
          onConfirm={confirmRemovePresident}
        />
      )}
      {toast && <LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss club message" onDismiss={clearToast} />}
    </section>
  );
}

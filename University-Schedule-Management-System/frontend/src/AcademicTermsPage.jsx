import { useCallback, useEffect, useRef, useState } from 'react';
import { TERM_DATE_LABELS } from './AcademicTermForm.jsx';
import CreateAcademicTermDialog from './CreateAcademicTermDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon, SeasonTile, Skeleton, State, TermTimeline, seasonTone } from './CourseHubParts.jsx';
import './academic-terms.css';

const termKey = term => String(term.id || term._id || `${term.academicYear}-${term.season}`);
const dateText = value => {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Not provided';
};

export default function AcademicTermsPage({ base, token }) {
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [success, setSuccess] = useState('');
  const mutationPending = useRef(false);
  const mounted = useRef(false);
  const api = String(base || '').replace(/\/$/, '');
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    async function load() {
      try {
        const response = await fetch(`${api}/api/terms`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load academic terms.');
        if (!Array.isArray(data.terms)) throw new Error('Could not load academic terms.');
        if (!controller.signal.aborted) setTerms(data.terms);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [api, token, reload]);

  async function save(target) {
    if (!target || mutationPending.current) return;
    mutationPending.current = true;
    setBusy(true);
    setSaveError('');
    setSuccess('');
    try {
      const response = await fetch(`${api}/api/terms${target.term ? `/${encodeURIComponent(termKey(target.term))}` : ''}`, {
        method: target.term ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(target.payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not save this academic term.');
      if (!mounted.current) return;
      if (data.term) setTerms(current => [...current.filter(term => termKey(term) !== termKey(data.term) && (!target.term || termKey(term) !== termKey(target.term))), data.term].sort((a, b) => new Date(b.termStart) - new Date(a.termStart)));
      if (!data.term || loadError) setReload(value => value + 1);
      if (target.term) setEditing(null);
      else setCreating(false);
      setSuccess(target.term ? 'Academic term updated successfully.' : 'Academic term created successfully.');
    } catch (error) {
      if (mounted.current) setSaveError(error.message);
    } finally {
      mutationPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const years = [...new Set(terms.map(term => term.academicYear))];

  return <section className="ct-page academic-terms-page" aria-label="Academic Terms">
    {success && <LoginSuccessToast key={success} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss academic term notification"/>}
    <div className="ct-toolbar">
      <p className="ct-count" role="status" aria-live="polite">{loading ? 'Loading academic terms…' : loadError ? 'Academic terms unavailable' : `${terms.length} academic term${terms.length === 1 ? '' : 's'}`}</p>
      <button type="button" className="primary-button ct-button" aria-label="Add an academic term" disabled={loading || busy || Boolean(editing)} onClick={() => { setSaveError(''); setCreating(true); }}><Icon name="plus" size={17}/>Add</button>
    </div>

    {loadError ? <State icon="alert" alert><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></State>
      : loading ? <Skeleton inset={false} rows={4} label="Loading academic terms…"/>
      : !terms.length ? <State icon="calendar"><p>No academic terms yet.</p></State>
      : years.map(year => <section className="ct-year" key={year} aria-label={`Academic year ${year}`}>
        <h2><span>{year}</span></h2>
        <div className="ct-term-grid">{terms.filter(term => term.academicYear === year).map(term => <article className={`ct-term-card ct-term-tone is-${seasonTone(term.season)}`} key={termKey(term)} aria-label={`${term.season} ${term.academicYear}`}>
          <header>
            <SeasonTile season={term.season}/>
            <div><h3>{term.season}</h3><span>{term.academicYear}</span></div>
          </header>
          <div className="ct-term-body"><TermTimeline term={term}/>
          <dl className="ct-term-dates">{TERM_DATE_LABELS.map(([field, label]) => <div key={field} className={`is-${field}`}><dt>{label}</dt><dd>{dateText(term[field])}</dd></div>)}</dl></div>
            <button type="button" className="ct-icon-button has-label" aria-label={`Edit ${term.season} ${term.academicYear}`} disabled={busy || Boolean(editing)} onClick={() => { setSaveError(''); setEditing(term); }}><Icon name="edit" size={16}/>Edit</button>
        </article>)}</div>
      </section>)}

    {creating && <CreateAcademicTermDialog busy={busy} onChange={() => setSaveError('')} onClose={() => { setCreating(false); setSaveError(''); }} onRequestSave={draft => { setSaveError(''); setConfirmation({ ...draft, term: null }); }}/>}
    {editing && <CreateAcademicTermDialog key={termKey(editing)} term={editing} busy={busy} onChange={() => setSaveError('')} onClose={() => { setEditing(null); setSaveError(''); }} onRequestSave={draft => { setSaveError(''); setConfirmation({ ...draft, term: editing }); }}/>}
    {confirmation && <AccountStatusConfirmation message={confirmation.term ? 'Are you sure you want to update this academic term?' : 'Are you sure you want to create this academic term?'} dismissLabel="Close academic term confirmation"
      onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>}
    {saveError && <ErrorDialog message={saveError} onClose={() => setSaveError('')}/>}
  </section>;
}

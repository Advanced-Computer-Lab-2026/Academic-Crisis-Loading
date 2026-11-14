import { useCallback, useEffect, useId, useRef, useState } from 'react';
import AcademicTermForm, { TERM_DATE_LABELS } from './AcademicTermForm.jsx';
import CreateAcademicTermDialog from './CreateAcademicTermDialog.jsx';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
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
  const [openTerms, setOpenTerms] = useState(() => new Set());
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [success, setSuccess] = useState('');
  const mutationPending = useRef(false);
  const mounted = useRef(false);
  const id = useId();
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

  function toggle(key) {
    setOpenTerms(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }

  function edit(term) {
    setSaveError('');
    setEditing(term);
    setOpenTerms(current => new Set(current).add(termKey(term)));
  }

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
      if (target.term) {
        setEditing(null);
        if (data.term) setOpenTerms(current => new Set(current).add(termKey(data.term)));
      } else setCreating(false);
      setSuccess(target.term ? 'Academic term updated successfully.' : 'Academic term created successfully.');
    } catch (error) {
      if (mounted.current) setSaveError(error.message);
    } finally {
      mutationPending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <section className="academic-terms-page" aria-labelledby={`${id}-title`}>
    <div className="feature-view-head academic-terms-heading">
      <h1 id={`${id}-title`}>Academic Terms</h1>
      <button type="button" className="primary-button academic-term-create-button" disabled={loading || busy || Boolean(editing)} onClick={() => { setSaveError(''); setCreating(true); }}><span aria-hidden="true">+</span> Create new academic term</button>
    </div>
    {success && <LoginSuccessToast key={success} message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss academic term notification"/>}
    <p className="academic-terms-count" role="status" aria-live="polite">{loading ? 'Loading academic terms…' : loadError ? 'Academic terms unavailable' : `${terms.length} academic term${terms.length === 1 ? '' : 's'}`}</p>
    {loadError ? <div className="academic-terms-state" role="alert"><p>{loadError}</p><button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>
      : loading ? <div className="academic-terms-state">Loading academic terms…</div>
      : !terms.length ? <div className="academic-terms-state">No academic terms yet.</div>
      : <div className="academic-terms-list">{terms.map((term, index) => {
        const key = termKey(term);
        const expanded = openTerms.has(key);
        const isEditing = editing && termKey(editing) === key;
        const detailsId = `${id}-term-${index}`;
        return <article className="academic-term-card" key={key} aria-label={`${term.season} ${term.academicYear}`}>
          <header className="academic-term-card-header">
            <div className="academic-term-identity"><span className="academic-term-season">{term.season}</span><h2>{term.academicYear}</h2></div>
            <div className="academic-term-card-actions">
              <button type="button" className="academic-term-edit" aria-label={`Edit ${term.season} ${term.academicYear}`} disabled={busy || Boolean(editing)} onClick={() => edit(term)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z M14 5l5 5"/></svg>{isEditing ? 'Editing' : 'Edit'}
              </button>
              <button type="button" className="academic-term-toggle" aria-label={`${expanded ? 'Hide' : 'Show'} dates for ${term.season} ${term.academicYear}`} aria-expanded={expanded} aria-controls={detailsId} disabled={busy} onClick={() => toggle(key)}>
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
              </button>
            </div>
          </header>
          <div id={detailsId} className="academic-term-card-details" hidden={!expanded}>
            {isEditing ? <AcademicTermForm key={key} term={editing} busy={busy} error={saveError} onChange={() => setSaveError('')}
              onCancel={() => { setEditing(null); setSaveError(''); }} onRequestSave={draft => { setSaveError(''); setConfirmation({ ...draft, term: editing }); }}/>
              : <dl className="academic-term-dates">{TERM_DATE_LABELS.map(([field, label]) => <div key={field}><dt>{label}</dt><dd>{dateText(term[field])}</dd></div>)}</dl>}
          </div>
        </article>;
      })}</div>}

    {creating && <CreateAcademicTermDialog busy={busy} error={saveError} onChange={() => setSaveError('')} onClose={() => { setCreating(false); setSaveError(''); }} onRequestSave={draft => { setSaveError(''); setConfirmation({ ...draft, term: null }); }}/>}
    {confirmation && <AccountStatusConfirmation message={confirmation.term ? 'Are you sure you want to update this academic term?' : 'Are you sure you want to create this academic term?'} dismissLabel="Close academic term confirmation"
      onCancel={() => setConfirmation(null)} onConfirm={() => { const target = confirmation; setConfirmation(null); save(target); }}/>}
  </section>;
}

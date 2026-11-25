import { useEffect, useId, useRef } from 'react';
import { Icon } from './CourseHubParts.jsx';
import TermSelect from './TermSelect.jsx';

const TOOLS = [
  { id: 'publication', label: 'Publish or unpublish a term', icon: 'publish' },
  { id: 'duplication', label: 'Duplicate a season', icon: 'layers' }
];
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Actions on every offering of a term. Closed until one of the two tools is opened.
export default function OfferingTermActions({ open, onOpen, loading, locked, loadError, references, publication, duplication, result }) {
  const id = useId();
  const unavailable = loading || Boolean(references.termError) || locked;
  const published = publication.offerings.filter(offering => offering.status === 'published').length;
  const drafts = publication.offerings.length - published;
  const share = publication.offerings.length ? published / publication.offerings.length * 100 : 0;
  const { source, sourceTerms, sourceOfferings, targetTerms } = duplication;

  return <section className={`ct-tools${open ? ' is-open' : ''}`} aria-label="Term-wide actions">
    <div className="ct-tools-bar">
      <span className="ct-tools-title"><span className="ct-tools-icon"><Icon name="calendar" size={21}/></span><b>Term-wide actions</b></span>
      <div className="ct-tools-buttons">{TOOLS.map(tool => <button type="button" key={tool.id} className={open === tool.id ? 'is-active' : ''} aria-expanded={open === tool.id} aria-controls={`${id}-${tool.id}`} disabled={locked} onClick={() => onOpen(open === tool.id ? '' : tool.id)}>
        <Icon name={tool.icon}/><span>{tool.label}</span><span className="ct-tools-chevron"><Icon name="chevron" size={16}/></span>
      </button>)}</div>
    </div>

    <div className="ct-tools-panel"><div className="ct-tools-clip">
      {references.termError && <div className="notice error-notice ct-tools-notice" role="alert">{references.termError} Reload the page to try again.</div>}
      {!references.termError && !references.terms.length && !loading && <p className="ct-tools-empty">No academic terms available.</p>}

      <div className="ct-tool" id={`${id}-publication`} role="region" aria-label={TOOLS[0].label} hidden={open !== 'publication'}>
        <TermSelect label="Academic term" placeholder="Choose a term" terms={references.terms} value={publication.termId} disabled={unavailable} onChange={publication.onChange}/>
        <div className={`ct-publication${publication.term ? ' is-ready' : ''}`}>
          {publication.term ? <>
            <div className="ct-publication-status" role="status">{loadError ? <span>Offering counts unavailable; the server will validate this action.</span> : <>
              <div><b>{plural(publication.offerings.length, 'offering')}</b><span className="ct-legend is-published">{published} published</span><span className="ct-legend is-draft">{drafts} draft</span></div>
              <span className="ct-meter" aria-hidden="true"><i style={{ width: `${share}%` }}/></span>
            </>}</div>
          </> : <span className="ct-none">Choose a term to see its offerings.</span>}
          <div className="ct-tool-buttons">
            <button type="button" className="primary-button ct-button" disabled={!publication.term || (!loadError && !drafts) || loading || locked} onClick={publication.onPublish}><Icon name="publish" size={17}/>Publish all drafts</button>
            <button type="button" className="secondary-button ct-button" disabled={!publication.term || (!loadError && !published) || loading || locked} onClick={publication.onUnpublish}>Unpublish all</button>
          </div>
        </div>
        {result?.kind === 'publishTerm' && <div className="ct-tool-result" role="status"><Icon name="check"/>{plural(result.data.publishedCount, 'offering')} published; {result.data.alreadyPublishedCount || 0} already published.</div>}
        {result?.kind === 'unpublishTerm' && <div className="ct-tool-result" role="status"><Icon name="check"/>{plural(result.data.unpublishedCount, 'offering')} unpublished.</div>}
      </div>

      <form className="ct-tool" id={`${id}-duplication`} aria-label={TOOLS[1].label} hidden={open !== 'duplication'} onSubmit={event => { event.preventDefault(); duplication.onSubmit(); }}>
        <div className="ct-duplicate">
          <TermSelect label="Source term" placeholder="Choose a source season" terms={sourceTerms} value={duplication.sourceId} disabled={unavailable} onChange={duplication.onSource}/>
          <span className={`ct-duplicate-arrow${source && duplication.targetId ? ' is-ready' : ''}`} aria-hidden="true"><Icon name="arrow" size={22}/></span>
          <TermSelect label="Existing target term" placeholder="Choose a later term" terms={targetTerms} value={duplication.targetId} disabled={!source || !targetTerms.length || locked} onChange={duplication.onTarget}/>
          <button type="submit" className="primary-button ct-button" disabled={!source || !duplication.targetId || loading || locked}><Icon name="copy" size={17}/>Duplicate all offerings</button>
        </div>
        {source && !loadError && <p className="ct-tool-note">{plural(sourceOfferings.length, 'offering')} will be considered for copying.</p>}
        {source && !targetTerms.length && <p className="ct-tool-note is-amber">No later academic terms available.</p>}
      </form>
    </div></div>
  </section>;
}

// Result of a duplication. Stays until closed so conflicts and skipped courses can be read.
export function DuplicateResultDialog({ data, onClose }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus(); };
  }, []);
  const { summary, target, copied, skipped } = data;
  return <dialog ref={ref} className="ct-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}>
    <header className="ct-dialog-head"><div><span>DUPLICATE A SEASON</span><h2 id={titleId}>{plural(summary.copied, 'draft offering')} created for {target.season} {target.academicYear}.</h2></div>
      <button type="button" className="frd-close" aria-label="Close duplication result" onClick={onClose}><Icon name="close" size={20}/></button></header>
    <div className="ct-dialog-body">
      <p className="ct-lead">{summary.skipped} skipped · {summary.withConflicts} with conflicts.</p>
      {copied.length > 0 && <ul className="ct-result-list" aria-label="Copied offerings">{copied.map(item => <li key={item.id}><div><span className="ct-code">{item.courseCode}</span><span className="ct-chip is-amber">Draft</span></div>{item.conflicts.length > 0 && <ul>{item.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul>}</li>)}</ul>}
      {skipped.length > 0 && <ul className="ct-result-list is-skipped" aria-label="Skipped offerings">{skipped.map((item, index) => <li key={`${item.courseCode}-${index}`}><div><span className="ct-code">{item.courseCode}</span><span>was skipped: {item.reason}</span></div></li>)}</ul>}
    </div>
    <div className="ct-dialog-foot"><button type="button" className="primary-button ct-button" onClick={onClose}>Close</button></div>
  </dialog>;
}

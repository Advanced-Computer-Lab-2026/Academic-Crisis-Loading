import { useCallback, useEffect, useId, useRef, useState } from 'react';
import AccountStatusConfirmation from './AccountStatusConfirmation.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import { Icon } from './CourseHubParts.jsx';

const isCsv = file => /\.csv$/i.test(file.name) || file.type === 'text/csv';

// Import course catalogue CSV: choose or drop a file, confirm, then see the result.
export default function ImportCataloguesDialog({ api, token, onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [success, setSuccess] = useState('');
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const titleId = useId();
  const dismissSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => {
    mounted.current = true;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { mounted.current = false; dialog.close(); if (previousFocus?.isConnected && !previousFocus.disabled) previousFocus.focus(); };
  }, []);

  function choose(next) {
    if (!next || busy) return;
    setResult(null);
    if (!isCsv(next)) { setFailure({ message: 'Choose a CSV file to continue.' }); return; }
    setFile(next);
  }

  async function upload() {
    if (pending.current || !file) return;
    pending.current = true;
    setBusy(true); setResult(null); setSuccess('');
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await fetch(`${api}/api/courses/import`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.message || 'Could not import this file.'), { data });
      onImported();
      if (!mounted.current) return;
      setResult(data);
      setFile(null);
      setSuccess(data.message || 'Import successful');
    } catch (error) {
      if (mounted.current) setFailure({ message: error.message, missingColumns: error.data?.missingColumns, rowErrors: error.data?.rowErrors });
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <>
    <dialog ref={dialogRef} className="ct-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); if (!busy) onClose(); } }}>
      <header className="ct-dialog-head"><div><span>COURSE CATALOGUES</span><h2 id={titleId}>Import course catalogue CSV</h2></div>
        <button type="button" className="frd-close" aria-label="Close import" disabled={busy} onClick={onClose}><Icon name="close" size={20}/></button></header>
      <div className="ct-dialog-body">
        <p className="ct-lead">Upload a CSV with the required course columns.</p>
        <label className={`ct-drop${dragging ? ' is-dragging' : ''}${file ? ' has-file' : ''}`}
          onDragEnter={event => { event.preventDefault(); setDragging(true); }} onDragOver={event => event.preventDefault()}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
          onDrop={event => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files?.[0]); }}>
          <input ref={inputRef} className="admin-directory-sr" type="file" accept=".csv,text/csv" disabled={busy} aria-label="Course catalogue file" onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }}/>
          <span className="ct-drop-icon"><Icon name={file ? 'file' : 'upload'} size={28}/></span>
          {file ? <><b>{file.name}</b><small>Click to choose a different file</small></> : <><b>Drop the course catalogue file here</b><small>or click to choose a CSV file</small></>}
        </label>
        {result && <div className="ct-import-result" role="status"><span><Icon name="check" size={22}/></span><b>{result.message}</b>
          <dl>{[['Total', result.total], ['Created', result.created], ['Updated', result.updated]].filter(([, value]) => value !== undefined).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div>}
      </div>
      <div className="ct-dialog-foot"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>{result ? 'Close' : 'Cancel'}</button><button type="button" className="primary-button ct-button" disabled={busy || !file} onClick={() => setConfirming(true)}><Icon name="upload" size={17}/>{busy ? 'Please wait…' : 'Import file'}</button></div>
      {success && <LoginSuccessToast key={success} topLayer message={success} onDismiss={dismissSuccess} dismissLabel="Dismiss import notification"/>}
    </dialog>
    {confirming && <AccountStatusConfirmation message={`Are you sure you want to import ${file?.name}?`} dismissLabel="Close import confirmation" onCancel={() => setConfirming(false)} onConfirm={() => { setConfirming(false); upload(); }}/>}
    {failure && <ErrorDialog message={failure.message} onClose={() => setFailure(null)}>
      {failure.missingColumns?.length > 0 && <p>Missing column(s): {failure.missingColumns.join(', ')}</p>}
      {failure.rowErrors?.length > 0 && <ul>{failure.rowErrors.map((item, index) => <li key={index}><strong>Row {item.row}{item.code ? ` (${item.code})` : ''}:</strong> {(item.errors || []).join('; ')}</li>)}</ul>}
    </ErrorDialog>}
  </>;
}

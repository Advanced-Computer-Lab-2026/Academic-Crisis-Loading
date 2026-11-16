import { useEffect, useRef, useState } from 'react';
import { createReceiptPdf, receiptRows } from './receiptDocument.js';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';

function DownloadConfirmation({ onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const previousFocus = window.document.activeElement;
    const modal = ref.current;
    modal.showModal();
    modal.querySelector('[data-cancel]')?.focus();
    return () => { modal.close(); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  return <dialog ref={ref} className="sign-out-dialog" aria-labelledby="receipt-download-confirmation"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}>
    <button type="button" className="sign-out-close" aria-label="Close confirmation" onClick={onCancel}>&times;</button>
    <h2 id="receipt-download-confirmation">Download this document?</h2>
    <p>A PDF matching this receipt will be saved to your device.</p>
    <div className="sign-out-actions">
      <button type="button" className="quiet-button" data-cancel onClick={onCancel}>No</button>
      <button type="button" className="action-submit" onClick={onConfirm}>Yes, download PDF</button>
    </div>
  </dialog>;
}

export default function ExtraHoursReceiptDialog({ base, token, selection, onClose }) {
  const dialog = useRef(null);
  const paper = useRef(null);
  const busy = useRef(false);
  const [document, setDocument] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [confirmation, setConfirmation] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const modal = dialog.current;
    const previousFocus = window.document.activeElement;
    const previousOverflow = window.document.body.style.overflow;
    window.document.body.style.overflow = 'hidden';
    modal.showModal();
    return () => {
      modal.close();
      window.document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setDocument(null);
    (async () => {
      try {
        const response = await fetch(
          selection.semesterPaymentId
            ? `${base.replace(/\/$/, '')}/api/extra-hours-requests/semester-payments/${selection.semesterPaymentId}/receipt`
            : `${base.replace(/\/$/, '')}/api/extra-hours-requests/${selection.requestId}/courses/${selection.courseIndex}/receipt`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal, cache: 'no-store' }
        );
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load this document.');
        if (!controller.signal.aborted) setDocument(body.document);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message || 'Could not load this document.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [base, token, selection.requestId, selection.courseIndex, selection.semesterPaymentId, reload]);

  const download = async () => {
    if (busy.current) return;
    busy.current = true;
    setConfirmation(false);
    setDownloading(true);
    setToast(null);
    try {
      const pdf = await createReceiptPdf(document, paper.current);
      await pdf.save(`${document.type}-${selection.semesterPaymentId || document.requestId}-${selection.courseIndex ?? 'semester'}.pdf`, { returnPromise: true });
      setToast({ kind: 'success', message: 'Receipt PDF downloaded successfully.' });
    } catch {
      setToast({ kind: 'error', message: 'Could not download the PDF. Please try again.' });
    } finally {
      busy.current = false;
      setDownloading(false);
    }
  };

  const deferred = document?.type === 'deferred-confirmation';
  const rows = document ? receiptRows(document) : [];
  const amountLabel = deferred ? 'Amount due' : 'Amount paid';
  const amount = rows.find(([label]) => label === amountLabel)?.[1];
  return (
    <dialog ref={dialog} className="extra-hours-receipt-dialog" aria-labelledby="extra-hours-receipt-title"
      onCancel={event => { event.preventDefault(); if (!busy.current) onClose(); }}>
      <section className="extra-hours-receipt-content">
        <button type="button" className="extra-hours-receipt-close" aria-label="Close document" disabled={downloading} onClick={onClose}>&times;</button>
        <div className="extra-hours-receipt-scroll">
          <article ref={paper} className="extra-hours-receipt-paper">
            <header className="extra-hours-receipt-header">
              <p className="extra-hours-receipt-brand">UNIVERSITY SCHEDULE</p>
              <h2 id="extra-hours-receipt-title">{document?.title || 'Payment document'}</h2>
              <p className="extra-hours-receipt-subtitle">Extra credit hours · University payment services</p>
              {document && <span className={`extra-hours-receipt-status${deferred ? ' is-deferred' : ''}`}>{deferred ? 'Deferred' : 'Paid'}</span>}
            </header>
            <div className="extra-hours-receipt-body">
              {loading && <p role="status">Loading document…</p>}
              {error && <div role="alert"><p>{error}</p><button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
              {document && <>
                <div className="extra-hours-receipt-amount"><span>{amountLabel}</span><strong>{amount}</strong></div>
                <dl className="extra-hours-receipt-details">
                  {rows.filter(([label]) => label !== amountLabel).map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
                {document.notice && <p className="extra-hours-receipt-notice">{document.notice}</p>}
                <p className="extra-hours-receipt-footnote">{deferred ? 'Keep this confirmation for your records. This is not proof of payment.' : 'Payment confirmed. Keep this receipt for your records.'}</p>
              </>}
            </div>
          </article>
        </div>
        {document && <footer className="extra-hours-receipt-actions">
          <button type="button" className="action-submit" disabled={downloading} onClick={() => { setToast(null); setConfirmation(true); }}>
            {downloading ? 'Preparing PDF…' : 'Download PDF'}
          </button>
        </footer>}
      </section>
      {confirmation && <DownloadConfirmation onCancel={() => setConfirmation(false)} onConfirm={download} />}
      {toast?.kind === 'success' && <LoginSuccessToast topLayer message={toast.message} dismissLabel="Dismiss download notification" onDismiss={() => setToast(null)} />}
      {toast?.kind === 'error' && <ErrorToast message={toast.message} onDismiss={() => setToast(null)} />}
    </dialog>
  );
}

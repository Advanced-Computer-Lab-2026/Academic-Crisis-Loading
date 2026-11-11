import { useEffect, useRef, useState } from 'react';
import { createReceiptPdf, receiptRows } from './receiptDocument.js';

export default function ExtraHoursReceiptDialog({ base, token, selection, onClose }) {
  const dialog = useRef(null);
  const [document, setDocument] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const modal = dialog.current;
    const previousFocus = window.document.activeElement;
    modal.showModal();
    return () => {
      modal.close();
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
          `${base.replace(/\/$/, '')}/api/extra-hours-requests/${selection.requestId}/courses/${selection.courseIndex}/receipt`,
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
  }, [base, token, selection.requestId, selection.courseIndex, reload]);

  const download = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const pdf = await createReceiptPdf(document);
      pdf.save(`${document.type}-${document.requestId}-${selection.courseIndex}.pdf`);
    } catch {
      setDownloadError('Could not create the PDF. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const deferred = document?.type === 'deferred-confirmation';
  return (
    <dialog
      ref={dialog}
      className="extra-hours-receipt-dialog"
      aria-labelledby="extra-hours-receipt-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="extra-hours-receipt-content">
        <button type="button" className="modal-close" aria-label="Close document" onClick={onClose}>×</button>
        <header className="extra-hours-receipt-header">
          <h2 id="extra-hours-receipt-title">{document?.title || 'Payment document'}</h2>
          {document && <span className={`extra-hours-receipt-status${deferred ? ' is-deferred' : ''}`}>{deferred ? 'Deferred' : 'Paid'}</span>}
        </header>
        {loading && <p role="status">Loading document…</p>}
        {error && <div role="alert"><p>{error}</p><button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
        {document && (
          <>
            <p className="extra-hours-receipt-subtitle">University payment services</p>
            <dl className="extra-hours-receipt-details">
              {receiptRows(document).map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            {document.notice && <p className="extra-hours-receipt-notice">{document.notice}</p>}
            {downloadError && <p className="approved-extra-hours-settlement-error" role="alert">{downloadError}</p>}
            <div className="approved-extra-hours-payment-actions">
              <button type="button" className="action-submit" disabled={downloading} onClick={download}>
                {downloading ? 'Preparing PDF…' : 'Download PDF'}
              </button>
            </div>
          </>
        )}
      </section>
    </dialog>
  );
}

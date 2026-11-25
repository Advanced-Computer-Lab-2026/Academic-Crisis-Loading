import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createReceiptPdf } from './receiptDocument.js';
import ReceiptPaper from './ReceiptPaper.jsx';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import { Icon } from './CourseHubParts.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import { AcError } from './AcademicParts.jsx';

export default function ExtraHoursReceiptDialog({ base, token, selection, onClose }) {
  const dialog = useRef(null);
  const scene = useRef(null);
  const actions = useRef(null);
  const busy = useRef(false);
  const [fit, setFit] = useState(null); // size of the receipt on this screen: all of it is visible at once
  const [document, setDocument] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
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

  useLayoutEffect(() => {
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = scene.current;
      const room = window.innerHeight - 32 - (actions.current?.offsetHeight || 0);
      const scale = Math.min(1, room / height);
      setFit({ scale, width: width * scale, height: height * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scene.current);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [document]);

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
    setDownloading(true);
    setToast(null);
    try {
      const pdf = await createReceiptPdf(document, scene.current);
      await pdf.save(`${document.type}-${selection.semesterPaymentId || document.requestId}-${selection.courseIndex ?? 'semester'}.pdf`, { returnPromise: true });
      setToast({ kind: 'success', message: 'Receipt PDF downloaded successfully.' });
    } catch {
      setToast({ kind: 'error', message: 'Could not download the PDF. Please try again.' });
    } finally {
      busy.current = false;
      setDownloading(false);
    }
  };

  return (
    <dialog ref={dialog} className="extra-hours-receipt-dialog rc-dialog" aria-labelledby="extra-hours-receipt-title"
      onCancel={event => { event.preventDefault(); if (!busy.current) onClose(); }}>
      <section className="extra-hours-receipt-content">
        <button type="button" className="extra-hours-receipt-close" aria-label="Close document" disabled={downloading} onClick={onClose}><Icon name="close" size={20}/></button>
        <div className="rc-view" style={fit ? { width: fit.width, height: fit.height } : undefined}><div style={fit ? { transform: `scale(${fit.scale})` } : undefined}>
          <ReceiptPaper document={document} titleId="extra-hours-receipt-title" sceneRef={scene}>
            {loading && <ListSkeleton inset rows={4} label="Loading document…"/>}
            {error && <AcError onRetry={() => setReload(value => value + 1)}>{error}</AcError>}
          </ReceiptPaper>
        </div></div>
        {document && <footer ref={actions} className="extra-hours-receipt-actions">
          <button type="button" className="action-submit" disabled={downloading} onClick={download}>
            <Icon name="download" size={18}/>{downloading ? 'Preparing PDF…' : 'Download PDF'}
          </button>
        </footer>}
      </section>
      {toast?.kind === 'success' && <LoginSuccessToast topLayer message={toast.message} dismissLabel="Dismiss download notification" onDismiss={() => setToast(null)} />}
      {toast?.kind === 'error' && <ErrorToast message={toast.message} onDismiss={() => setToast(null)} />}
    </dialog>
  );
}

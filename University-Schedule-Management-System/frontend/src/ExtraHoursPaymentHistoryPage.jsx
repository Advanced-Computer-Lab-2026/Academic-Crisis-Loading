import ClearButton from './ClearButton.jsx';
import { useEffect, useState } from 'react';
import './ExtraHoursPaymentHistoryPage.css';

const statuses = {
  'Awaiting Payment Choice': { label: 'Awaiting payment choice', tone: 'awaiting' },
  Paid: { label: 'Paid', tone: 'paid' },
  'Deferred to Next Installment': { label: 'Deferred', tone: 'deferred' },
  Failed: { label: 'Failed', tone: 'failed' },
  Cancelled: { label: 'Cancelled', tone: 'cancelled' },
  Refunded: { label: 'Refunded', tone: 'refunded' }
};
const settlementLabel = value => ({
  'pay-now': 'Pay now',
  'next-installment': 'Deferred payment'
}[value] || value || 'Awaiting choice');
const money = record => new Intl.NumberFormat('en-EG', {
  style: 'currency', currency: record.currency || 'EGP', minimumFractionDigits: 2
}).format(record.amount);
const date = value => value && Number.isFinite(new Date(value).getTime())
  ? new Intl.DateTimeFormat('en-EG', { dateStyle: 'medium', timeZone: 'Africa/Cairo' }).format(new Date(value))
  : '—';

export default function ExtraHoursPaymentHistoryPage({ base, token }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setError('');
    (async () => {
      try {
        const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-requests/me/payment-history`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
          cache: 'no-store'
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.message || 'Could not load your payment history.');
        if (!controller.signal.aborted) setData(body);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message || 'Could not load your payment history.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [base, token, reload]);

  const records = data?.records || [];
  const visible = status ? records.filter(record => record.status === status) : records;

  return (
    <section className="extra-hours-payment-history" aria-labelledby="payment-history-title">
      <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra hours</div>
          <h1 id="payment-history-title">Extra-Hours Payment History</h1>
          <p>Your extra-hours charges and settlement records</p>
        </div>
        <button type="button" className="quiet-button" disabled={loading} onClick={() => setReload(value => value + 1)}>
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="wallet-loading" role="status"><span className="transcript-spinner" />Loading your payment history…</div>
      ) : error ? (
        <div className="notice error-notice payment-history-error" role="alert">
          <div><b>Could not load your payment history</b><p>{error}</p>
            <button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button>
          </div>
        </div>
      ) : data && (
        <>
          <dl className="payment-history-summary" aria-label="Payment history totals">
            <div><dt>Total records</dt><dd>{data.summary.total}</dd></div>
            <div><dt>Paid</dt><dd>{data.summary.paid}</dd></div>
            <div><dt>Deferred</dt><dd>{data.summary.deferred}</dd></div>
          </dl>
          <div className="payment-history-list-header">
            <h2>Payment records</h2>
            <label>
              <span className="payment-history-filter-label">Filter by status</span>
              <select value={status} onChange={event => setStatus(event.target.value)}>
                <option value="">All statuses</option>
                {Object.entries(statuses).map(([value, details]) => <option key={value} value={value}>{details.label}</option>)}
              </select>
            </label>
          </div>
          <p className="payment-history-result-count" role="status">Showing {visible.length} of {records.length} records</p>
          {visible.length ? (
            <div className="payment-history-records">
              {visible.map(record => {
                const details = statuses[record.status] || { label: record.status, tone: 'awaiting' };
                return (
                  <article className="payment-history-record" key={record.id}>
                    <header>
                      <div>
                        <h3>{[record.term?.season, record.term?.academicYear].filter(Boolean).join(' ') || 'Extra-hours charge'}</h3>
                        {record.courses.length > 0 && <p>{record.courses.map(course => course.code).join(' · ')}</p>}
                      </div>
                      <span className={`payment-history-status status-${details.tone}`}>{details.label}</span>
                    </header>
                    <dl>
                      <div><dt>Extra credit hours</dt><dd>{record.totalHours} {record.totalHours === 1 ? 'hour' : 'hours'}</dd></div>
                      <div><dt>Amount</dt><dd>{money(record)}</dd></div>
                      <div><dt>Settlement option</dt><dd>{settlementLabel(record.settlementOption)}</dd></div>
                      <div><dt>Record date</dt><dd>{date(record.date)}</dd></div>
                    </dl>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="payment-history-empty">
              <b>{records.length ? 'No records match this status' : 'No extra-hours payment records yet'}</b>
              <p>{records.length ? 'Choose another status to view your records.' : 'Your payment and deferred-charge history will appear here when charges are recorded.'}</p>
              {records.length > 0 && <ClearButton type="button" className="quiet-button" onClear={() => setStatus('')}>Clear</ClearButton>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

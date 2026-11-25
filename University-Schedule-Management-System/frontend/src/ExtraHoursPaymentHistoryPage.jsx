import { DetailHead, DetailSection, Directory, Loading, PageHead, markOf, useEnhanced } from './Enhanced.jsx';
import ClearButton from './ClearButton.jsx';
import SearchBar from './SearchBar.jsx';
import { useEffect, useState } from 'react';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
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
  const enhanced = useEnhanced();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState(null);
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

  if (enhanced) {
    const TONES = { awaiting: 'amber', paid: 'green', deferred: 'orange', failed: 'red', refunded: 'blue' };
    const termOf = record => [record.term?.season, record.term?.academicYear].filter(Boolean).join(' ') || 'Academic term unavailable';
    const coursesOf = record => record.courses.map(course => course.code).join(' · ') || 'Course unavailable';
    const statusOf = record => statuses[record.status] || { label: record.status, tone: 'awaiting' };
    const hoursOf = record => `${record.totalHours} ${record.totalHours === 1 ? 'hour' : 'hours'}`;
    const open = visible.find(record => record.id === openId);
    return <section className="eh-page extra-hours-payment-history" aria-label="Extra-hours payment history">
      {data && <dl className="eh-metrics eh-rise" aria-label="Payment history totals">{[['Total records', data.summary.total, 'violet'], ['Paid', data.summary.paid, 'green'], ['Deferred', data.summary.deferred, 'amber']].map(([label, count, tone]) => <div className={`eh-metric is-${tone}`} key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
      <Directory label="Payment records" head="Payment records" note={loading ? 'Loading…' : `Showing ${visible.length} of ${records.length} records`} loading={loading} loadingLabel="Loading your payment history…" error={error && `Could not load your payment history. ${error}`} onRetry={() => setReload(value => value + 1)}
        empty={records.length ? 'No records match this status. Choose another status to view your records.' : 'No extra-hours payment records yet. Your payment and deferred-charge history will appear here when charges are recorded.'}
        actions={<>
          <select data-native-select aria-label="Payment status" value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([value, details]) => <option key={value} value={value}>{details.label}</option>)}</select>
          {status && <ClearButton className="secondary-button" onClear={() => setStatus('')}>Clear</ClearButton>}
          <button type="button" className="secondary-button" disabled={loading} onClick={() => setReload(value => value + 1)}>Refresh</button>
        </>}
        columns={['Term', 'Courses', 'Extra credit hours', 'Amount', 'Record date', 'Status']} template="minmax(200px, 1.2fr) minmax(130px, .9fr) minmax(120px, .7fr) minmax(130px, .8fr) minmax(120px, .7fr) minmax(150px, .8fr)"
        rows={visible.map(record => ({ id: record.id, name: termOf(record), mark: markOf(termOf(record)), sub: coursesOf(record), cells: [coursesOf(record), hoursOf(record), <b>{money(record)}</b>, date(record.date)], badge: [statusOf(record).label, TONES[statusOf(record).tone]] }))}
        selectedId={openId} onSelect={row => setOpenId(openId === row.id ? null : row.id)} detailLabel="Payment record"
        detail={open && <>
          <DetailHead name={termOf(open)} mark={markOf(termOf(open))} kicker="PAYMENT RECORD" sub={coursesOf(open)} onClose={() => setOpenId(null)}/>
          <div className="admin-directory-content"><DetailSection title="Payment" fields={[['Extra credit hours', hoursOf(open)], ['Amount', money(open)], ['Settlement option', settlementLabel(open.settlementOption)], ['Record date', date(open.date)], ['Status', statusOf(open).label]]}/></div>
        </>}/>
    </section>;
  }

  return (
    <section className="extra-hours-payment-history" aria-labelledby={enhanced ? undefined : "payment-history-title"} aria-label={enhanced ? "Extra-hours payment history" : undefined}>
      {enhanced ? <PageHead actions={<button type="button" className="secondary-button" disabled={loading} onClick={() => setReload(value => value + 1)}>Refresh</button>}/> : <div className="feature-view-head">
        <div>
          <div className="breadcrumb">University services › Extra hours</div>
          <h1 id="payment-history-title">Extra-Hours Payment History</h1>

        </div>
        <button type="button" className="quiet-button" disabled={loading} onClick={() => setReload(value => value + 1)}>
          Refresh
        </button>
      </div>}

      {loading ? (
        <Loading label="Loading your payment history…"><div className="wallet-loading" role="status"><span className="transcript-spinner" />Loading your payment history…</div></Loading>
      ) : error ? (
        <div className="notice error-notice payment-history-error" role="alert">
          <div><b>Could not load your payment history</b><p>{error}</p>
            <button type="button" className="quiet-button" onClick={() => setReload(value => value + 1)}>Try again</button>
          </div>
        </div>
      ) : data && (
        <>
          <dl className="payment-history-summary" aria-label="Payment history totals">
            {[
              { label: 'Total records', count: data.summary.total, tone: 'total', path: 'M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M8 3v5h5M8 3l5 5M8 13h8M8 17h5' },
              { label: 'Paid', count: data.summary.paid, tone: 'paid', path: 'M9 12l2 2 4-4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0' },
              { label: 'Deferred', count: data.summary.deferred, tone: 'deferred', path: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0' }
            ].map(metric => <div className={`payment-history-metric metric-${metric.tone}`} key={metric.label}>
              <dt><span className="payment-history-metric-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={metric.path} /></svg></span>{metric.label}</dt>
              <dd>{metric.count}</dd>
            </div>)}
          </dl>
          <div className="payment-history-filter-card">
            <div className="payment-history-list-header">
              <h2>Payment records</h2>
            </div>
            <SearchBar filtersOnly activeCount={status ? 1 : 0} filterTitle="Filter payment records">
              <label className="catalogue-field">
                <span>Payment status</span>
                <select data-native-select value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="">All statuses</option>
                  {Object.entries(statuses).map(([value, details]) => <option key={value} value={value}>{details.label}</option>)}
                </select>
              </label>
              <ClearButton className="secondary-button catalogue-clear" disabled={!status} onClear={() => setStatus('')}>Clear</ClearButton>
            </SearchBar>
          </div>
          <p className="payment-history-result-count" role="status">Showing {visible.length} of {records.length} records</p>
          {visible.length ? (
            <div className="payment-history-records">
              {visible.map(record => {
                const details = statuses[record.status] || { label: record.status, tone: 'awaiting' };
                return (
                  <details className="payment-history-record" key={record.id}>
                    <summary className="payment-history-record-toggle">
                      <span className="payment-history-record-heading">
                        <span className="payment-history-record-season">{[record.term?.season, record.term?.academicYear].filter(Boolean).join(' ') || 'Academic term unavailable'}</span>
                        <span className="payment-history-record-courses">{record.courses.map(course => course.code).join(' · ') || 'Course unavailable'}</span>
                      </span>
                      <span className={`payment-history-status status-${details.tone}`}>{details.label}</span>
                      <span className="payment-history-record-chevron" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>
                    </summary>
                    <dl>
                      <div><dt>Extra credit hours</dt><dd>{record.totalHours} {record.totalHours === 1 ? 'hour' : 'hours'}</dd></div>
                      <div><dt>Amount</dt><dd>{money(record)}</dd></div>
                      <div><dt>Settlement option</dt><dd>{settlementLabel(record.settlementOption)}</dd></div>
                      <div><dt>Record date</dt><dd>{date(record.date)}</dd></div>
                    </dl>
                  </details>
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

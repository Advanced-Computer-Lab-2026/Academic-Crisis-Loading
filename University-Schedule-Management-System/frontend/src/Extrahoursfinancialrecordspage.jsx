import { useEnhanced } from './Enhanced.jsx';
import {useCallback, useEffect, useId, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import SearchBar from './SearchBar.jsx';
import ClearButton from './ClearButton.jsx';
import PageTitleBack from './PageTitleBack.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import ErrorDialog from './ErrorDialog.jsx';
import ListSkeleton from './ListSkeleton.jsx';
import FinancialRecordDetails from './FinancialRecordDetails.jsx';
import FinancialRefundFlow from './FinancialRefundFlow.jsx';
import FinancialStatistics from './FinancialStatistics.jsx';
import {PENDING_STATUSES, SETTLEMENT_OPTIONS, financeApi, initials, money, statusTone, studentLabel, toQuery, when} from './financialRecordsApi.js';
import './administrator-student-directory.css';
import './tab-hub.css';
import './schedule-activity-history.css';
import './extra-hours-financial-records.css';

// Requirements 98-102 and 127 (Coordinator / Administrator):
// list, search, filter, open details, refund / cancel, and export extra-hours financial records.

const EMPTY = {q: '', dateFrom: '', dateTo: '', settlementOption: '', status: ''};
const STATUSES = ['Paid', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'];
const SORTS = {
  newest: ['Newest', (a, b) => new Date(b.date) - new Date(a.date)],
  oldest: ['Oldest', (a, b) => new Date(a.date) - new Date(b.date)],
  amount: ['Amount', (a, b) => b.amount - a.amount],
  name: ['Name', (a, b) => studentLabel(a).localeCompare(studentLabel(b))]
};

const financeCsvCell=value=>{if(value===null||value===undefined)return '';let text=typeof value==='number'?value.toFixed(2):String(value);if(/^[=+\-@\t\r]/.test(text))text=`'${text}`;return /[",\r\n]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;};
const pendingFinanceCsv=rows=>{const columns=[['Record ID','id'],['Student ID','studentId'],['Student Name','studentName'],['Request ID','requestId'],['Amount (EGP)','amount'],['Settlement Option','settlementOption'],['Payment Method','paymentMethod'],['Transaction Reference','transactionReference'],['Deferred Charge Reference','deferredChargeReference'],['Date','date'],['Status','status']];return `﻿${[columns.map(([label])=>label).join(','),...rows.map(row=>columns.map(([,key])=>financeCsvCell(row[key])).join(','))].join('\r\n')}\r\n`;};

// Info button in the page header: a short guide, closed by Escape or a click anywhere else.
function PageHelp() {
  const enhanced = useEnhanced();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);
  const content = <div ref={ref} className="tab-hub-help" onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.currentTarget.querySelector('button')?.focus(); } }}>
    <button type="button" className="tab-hub-help-button" aria-label="How to use this page" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
    </button>
    {open && <div id={panelId} className="tab-hub-help-panel" role="region" aria-label="How to use this page"><h2>How to use this page</h2>
      <ol>
        <li>This page is for extra hours financial records.</li>
        <li><b>Cancel and refund:</b> Cancel the request first, then refund the payment or cancel the deferred charge.</li>
      </ol>
    </div>}
  </div>;
  return enhanced?.tabActionsTarget ? createPortal(content, enhanced.tabActionsTarget) : content;
}

export default function ExtraHoursFinancialRecordsPage({base, token, onBackToDashboard, studentCode = ''}) {
  const enhanced = useEnhanced();
  const [filters, setFilters] = useState({...EMPTY, q: studentCode}); // a student chosen in the hub fills the search box
  const lastCode = useRef(studentCode);
  const [pendingOnly, setPendingOnly] = useState(false); // "Pending" groups two statuses, so it is filtered here
  const [sort, setSort] = useState('newest');
  const [records, setRecords] = useState([]);
  const [summaryRecords, setSummaryRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailKey, setDetailKey] = useState(0);
  const [flowId, setFlowId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [success, setSuccess] = useState(null);
  const [failure, setFailure] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const selectedButton = useRef(null);
  const previousQuery = useRef('');
  const forceSearch = useRef(false);
  const noticeId = useRef(0);

  const notify = useCallback(message => setSuccess({message, id: ++noticeId.current}), []);
  const dismissSuccess = useCallback(() => setSuccess(null), []);
  const fail = useCallback(message => { setSuccess(null); setFailure(message); }, []);
  const refresh = useCallback(() => { forceSearch.current = true; setReloadKey(key => key + 1); }, []);
  const set = (key, value) => setFilters(current => ({...current, [key]: value}));
  const statusValue = pendingOnly ? 'Pending' : filters.status;
  const setStatus = value => { setPendingOnly(value === 'Pending'); set('status', value === 'Pending' ? '' : value || ''); };

  useEffect(() => {
    if (lastCode.current === studentCode) return;
    lastCode.current = studentCode;
    forceSearch.current = true;
    setFilters(current => ({...current, q: studentCode}));
  }, [studentCode]);

  // Reload whenever search or filters change (typing is debounced).
  useEffect(() => {
    const controller = new AbortController();
    const delay = previousQuery.current !== filters.q && filters.q && !forceSearch.current ? 250 : 0;
    previousQuery.current = filters.q;
    forceSearch.current = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const qs = toQuery(filters);
        const data = await financeApi(base, qs ? `?${qs}` : '', token, {signal: controller.signal});
        if (!controller.signal.aborted) setRecords((data.records || []).filter(record => !studentCode || String(record.studentId) === String(studentCode)));
      } catch (e) {
        if (!controller.signal.aborted) { setRecords([]); setError(e.message); fail(e.message); }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filters, base, token, reloadKey, fail, studentCode]);

  // The chart ignores the status filter so every status stays visible.
  useEffect(() => {
    const controller = new AbortController();
    const qs = toQuery({...filters, status: ''});
    financeApi(base, qs ? `?${qs}` : '', token, {signal: controller.signal})
      .then(data => { if (!controller.signal.aborted) setSummaryRecords((data.records || []).filter(record => !studentCode || String(record.studentId) === String(studentCode))); })
      .catch(() => { if (!controller.signal.aborted) setSummaryRecords([]); });
    return () => controller.abort();
  }, [filters.q, filters.dateFrom, filters.dateTo, filters.settlementOption, base, token, reloadKey, studentCode]);

  useEffect(() => {
    setDetails(null);
    setDetailError('');
    setDetailLoading(Boolean(selectedId));
    if (!selectedId) return undefined;
    const controller = new AbortController();
    financeApi(base, `/${encodeURIComponent(selectedId)}`, token, {signal: controller.signal})
      .then(data => { if (!controller.signal.aborted) setDetails(data.record); })
      .catch(e => { if (!controller.signal.aborted) { setDetailError(e.message); setFlowId(null); fail(e.message); } })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedId, detailKey, base, token, fail]);

  const visible = useMemo(() => records.filter(r => !pendingOnly || PENDING_STATUSES.includes(r.status)).sort(SORTS[sort][1]), [records, pendingOnly, sort]);
  const visibleTotal = visible.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const listed = visible.find(r => r.id === selectedId);
  const current = details?.id === selectedId ? details : null;
  const record = current ? {...listed, ...current} : listed;
  const flowOpen = Boolean(flowId && current && flowId === current.id);

  // Close the details when the record leaves the list, but never in the middle of a refund.
  useEffect(() => { if (selectedId && !flowId && !loading && !listed) setSelectedId(null); }, [selectedId, flowId, loading, listed]);

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setSuccess(null);
    try {
      let file;
      if (pendingOnly) file = new Blob([pendingFinanceCsv(visible)], {type: 'text/csv;charset=utf-8'});
      else {
        const qs = toQuery(filters);
        const response = await fetch(`${base.replace(/\/$/, '')}/api/extra-hours-finance/export${qs ? `?${qs}` : ''}`, {headers: {Authorization: `Bearer ${token}`}});
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw Error(body.message || 'Export failed'); }
        file = await response.blob();
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
      link.href = url;
      link.download = `extra-hours-financial-records-${today}.csv`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Exported ${visible.length} ${visible.length === 1 ? 'record' : 'records'} successfully.`);
    } catch (e) { fail(e.message); }
    finally { setExporting(false); }
  }

  function openFlow(id) { setSuccess(null); setFlowId(id); }
  function closeFlow() { setFlowId(null); setSuccess(null); }
  function continueFlow(next) { setSuccess(null); setSelectedId(next.id); setFlowId(next.id); }
  const toast = success && <LoginSuccessToast key={success.id} topLayer message={success.message} dismissLabel="Dismiss financial records notification" onDismiss={dismissSuccess}/>;
  const activeFilters = [filters.dateFrom, filters.dateTo, filters.settlementOption, statusValue].filter(Boolean).length;

  return <section className="financial-records-page">
    {enhanced ? <PageHelp/> : <div className="feature-view-head">
      <div><div className="breadcrumb">University services <span>›</span> Financial Records</div><PageTitleBack onBack={onBackToDashboard} noHelp><h1>Financial Records</h1></PageTitleBack></div>
      <PageHelp/>
    </div>}

    <div className="admin-directory">
      <SearchBar value={filters.q} onChange={value => set('q', value)} onSubmit={refresh} ariaLabel="Search financial records" placeholder="Search by student ID, request ID, transaction reference or deferred-charge reference" inputProps={{maxLength: 100}} activeCount={activeFilters}>
        <label className="form-field"><span>Status</span><select data-native-select value={statusValue} onChange={event => setStatus(event.target.value)}><option value="">All</option><option value="Pending">Pending (awaiting or deferred)</option>{STATUSES.map(status => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="form-field"><span>Settlement option</span><select data-native-select value={filters.settlementOption} onChange={event => set('settlementOption', event.target.value)}><option value="">All</option>{SETTLEMENT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="form-field"><span>From date</span><input type="date" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={event => set('dateFrom', event.target.value)}/></label>
        <label className="form-field"><span>To date</span><input type="date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={event => set('dateTo', event.target.value)}/></label>
        <ClearButton className="secondary-button" disabled={!activeFilters && (!filters.q || filters.q === studentCode)} onClear={() => { forceSearch.current = true; setFilters({...EMPTY, q: studentCode}); setPendingOnly(false); }}>Clear</ClearButton>
      </SearchBar>

      <FinancialStatistics records={summaryRecords} selectedStatus={statusValue} onSelect={status => setStatus(status === statusValue ? '' : status)}/>

      <div className={`admin-directory-layout${record ? ' has-detail' : ''}`}>
        <section className="admin-directory-list" aria-label="Financial records" aria-busy={loading}>
          <div className="admin-directory-list-head"><div><h2>{loading && !visible.length ? 'Loading records…' : `${visible.length} ${visible.length === 1 ? 'record' : 'records'}`}</h2><small role="status">{loading ? 'Updating…' : `Total ${money(visibleTotal)}`}</small></div>
            <div className="financial-list-actions"><label><span className="admin-directory-sr">Sort records</span><select data-native-select value={sort} onChange={event => setSort(event.target.value)}>{Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>Sort: {label}</option>)}</select></label>
              <button type="button" className="schedule-history-export-button" disabled={exporting || loading || !visible.length} onClick={exportCsv}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/></svg>{exporting ? 'Exporting…' : 'Export CSV'}</button></div>
          </div>
          {error ? <div className="financial-record-state"><p>Financial records could not be loaded.</p><button type="button" className="secondary-button" onClick={refresh}>Try again</button></div>
            : !visible.length ? loading ? <ListSkeleton inset rows={6} label="Loading records…"/> : <p>No financial records match these filters.</p>
              : <div className="admin-directory-table"><div className="admin-directory-columns" aria-hidden="true"><span>Student</span><span>Reference</span><span>Date</span><span>Amount</span><span>Status</span></div>
                <div className="admin-directory-rows">{visible.map(r => <button type="button" key={r.id} className={`admin-directory-row${selectedId === r.id ? ' is-selected' : ''}`} aria-pressed={selectedId === r.id} onClick={event => { selectedButton.current = event.currentTarget; setSelectedId(current => current === r.id ? null : r.id); }}>
                  <span className="admin-directory-person"><span className="admin-directory-avatar" aria-hidden="true">{initials(studentLabel(r))}</span><span className="admin-directory-person-copy"><b>{studentLabel(r)}</b><small>{r.studentId}<span className="financial-compact-only"> · {money(r.amount)}</span></small></span></span>
                  <span className="admin-directory-cell financial-reference-cell" title={r.reference || undefined}>{r.reference || 'No reference yet'}</span>
                  <span className="admin-directory-cell">{when(r.date, true)}</span>
                  <span className="admin-directory-cell financial-amount-cell">{money(r.amount)}</span>
                  <span className={`admin-directory-badge ${statusTone(r.status)}`}>{r.status}</span>
                </button>)}</div></div>}
        </section>

        <section className="admin-directory-detail" aria-label="Transaction details" aria-hidden={!record}>{record && <FinancialRecordDetails record={record} details={current} loading={detailLoading} error={detailError} onRetry={() => setDetailKey(key => key + 1)} onClose={() => { setSelectedId(null); selectedButton.current?.focus(); }} onReverse={() => openFlow(record.id)} onError={fail}/>}</section>
      </div>
    </div>

    {flowOpen && <FinancialRefundFlow key={flowId} base={base} token={token} details={current} onDetails={setDetails} onRefresh={refresh} onNotify={notify} onError={fail} onClose={closeFlow} onContinue={continueFlow}>{toast}</FinancialRefundFlow>}
    {!flowOpen && toast}
    {failure && <ErrorDialog message={failure} onClose={() => setFailure('')}/>}
  </section>;
}

import ClearButton from './ClearButton.jsx';
import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import ErrorToast from './ErrorToast.jsx';
import LoginSuccessToast from './LoginSuccessToast.jsx';
import './advising-slot-change-requests.css';
import './course-catalogues.css';
import './extra-hours-financial-records.css';

// Requirements 98-101 and 127 (Coordinator / Administrator):
// list, search, filter, open details, and export extra-hours financial records.

const EMPTY={q:'',dateFrom:'',dateTo:'',settlementOption:'',status:''};
const STATUSES=['Awaiting Payment Choice','Paid','Deferred to Next Installment','Failed','Cancelled','Refunded'];
const OPTIONS=[['pay-now','Pay now'],['next-installment','Next installment']];
const optionLabel=v=>OPTIONS.find(([k])=>k===v)?.[1]||'—';
const money=v=>`EGP ${Number(v||0).toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const when=(v,short=false)=>v&&Number.isFinite(new Date(v).getTime())?new Intl.DateTimeFormat('en-EG',{dateStyle:'medium',...(short?{}:{timeStyle:'short'}),timeZone:'Africa/Cairo'}).format(new Date(v)):'—';

async function api(base,path,token,options={}){
 const r=await fetch(`${base.replace(/\/$/,'')}${path}`,{method:options.method||'GET',signal:options.signal,cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(options.body?{'Content-Type':'application/json'}:{})},body:options.body?JSON.stringify(options.body):undefined});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.message||'Request failed');
 return d;
}
const toQuery=filters=>new URLSearchParams(Object.entries(filters).filter(([,v])=>v)).toString();

function FinancialRecordWindow({record,busy,onClose,children}){
 const ref=useRef(null);
 const titleId=useId();
 useEffect(()=>{
  const previousFocus=document.activeElement;
  const previousOverflow=document.body.style.overflow;
  const modal=ref.current;
  document.body.style.overflow='hidden';modal.showModal();modal.querySelector('button')?.focus();
  return()=>{modal.close();document.body.style.overflow=previousOverflow;if(previousFocus?.isConnected)previousFocus.focus();};
 },[]);
 return createPortal(<dialog ref={ref} className="financial-record-dialog" aria-labelledby={titleId} onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
  <header className="financial-record-dialog-head"><div><span>EXTRA-HOURS FINANCIAL RECORD</span><h2 id={titleId}>Transaction details</h2><p>{record.studentName||record.studentId} · {money(record.amount)}</p></div>
   <button type="button" className="financial-record-x" aria-label="Close transaction details" disabled={busy} onClick={onClose}>&times;</button></header>
  <div className="financial-record-dialog-body">{children}</div>
  <footer className="financial-record-dialog-footer"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Close</button></footer>
 </dialog>,document.body);
}

function ReversalConfirmation({message,onCancel,onConfirm}){
 const ref=useRef(null);
 const titleId=useId();
 useEffect(()=>{const previousFocus=document.activeElement;const modal=ref.current;modal.showModal();modal.querySelector('[data-cancel]')?.focus();return()=>{modal.close();if(previousFocus?.isConnected&&!previousFocus.disabled)previousFocus.focus();};},[]);
 return createPortal(<dialog ref={ref} className="sign-out-dialog financial-reversal-confirmation" aria-labelledby={titleId} onCancel={event=>{event.preventDefault();event.stopPropagation();onCancel();}}>
  <button type="button" className="sign-out-close" aria-label="Close reversal confirmation" onClick={onCancel}>&times;</button>
  <h2 id={titleId}>Confirm reversal</h2><p>{message}</p><div className="sign-out-actions"><button type="button" className="secondary-button" data-cancel onClick={onCancel}>No</button><button type="button" className="primary-button" onClick={onConfirm}>Yes, continue</button></div>
 </dialog>,document.body);
}

export default function ExtraHoursFinancialRecordsPage({base,token}){
 const [filters,setFilters]=useState(EMPTY);
 const [filtersOpen,setFiltersOpen]=useState(false);
 const [records,setRecords]=useState([]);
 const [total,setTotal]=useState(0);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [selectedId,setSelectedId]=useState(null);
 const [selectedRecord,setSelectedRecord]=useState(null);
 const [details,setDetails]=useState(null);
 const [detailError,setDetailError]=useState('');
 const [detailLoading,setDetailLoading]=useState(false);
 const [exporting,setExporting]=useState(false);
 const [toast,setToast]=useState(null);
 const [reason,setReason]=useState('');
 const [reversing,setReversing]=useState(false);
 const [confirmation,setConfirmation]=useState(null);
 const [reloadKey,setReloadKey]=useState(0);
 const version=useRef(0);
 const detailRequest=useRef(null);
 const reversingRef=useRef(false);
 const forceSearch=useRef(false);
 const previousQuery=useRef('');
 const toastId=useRef(0);
 const notify=useCallback((kind,message)=>setToast({kind,message,id:++toastId.current}),[]);
 const refresh=()=>{forceSearch.current=true;setReloadKey(k=>k+1);};
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));
 useEffect(()=>()=>detailRequest.current?.abort(),[]);

 // Reload whenever search or filters change (search is debounced).
 useEffect(()=>{
  const id=++version.current;
  const controller=new AbortController();
  const delay=previousQuery.current!==filters.q&&filters.q&&!forceSearch.current?250:0;
  previousQuery.current=filters.q;forceSearch.current=false;
  setLoading(true);setError('');
  const timer=setTimeout(async()=>{
   try{
    const qs=toQuery(filters);
    const d=await api(base,`/api/extra-hours-finance${qs?`?${qs}`:''}`,token,{signal:controller.signal});
    if(id!==version.current||controller.signal.aborted)return;
    setRecords(d.records||[]);setTotal(d.totalAmount||0);
   }catch(e){if(id===version.current&&!controller.signal.aborted){setRecords([]);setTotal(0);setError(e.message);notify('error',e.message);}}
   finally{if(id===version.current&&!controller.signal.aborted)setLoading(false);}
  },delay);
  return()=>{clearTimeout(timer);controller.abort();};
 },[filters,base,token,reloadKey]);

 async function choose(record){
  detailRequest.current?.abort();
  const controller=new AbortController();detailRequest.current=controller;
  setSelectedId(record.id);setSelectedRecord(record);setDetails(null);setDetailError('');setReason('');setToast(null);setDetailLoading(true);
  try{const data=await api(base,`/api/extra-hours-finance/${encodeURIComponent(record.id)}`,token,{signal:controller.signal});if(!controller.signal.aborted)setDetails(data.record);}
  catch(e){if(!controller.signal.aborted){setDetailError(e.message);notify('error',e.message);}}
  finally{if(!controller.signal.aborted)setDetailLoading(false);}
 }

 function closeDetails(){if(reversingRef.current)return;detailRequest.current?.abort();setSelectedId(null);setSelectedRecord(null);setDetails(null);setToast(null);}

 async function reverse(resumeReason,confirmed=false){
  if(reversingRef.current)return;
  const refund=details.reversalEligibility?.action==='refund'||details.reversal?.type==='refund';
  const text=resumeReason?'Finish the unfinished reversal for this charge?':refund
   ?`Refund ${money(details.amount)} to the student's wallet and revoke the related extra hours? This cannot be undone.`
   :`Cancel this ${money(details.amount)} deferred charge in the extra-hours records and revoke the related extra hours? This cannot be undone.`;
  if(!confirmed){setToast(null);setConfirmation({text,resumeReason});return;}
  reversingRef.current=true;setReversing(true);
  try{
   const d=await api(base,`/api/extra-hours-finance/${encodeURIComponent(details.id)}/reversal`,token,{method:'POST',body:{reason:(resumeReason||reason).trim()}});
   setDetails(d.record);setReason('');notify('success',d.message||'Reversal completed successfully.');refresh();
  }catch(e){notify('error',e.message);refresh();}
  finally{reversingRef.current=false;setReversing(false);}
 }

 async function cancelRequest(confirmed=false){
  if(reversingRef.current)return;
  if(!confirmed){setToast(null);setConfirmation({type:'cancelRequest',text:'Cancel this approved request? Each eligible charge must then be reversed separately.'});return;}
  reversingRef.current=true;setReversing(true);
  try{
   const result=await api(base,`/api/extra-hours-finance/requests/${encodeURIComponent(details.requestId)}/cancel`,token,{method:'POST',body:{reason:reason.trim()}});
   const updated=await api(base,`/api/extra-hours-finance/${encodeURIComponent(details.id)}`,token);
   setDetails(updated.record);setReason('');notify('success',result.message);refresh();
  }catch(e){notify('error',e.message);refresh();}
  finally{reversingRef.current=false;setReversing(false);}
 }

 async function exportCsv(){
  if(exporting)return;
  setExporting(true);setToast(null);
  try{
   const qs=toQuery(filters);
   const r=await fetch(`${base.replace(/\/$/,'')}/api/extra-hours-finance/export${qs?`?${qs}`:''}`,{headers:{Authorization:`Bearer ${token}`}});
   if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.message||'Export failed');}
   const url=URL.createObjectURL(await r.blob());
   const a=document.createElement('a');
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   a.href=url;a.download=`extra-hours-financial-records-${today}.csv`;
   document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   notify('success',`Exported ${records.length} record${records.length===1?'':'s'} matching the current filters.`);
  }catch(e){notify('error',e.message);}
  finally{setExporting(false);}
 }

 const d=details||selectedRecord;
 const facts=d?[
  ['Student',d.studentName?`${d.studentName} (${d.studentId})`:d.studentId],['Request ID',d.requestId],['Amount',money(d.amount)],
  ['Status',d.status],['Settlement option',optionLabel(d.settlementOption)],['Payment method',d.paymentMethod?d.paymentMethod.replace(/^\w/,c=>c.toUpperCase()):null],
  ['Transaction reference',d.transactionReference],['Deferred-charge reference',d.deferredChargeReference],['Date',when(d.date)]
 ]:[];

 const feedback=toast?.kind==='success'?<LoginSuccessToast key={toast.id} topLayer message={toast.message} dismissLabel="Dismiss financial records notification" onDismiss={()=>setToast(null)}/>:toast?.kind==='error'?<ErrorToast key={toast.id} message={toast.message} onDismiss={()=>setToast(null)}/>:null;

 return <section className="financial-records-page">
  <div className="feature-view-head"><div>
   <div className="breadcrumb">University services <span>›</span> Extra-hours financial records</div>
   <h1>Extra-hours financial records</h1>

  </div></div>

  <section className="financial-records-filter-card" aria-label="Search and filter financial records">
   <form className="financial-records-search-line" onSubmit={event=>{event.preventDefault();refresh();}}>
   <label className="student-search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
    <input type="search" aria-label="Search financial records" placeholder="Search by student ID, request ID, transaction reference or deferred-charge reference" value={filters.q} onChange={e=>set('q',e.target.value)}/>
   </label>
   <button type="submit" className="action-submit">Search</button>
   <button type="button" className="quiet-button advising-filter-toggle" aria-expanded={filtersOpen} aria-controls="financial-records-filters" onClick={()=>setFiltersOpen(open=>!open)}>
    {filtersOpen?'Hide filters':'Show filters'}<span className={`advising-filter-chevron${filtersOpen?' is-open':''}`} aria-hidden="true"/></button>
   </form>
   <div className="financial-records-filter-fields" id="financial-records-filters" role="group" aria-label="Filter financial records" hidden={!filtersOpen}>
    <label className="catalogue-field"><span>From date</span><input type="date" value={filters.dateFrom} max={filters.dateTo||undefined} onChange={e=>set('dateFrom',e.target.value)}/></label>
    <label className="catalogue-field"><span>To date</span><input type="date" value={filters.dateTo} min={filters.dateFrom||undefined} onChange={e=>set('dateTo',e.target.value)}/></label>
    <label className="catalogue-field"><span>Settlement option</span><select data-native-select value={filters.settlementOption} onChange={e=>set('settlementOption',e.target.value)}><option value="">All options</option>{OPTIONS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <label className="catalogue-field"><span>Status</span><select data-native-select value={filters.status} onChange={e=>set('status',e.target.value)}><option value="">All statuses</option>{STATUSES.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
    <ClearButton className="secondary-button catalogue-clear" disabled={!Object.values(filters).some(Boolean)} onClear={()=>{forceSearch.current=true;setFilters({...EMPTY});}}>Clear</ClearButton>
   </div>
  </section>

  <div className="financial-records-results-header"><div><h2>Transactions</h2><p role="status">{loading?'Searching financial records…':`${records.length} record${records.length===1?'':'s'} · total ${money(total)}`}</p></div>
   <button type="button" className="secondary-button" disabled={exporting||loading||!records.length} onClick={exportCsv}>{exporting?'Exporting…':'Export CSV'}</button>
  </div>
  <section className="financial-records-results" aria-label="Financial transactions" aria-busy={loading}>
   {error?<div className="financial-record-state"><p>Could not load financial records.</p><button type="button" className="quiet-button" onClick={refresh}>Try again</button></div>
   :records.length?<div className="financial-records-table-wrap"><table className="data-table financial-records-table"><thead><tr><th>Student</th><th>Reference</th><th>Date</th><th>Amount</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>{records.map(r=><tr key={r.id} tabIndex={0} aria-label={`Open transaction for ${r.studentName||r.studentId}, ${money(r.amount)}`} onClick={()=>choose(r)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();choose(r);}}}>
     <td><b>{r.studentName||r.studentId}</b><small>{r.studentId}</small></td>
     <td><span className="financial-record-reference" title={r.reference}>{r.reference||'No reference yet'}</span><small className="financial-record-reference" title={r.requestId}>Request {r.requestId}</small></td>
     <td>{when(r.date,true)}</td><td className="financial-records-table-amount">{money(r.amount)}</td><td><span className={`financial-record-status is-${({'Paid':'paid','Deferred to Next Installment':'deferred','Failed':'failed','Refunded':'refunded','Awaiting Payment Choice':'awaiting'})[r.status]||'neutral'}`}>{r.status}</span></td>
     <td><button type="button" className="quiet-button financial-record-view" aria-label={`View transaction for ${r.studentName||r.studentId}, ${money(r.amount)}`} onClick={event=>{event.stopPropagation();choose(r);}}>View</button></td>
    </tr>)}</tbody></table></div>
   :<div className="financial-record-state">{loading?'Loading records…':'No financial records match your search or filters.'}</div>}
  </section>

   {selectedId&&d&&<FinancialRecordWindow key={selectedId} record={d} busy={reversing} onClose={closeDetails}>
     <div className="detail-title"><div><div className="eyebrow">FINANCIAL RECORD</div><h2>{money(d.amount)}</h2><p>{d.status}</p></div></div>
     {detailLoading&&<p role="status">Loading transaction details…</p>}
     {detailError&&<div className="financial-record-state"><p>Could not load transaction details.</p><button type="button" className="quiet-button" onClick={()=>choose(d)}>Try again</button></div>}
     {!detailError&&<div className="student-facts">{facts.map(([k,v])=><div key={k}><span>{k}</span><b>{v===null||v===undefined||v===''?'—':v}</b></div>)}</div>}
     {details?.courses?.length>0&&<><h3 style={{margin:'6px 0'}}>Courses and itemised cost</h3>
      <div className="data-table-wrap"><table className="data-table"><thead><tr><th>Course</th><th>Hours</th><th>Type</th><th>Price / hour</th><th>Subtotal</th></tr></thead>
       <tbody>{details.courses.map(c=><tr key={c.courseCode}><td>{c.courseCode}</td><td>{c.hours}</td><td>{c.hourType==='repeated'?'Repeated course':'New course'}</td><td>{money(c.pricePerHour)}</td><td>{money(c.subtotal)}</td></tr>)}</tbody></table></div></>}
     {details&&<ReversalPanel details={details} reason={reason} setReason={setReason} reversing={reversing} onReverse={reverse} onCancelRequest={cancelRequest}/>}
     {details?.statusHistory?.length>0&&<><h3 style={{margin:'14px 0 6px'}}>Status history</h3>
      <ol className="result-list">{details.statusHistory.map((h,i)=><li key={i}><b>{h.status}</b> · {when(h.at)}{h.note?` — ${h.note}`:''}</li>)}</ol></>}
     {feedback}
   </FinancialRecordWindow>}
   {!selectedId&&feedback}
   {confirmation&&<ReversalConfirmation message={confirmation.text} onCancel={()=>setConfirmation(null)} onConfirm={()=>{const action=confirmation;setConfirmation(null);if(action.type==='cancelRequest')cancelRequest(true);else reverse(action.resumeReason,true);}}/>}
 </section>;
}

// Requirement 102: refund a paid charge / cancel an unpaid deferred charge, and show the reversal history.
function ReversalPanel({details,reason,setReason,reversing,onReverse,onCancelRequest}){
 const check=details.reversalEligibility||{};
 const rev=details.reversal;
 const refund=check.action==='refund';
 return <div style={{marginTop:16}}>
  <h3 style={{margin:'6px 0'}}>Refund or cancel</h3>
  {rev&&<div className="student-facts">
   {[['Action',rev.type==='refund'?'Refunded to wallet':'Deferred charge cancelled'],['Amount',money(rev.amount)],['By',[rev.performedByName,rev.performedByEmail,rev.performedByRole].filter(Boolean).join(' · ')],['When',when(rev.performedAt)],['Reason',rev.reason],
    ['Refunded payment',rev.walletTransactionRef],['Revoked courses',rev.revokedCourses.join(', ')||'—'],['Schedule additions removed',String(rev.scheduleEntriesRemoved)]]
    .map(([k,v])=><div key={k}><span>{k}</span><b>{v||'—'}</b></div>)}
  </div>}
  {rev&&!rev.completed&&<div style={{marginTop:10}}>
   <div className="notice error-notice" role="alert"><span className="notice-icon">!</span><div>This reversal started but one step is unfinished.</div></div>
   <button type="button" className="secondary-button" style={{marginTop:8}} disabled={reversing} onClick={()=>onReverse(rev.reason)}>{reversing?'Finishing…':'Finish reversal'}</button>
  </div>}
  {!rev&&check.eligible&&<div>
   <p style={{margin:'0 0 8px'}}>{refund?'The paid amount will be credited to the student\'s wallet (once only).':'The unpaid deferred charge will be cancelled in the extra-hours records. The wallet is not credited.'} The related extra hours and unapplied schedule additions are revoked.</p>
   <label className="form-field"><span>Reason (required)</span><textarea rows={3} maxLength={500} disabled={reversing} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this charge being reversed?"/></label>
   <button type="button" className="secondary-button" style={{marginTop:8}} disabled={reversing||reason.trim().length<5} onClick={()=>onReverse()}>{reversing?'Working…':refund?'Refund to wallet':'Cancel deferred charge'}</button>
  </div>}
  {!rev&&!check.eligible&&<p style={{margin:0,color:'var(--muted,#667085)'}}>Not available: {check.reason}</p>}
  {!rev&&!check.eligible&&details.requestDecision==='approved'&&<div style={{marginTop:10}}>
   <p>Cancel the approved request first, then reverse each eligible charge.</p>
   <label className="form-field"><span>Cancellation reason (required)</span><textarea rows={3} maxLength={500} disabled={reversing} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button type="button" className="secondary-button" disabled={reversing||reason.trim().length<5} onClick={()=>onCancelRequest()}>Cancel request</button>
  </div>}
 </div>;
}
